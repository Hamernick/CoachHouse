begin;

-- A null position identifies a legacy row. The first explicit grid edit freezes
-- its previous category/UUID order. Installing or reading the grid never writes rows.
alter table public.organization_data_rows add column grid_position integer check (grid_position > 0);
create unique index organization_data_rows_grid_position on public.organization_data_rows(table_id,grid_position) where grid_position is not null;

create function public.assign_budget_grid_position() returns trigger
language plpgsql security definer set search_path='' as $$
declare cols jsonb;
begin
  select columns into cols from public.organization_data_tables where id=new.table_id and org_id=new.org_id;
  if not (cols @> '[{"key":"category","type":"text"},{"key":"amount","type":"number"}]') then return new; end if;
  if not pg_try_advisory_xact_lock(hashtextextended(new.table_id::text,7021)) then
    raise exception 'Budget rows are changing' using errcode='40001';
  end if;
  if new.grid_position is null then
    select greatest(coalesce(max(grid_position),0),count(*) filter(where grid_position is null))+1
      into new.grid_position from public.organization_data_rows where table_id=new.table_id;
  end if;
  return new;
end $$;
revoke all on function public.assign_budget_grid_position() from public,anon,authenticated,service_role;
create trigger assign_budget_grid_position before insert on public.organization_data_rows
  for each row execute function public.assign_budget_grid_position();

