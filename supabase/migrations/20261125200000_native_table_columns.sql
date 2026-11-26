begin;

create function public.workspace_edit_table_column(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  org uuid := (p_command->>'organizationId')::uuid;
  view_id uuid := (p_command->>'viewId')::uuid;
  request_id_value uuid := (p_command->>'requestId')::uuid;
  allowed text[] := array['action','organizationId','viewId','requestId','revision','column','label','type','mode'];
  canvas text := p_command->>'canvasId';
  permitted jsonb;
  column_key text := p_command->>'column';
  label text := btrim(p_command->>'label');
  source_table public.organization_data_tables%rowtype;
  target public.organization_data_views%rowtype;
  receipt public.organization_data_view_receipts%rowtype;
  position_index integer;
  result jsonb;
begin
  if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ?& allowed)
     or (p_command - (allowed || array['canvasId'])) <> '{}'::jsonb or p_command->>'action' is distinct from 'edit_table_column'
     or (p_command ? 'canvasId' and (jsonb_typeof(p_command->'canvasId') is distinct from 'string' or length(canvas) not between 1 and 128))
     or org is null or view_id is null or request_id_value is null
     or jsonb_typeof(p_command->'column') is distinct from 'string' or column_key !~ '^[a-z][a-z0-9_]{0,39}$'
     or jsonb_typeof(p_command->'label') is distinct from 'string' or length(label) not between 1 and 80
     or coalesce(p_command->>'mode','') not in ('add','rename') or coalesce(p_command->>'type','') not in ('number','text')
     or jsonb_typeof(p_command->'revision') is distinct from 'number' or p_command->>'revision' !~ '^[1-9][0-9]{0,9}$'
     then raise exception 'Invalid table column edit' using errcode='22023'; end if;

  if actor is null or not public.data_view_workspace_access(org,false) then
    raise exception 'Dataset editing required' using errcode='42501';
  end if;
  perform public.guard_uploaded_document_organization(org);
  perform 1 from public.profiles where id=actor for share nowait;
  perform 1 from public.organization_memberships where org_id=org and member_id=actor for share nowait;
  if not public.data_view_workspace_access(org,false) then
    raise exception 'Dataset editing required' using errcode='42501';
  end if;

  select * into target from public.organization_data_views where id=view_id and org_id=org and source='table';
  if not found then raise exception 'Native table unavailable' using errcode='42501'; end if;
  -- The table serializes schema edits across views. Lock every existing projection
  -- before checking the caller's revision so simultaneous view saves cannot be lost.
  select * into source_table from public.organization_data_tables where org_id=org and id=target.table_id for update nowait;
  if not found then raise exception 'Native table unavailable' using errcode='42501'; end if;
  perform 1 from public.organization_data_views where org_id=org and table_id=source_table.id order by id for update nowait;
  select * into strict target from public.organization_data_views where org_id=org and id=view_id;
  -- Use the same field, folder and canvas authority as current native readers.
  -- Older installations have organization-owned native tables without bindings.
  if to_regclass('public.native_table_folder_authorities') is not null then
    perform public.native_table_lock_authority(org,source_table.id);
    if canvas is null and exists(select from public.native_table_folder_authorities where table_id=source_table.id) then
      raise exception 'Workspace context required' using errcode='42501';
    end if;
    if not public.native_table_can(org,source_table.id,'','edit',canvas)
       or not public.native_table_can(org,source_table.id,column_key,'edit',canvas) then
      raise exception 'Dataset editing required' using errcode='42501';
    end if;
    permitted := public.native_table_visible_columns(org,source_table.id,source_table.columns,canvas);
    if permitted is null or permitted='[]'::jsonb then raise exception 'Dataset editing required' using errcode='42501'; end if;
    perform public.native_table_project_config(target.config,permitted);
  else
    if not public.data_view_workspace_access(org,true) then raise exception 'Dataset editing required' using errcode='42501'; end if;
    if canvas is not null then
      if to_regprocedure('public.workspace_canvas_actor_can(uuid,text,uuid,text)') is null then
        raise exception 'Workspace context unavailable' using errcode='42501';
      end if;
      if not public.workspace_canvas_actor_can(org,canvas,actor,'edit') then raise exception 'Dataset editing required' using errcode='42501'; end if;
    end if;
    permitted := source_table.columns;
  end if;
  if p_command->>'mode'='rename' and not exists(select from jsonb_array_elements(permitted) c
    where c->>'key'=column_key and c->'writable'='true'::jsonb) then raise exception 'Dataset editing required' using errcode='42501'; end if;

  if not pg_try_advisory_xact_lock(hashtextextended(org::text || request_id_value::text,0)) then
    raise exception 'Request is in flight' using errcode='40001';
  end if;
  select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=request_id_value;
  if found then
    if receipt.actor_id<>actor or receipt.command<>p_command then raise exception 'Request identity reused' using errcode='PT409'; end if;
    return receipt.result;
  end if;

  if target.revision <> (p_command->>'revision')::bigint then raise exception 'View changed' using errcode='PT409'; end if;

  select ordinality::integer - 1 into position_index
    from jsonb_array_elements(source_table.columns) with ordinality where value->>'key'=column_key;
  if p_command->>'mode'='add' then
    if found then raise exception 'Column already exists' using errcode='PT409'; end if;
    source_table.columns := source_table.columns || jsonb_build_array(jsonb_build_object(
      'key',column_key,'label',label,'type',p_command->>'type','options','[]'::jsonb,'writable',true));
    target.config := jsonb_set(target.config,'{columns}',(target.config->'columns') || jsonb_build_array(column_key));
  else
    if not found then raise exception 'Column unavailable' using errcode='PT409'; end if;
    if source_table.columns->position_index->>'type' is distinct from p_command->>'type' then
      raise exception 'Column type changed' using errcode='PT409';
    end if;
    source_table.columns := jsonb_set(source_table.columns,array[position_index::text,'label'],to_jsonb(label));
  end if;
  perform public.validate_data_columns(source_table.columns);
  perform public.validate_data_view_config(source_table.columns,target.config);
  update public.organization_data_tables set columns=source_table.columns where id=source_table.id;
  update public.organization_data_views set revision=revision+1, updated_at=clock_timestamp(),
    config=case when id=view_id then target.config else config end where org_id=org and table_id=source_table.id;
  result := jsonb_build_object('viewId',view_id,'revision',target.revision+1);
  insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result)
    values(org,request_id_value,actor,p_command,result);
  return result;
end $$;
revoke all on function public.workspace_edit_table_column(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_edit_table_column(jsonb) to authenticated;

commit;
