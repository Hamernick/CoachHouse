begin;

-- The canonical creator owns the immutable request receipt. This signature binds
-- that same receipt to the destination, confirmed audience and exact CSV payload.
alter table public.organization_data_views add column sheet_import_signature bytea;

create function public.workspace_workbook_new_sheet(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  org uuid := (p_command->>'organizationId')::uuid;
  dest uuid := (p_command->>'viewId')::uuid;
  source_id uuid := (p_command->>'destinationTableId')::uuid;
  new_view uuid := (p_command->>'newViewId')::uuid;
  req uuid := (p_command->>'requestId')::uuid;
  canvas text := p_command->>'canvasId';
  title text := p_command->>'name';
  filename text := p_command->>'filename';
  cols jsonb := p_command->'columns';
  items jsonb := p_command->'rows';
  required_keys text[] := array['action','organizationId','viewId','destinationTableId','newViewId','requestId',
    'canvasId','accessRevision','audienceConfirmed','name','filename','columns','rows'];
  destination public.organization_data_views%rowtype;
  receipt public.organization_data_view_receipts%rowtype;
  sheet public.organization_data_views%rowtype;
  access_version bigint; book uuid; position integer; row_item record; result jsonb;
  signature bytea := sha256(convert_to(p_command::text,'UTF8'));
begin
  if actor is null or not public.data_view_workspace_access(org,true) then
    raise exception 'Workspace editing required' using errcode='42501';
  end if;
  if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ?& required_keys)
    or (p_command - required_keys) <> '{}'::jsonb or p_command->>'action' is distinct from 'workbook_new_sheet'
    or org is null or dest is null or source_id is null or new_view is null or req is null or new_view=dest
    or canvas is null or length(canvas) not between 1 and 128 or coalesce(length(btrim(title)),0) not between 1 and 100
    or coalesce(length(filename),0) not between 1 and 255 or filename !~* '\.csv$'
    or p_command->'audienceConfirmed' is distinct from 'true'::jsonb
    or jsonb_typeof(p_command->'accessRevision') is distinct from 'number' or p_command->>'accessRevision' !~ '^[0-9]{1,18}$'
    or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>500
    or octet_length(p_command::text)>1000000 then
    raise exception 'Invalid worksheet import' using errcode='22023';
  end if;
  perform public.guard_uploaded_document_organization(org);
  perform public.native_table_lock_authority(org,source_id);
  select access_revision into access_version from public.organization_data_tables
    where id=source_id and org_id=org for share nowait;
  if not found or not public.native_table_can(org,source_id,'','edit',canvas) then
    raise exception 'Destination unavailable' using errcode='42501';
  end if;
  select * into destination from public.organization_data_views where org_id=org and id=dest and source='table'
    and table_id=source_id for update nowait;
  if not found or not coalesce((public.workspace_budget_grid(jsonb_build_object('action','read',
      'organizationId',org,'viewId',dest,'canvasId',canvas,'page',0))->>'canEdit')::boolean,false) then
    raise exception 'Destination unavailable' using errcode='42501';
  end if;
  book := coalesce(destination.workbook_id,dest);
  if not pg_try_advisory_xact_lock(hashtextextended(org::text||book::text,2))
    or not pg_try_advisory_xact_lock(hashtextextended(org::text||req::text,0)) then
    raise exception 'Workbook is changing' using errcode='40001';
  end if;
  select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=req;
  if found then
    select * into sheet from public.organization_data_views where id=new_view and org_id=org and workbook_id=book;
    if receipt.actor_id<>actor or receipt.result->>'viewId' is distinct from new_view::text
      or sheet.sheet_import_signature is distinct from signature then
      raise exception 'Import request changed' using errcode='PT409';
    end if;
    if not public.native_table_can(org,sheet.table_id,'','view',canvas) then
      raise exception 'Sheet unavailable' using errcode='42501';
    end if;
    return receipt.result || jsonb_build_object('workbookId',book);
  end if;
  if access_version <> (p_command->>'accessRevision')::bigint then
    raise exception 'Destination audience changed' using errcode='PT409';
  end if;
  if exists(select from public.native_table_folder_authorities where table_id=source_id and field_key<>'') then
    raise exception 'Field audience mapping required' using errcode='CH001';
  end if;

  perform public.validate_data_columns(cols);
  if exists(select from jsonb_array_elements(cols) with ordinality c(col,n)
    where col->>'key' is distinct from 'column_'||n or col->>'type' is distinct from 'text'
      or col->'writable' is distinct from 'true'::jsonb) then
    raise exception 'CSV columns required' using errcode='22023';
  end if;
  if destination.workbook_id is null then
    update public.organization_data_views set workbook_id=book,sheet_name=name,sheet_position=1 where id=dest and org_id=org;
  end if;
  select coalesce(max(sheet_position),0)+1 into position from public.organization_data_views where workbook_id=book and org_id=org;
  if position > 16 then raise exception 'Workbook supports up to 16 sheets' using errcode='22023'; end if;
  result := public.workspace_data_view_command(jsonb_build_object('action','create_view','organizationId',org,
    'canvasId',canvas,'viewId',new_view,'requestId',req,'name',title,'source',jsonb_build_object(
      'kind','new_table','columns',cols,'rows','[]'::jsonb,'audienceConfirmed',true,
      'provenance',jsonb_build_object('kind','csv_copy','filename',filename,'rowCount',0))));
  update public.organization_data_views set workbook_id=book,sheet_name=title,sheet_position=position,
    sheet_import_signature=signature where id=new_view and org_id=org returning * into strict sheet;
  insert into public.native_table_folder_authorities(table_id,field_key,project_id,folder_id)
    select sheet.table_id,'',project_id,folder_id from public.native_table_folder_authorities
    where table_id=source_id and field_key='';
  update public.organization_data_tables set access_revision=case when exists(
    select from public.native_table_folder_authorities where table_id=sheet.table_id) then 1 else 0 end,
    provenance=jsonb_set(provenance,'{rowCount}',to_jsonb(jsonb_array_length(items)))
    where id=sheet.table_id and org_id=org;
  for row_item in select value,ordinality from jsonb_array_elements(items) with ordinality loop
    perform public.validate_data_values(cols,row_item.value);
    if (select count(*) from jsonb_each(row_item.value))<>jsonb_array_length(cols)
      or exists(select from jsonb_each(row_item.value) c where jsonb_typeof(c.value)<>'string'
        or length(c.value#>>'{}')>4000) then
      raise exception 'CSV row does not match its headers' using errcode='22023';
    end if;
    insert into public.organization_data_rows(org_id,table_id,values,grid_position)
      values(org,sheet.table_id,row_item.value,row_item.ordinality);
  end loop;
  return result || jsonb_build_object('workbookId',book);
exception when lock_not_available then raise exception 'Workbook is changing' using errcode='40001';
end $$;

revoke all on function public.workspace_workbook_new_sheet(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_workbook_new_sheet(jsonb) to authenticated;
commit;