-- Preserve the canonical creation receipt including original A1 positions. Only
-- discard filler inserted by this specific fresh creation, never existing data.
create function public.workspace_create_budget_grid(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  org uuid := (p_command->>'organizationId')::uuid; request uuid := (p_command->>'requestId')::uuid;
  view_id uuid := (p_command->>'viewId')::uuid; result jsonb; previously_created boolean;
begin
  if p_command->>'action' is distinct from 'create_view' or p_command#>>'{source,kind}' is distinct from 'new_table'
    or not coalesce((p_command#>'{source,columns}') @> '[{"key":"category","type":"text"},{"key":"amount","type":"number"}]',false)
    then raise exception 'Native budget required' using errcode='22023'; end if;
  if auth.uid() is null or not public.data_view_workspace_access(org,true) then raise exception 'Dataset editing required' using errcode='42501'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended(org::text||request::text,0)) then raise exception 'Request is in flight' using errcode='40001'; end if;
  select exists(select from public.organization_data_view_receipts where org_id=org and request_id=request) into previously_created;
  result := public.workspace_data_view_command(p_command);
  if not previously_created then
    delete from public.organization_data_rows r using public.organization_data_views v
      where v.id=view_id and v.org_id=org and r.table_id=v.table_id and r.org_id=org
        and not exists(select from jsonb_each(r.values) c where c.value not in ('null'::jsonb,'""'::jsonb));
  end if;
  return result;
end $$;
revoke all on function public.workspace_create_budget_grid(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_create_budget_grid(jsonb) to authenticated;

create function public.budget_grid_rows(p_table uuid)
returns table(id uuid, revision integer, cells jsonb, pos integer) language sql stable set search_path='' as $$
  select r.id,r.revision,r.values,r.grid_position from public.organization_data_rows r where r.table_id=p_table and r.grid_position is not null
  union all
  select r.id,r.revision,r.values,(row_number() over(order by (r.values->>'category') collate "C" asc nulls last,r.id))::integer
  from public.organization_data_rows r where r.table_id=p_table and r.grid_position is null
$$;
revoke all on function public.budget_grid_rows(uuid) from public,anon,authenticated,service_role;

create function public.workspace_budget_grid(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  org uuid := (p_command->>'organizationId')::uuid;
  view_id uuid := (p_command->>'viewId')::uuid;
  actor uuid := auth.uid();
  request_id_value uuid := (p_command->>'requestId')::uuid;
  canvas text := p_command->>'canvasId';
  row_no integer := (p_command->>'row')::integer;
  col_no integer := (p_command->>'columnIndex')::integer;
  read_only boolean := p_command->>'action'='read';
  read_page integer := coalesce((p_command->>'page')::integer,0);
  page_result jsonb; scope jsonb; column_meta jsonb; cols jsonb; cell_values jsonb; cell_result jsonb;
  table_id_value uuid; v public.organization_data_views%rowtype; rec public.organization_data_view_receipts%rowtype;
  row_record record; key text; result jsonb; step integer; last_pos integer; col_count integer; page_rows jsonb;
  scoped_authority boolean := to_regclass('public.native_table_folder_authorities') is not null;
begin
  if jsonb_typeof(p_command) is distinct from 'object' or coalesce(p_command->>'action','') not in ('read','write_budget_grid','edit_cell')
    or org is null or view_id is null or actor is null or read_page not between 0 and 400
    or octet_length(p_command::text)>16000
    or (p_command ? 'canvasId' and (jsonb_typeof(p_command->'canvasId') is distinct from 'string' or length(canvas) not between 1 and 128))
    then raise exception 'Invalid worksheet command' using errcode='22023'; end if;
  scope := jsonb_build_object('organizationId',org,'viewId',view_id);
  if not public.data_view_workspace_access(org,false) then raise exception 'Dataset access required' using errcode='42501'; end if;
  select * into v from public.organization_data_views where org_id=org and id=view_id;
  if v.source='table' then
    table_id_value := v.table_id;
    if scoped_authority then
      if canvas is null and exists(select from public.native_table_folder_authorities where table_id=table_id_value) then
        raise exception 'Workspace context required' using errcode='42501'; end if;
      if canvas is not null then scope := scope || jsonb_build_object('canvasId',canvas); end if;
    elsif canvas is not null then
      if to_regprocedure('public.workspace_canvas_actor_can(uuid,text,uuid,text)') is null then
        raise exception 'Workspace context unavailable' using errcode='42501'; end if;
      if not public.workspace_canvas_actor_can(org,canvas,actor,case when read_only then 'view' else 'edit' end) then
        raise exception 'Workspace access required' using errcode='42501'; end if;
    end if;
    if not read_only then
      perform public.guard_uploaded_document_organization(org);
      if not pg_try_advisory_xact_lock(hashtextextended(table_id_value::text,7021)) then
        raise exception 'Budget rows are changing' using errcode='40001'; end if;
      select columns into cols from public.organization_data_tables where org_id=org and id=table_id_value for update nowait;
    else
      select columns into cols from public.organization_data_tables where org_id=org and id=table_id_value for share nowait;
    end if;
  end if;
  if p_command->>'action'='edit_cell' then
    if table_id_value is null then raise exception 'Native table required' using errcode='42501'; end if;
    return public.workspace_data_view_command((p_command-'canvasId') || scope);
  end if;
  if v.id is not null then
    select * into strict v from public.organization_data_views where id=view_id and org_id=org for share nowait;
  end if;
  page_result := public.workspace_data_view_command(scope || jsonb_build_object('action','read','page',read_page));
  -- The grid requires a complete unfiltered budget. Custom projections retain
  -- their original order, permission projection and normal table interactions.
  if table_id_value is null or not (cols @> '[{"key":"category","type":"text"},{"key":"amount","type":"number"}]')
     or v.config->'filter' is distinct from 'null'::jsonb
     or v.config->'sort' is distinct from '{"column":"category","direction":"asc"}'::jsonb
     or v.config->'columns' is distinct from (select jsonb_agg(c->'key' order by n) from jsonb_array_elements(cols) with ordinality x(c,n))
     or (select jsonb_agg(c->'key' order by n) from jsonb_array_elements(page_result->'columns') with ordinality x(c,n))
       is distinct from v.config->'columns'
     or exists(select from jsonb_array_elements(cols) c where c->>'type' not in ('text','number')) then
    if read_only then return page_result; end if;
    raise exception 'Worksheet view changed' using errcode='PT409';
  end if;

  if read_only then
    select coalesce(max(pos),0) into last_pos from public.budget_grid_rows(table_id_value);
    if last_pos>500 then return page_result; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision::text,'gridPosition',r.pos,'values',
      (select coalesce(jsonb_object_agg(c.key,c.value),'{}') from jsonb_each(r.cells) c where (v.config->'columns') ? c.key))
      order by r.pos),'[]') into page_rows from public.budget_grid_rows(table_id_value) r
      where r.pos between read_page*25+1 and (read_page+1)*25;
    return page_result || jsonb_build_object('rows',page_rows,'gridExtent',last_pos);
  end if;

  if not coalesce((page_result->>'canEdit')::boolean,false) then raise exception 'Dataset editing required' using errcode='42501'; end if;
  if not (p_command ?& array['mode','columnIndex','requestId','revision','type','value','row','rowId','rowRevision'])
     or p_command - array['action','organizationId','viewId','canvasId','mode','columnIndex','requestId','revision','type','value','row','rowId','rowRevision'] <> '{}'
     or request_id_value is null or col_no is null or col_no not between 1 and 12 or coalesce(p_command->>'mode','') not in ('cell','header')
     or coalesce(p_command->>'type','') not in ('text','number') or jsonb_typeof(p_command->'revision') <> 'number'
     or p_command->>'revision' !~ '^[1-9][0-9]{0,9}$'
     or (p_command->>'mode'='cell' and (row_no is null or row_no not between 1 and 500
       or (p_command->>'rowId' is null and coalesce(length(p_command->>'value'),0)=0)
       or coalesce(length(p_command->>'value'),0)>4000 or jsonb_typeof(p_command->'value') not in ('null','string','number')))
     or (p_command->>'mode'='header' and (row_no is not null or jsonb_typeof(p_command->'value')<>'string' or length(btrim(p_command->>'value')) not between 1 and 80))
     then raise exception 'Invalid worksheet edit' using errcode='22023'; end if;
  col_count := jsonb_array_length(cols);
  if col_no<=col_count then
    column_meta := (page_result->'columns')->(col_no-1);
    if not coalesce((column_meta->>'writable')::boolean,false) then raise exception 'Field is read only' using errcode='42501'; end if;
    key := column_meta->>'key';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(org::text||request_id_value::text,0)) then raise exception 'Request is in flight' using errcode='40001'; end if;
  select * into rec from public.organization_data_view_receipts where org_id=org and request_id=request_id_value;
  if found then
    if rec.actor_id<>actor or rec.command<>p_command then raise exception 'Request identity reused' using errcode='PT409'; end if;
    return rec.result;
  end if;
  if v.revision<>(p_command->>'revision')::bigint or (select coalesce(max(pos),0)>500 from public.budget_grid_rows(table_id_value)) then
    raise exception 'Worksheet changed' using errcode='PT409'; end if;
  if p_command->>'mode'='header' and col_no<=col_count then raise exception 'Header already exists' using errcode='PT409'; end if;
  -- Multiple definitions and the final data write share this transaction and
  -- receipt. Intermediate columns carry ordinary sheet letters.
  for step in col_count+1..col_no loop
    key := 'col_' || replace(gen_random_uuid()::text,'-','');
    result := public.workspace_edit_table_column(scope || jsonb_build_object('action','edit_table_column','requestId',gen_random_uuid(),
      'mode','add','column',key,'label',case when step=col_no and p_command->>'mode'='header' then btrim(p_command->>'value') else 'Column '||chr(64+step) end,
      'type',case when step=col_no then p_command->>'type' else 'text' end,'revision',v.revision));
    v.revision := (result->>'revision')::integer;
  end loop;
  if p_command->>'mode'='cell' then
    select * into row_record from public.budget_grid_rows(table_id_value) where pos=row_no;
    if row_record.id is distinct from (p_command->>'rowId')::uuid or row_record.revision::text is distinct from p_command->>'rowRevision' then
      raise exception 'Worksheet cell changed' using errcode='PT409'; end if;
    update public.organization_data_rows r set grid_position=b.pos from public.budget_grid_rows(table_id_value) b
      where b.id=r.id and r.table_id=table_id_value and r.grid_position is null;
    cell_values := jsonb_build_object(key,p_command->'value');
    if row_record.id is null then
      cell_result := public.workspace_data_view_command(scope || jsonb_build_object('action','add_row','requestId',gen_random_uuid(),'values',cell_values));
      update public.organization_data_rows set grid_position=row_no where id=(cell_result->>'rowId')::uuid and table_id=table_id_value;
    else
      cell_result := public.workspace_data_view_command(scope || jsonb_build_object('action','edit_cell','requestId',gen_random_uuid(),
        'rowId',row_record.id,'revision',row_record.revision::text,'column',key,'value',p_command->'value'));
    end if;
  end if;
  result := jsonb_build_object('viewId',view_id,'revision',v.revision,'rowId',cell_result->'rowId','column',key);
  insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result)
    values(org,request_id_value,actor,p_command,result);
  return result;
end $$;
revoke all on function public.workspace_budget_grid(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_budget_grid(jsonb) to authenticated;
commit;
