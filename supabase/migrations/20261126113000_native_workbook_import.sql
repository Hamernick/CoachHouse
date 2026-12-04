begin;

alter table public.organization_data_views
  add column workbook_id uuid,
  add column sheet_name text,
  add column sheet_position integer,
  add constraint native_workbook_sheet check (
    (workbook_id is null and sheet_name is null and sheet_position is null) or
    (workbook_id is not null and source='table' and sheet_name is not null and length(sheet_name) between 1 and 100
      and sheet_position is not null and sheet_position >= 1)
  );
create unique index native_workbook_sheet_position on public.organization_data_views(org_id,workbook_id,sheet_position)
  where workbook_id is not null;

-- Copy all tabs and issue one receipt in the same transaction. Every tab uses
-- the existing authorized native creator, including its column and value checks.
create function public.workspace_workbook(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  org uuid := (p_command->>'organizationId')::uuid;
  root_id uuid := (p_command->>'viewId')::uuid;
  req uuid := (p_command->>'requestId')::uuid;
  actor uuid := auth.uid();
  filename text := p_command->>'filename';
  tab jsonb; tab_id uuid; pos integer := 0; result jsonb; tab_view record;
  receipt public.organization_data_view_receipts%rowtype; book uuid; scope jsonb;
begin
  if org is null or root_id is null or actor is null or not public.data_view_workspace_access(org,false) then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
  if p_command->>'action'='workbook_tabs' then
    scope := jsonb_strip_nulls(jsonb_build_object('action','read','organizationId',org,'canvasId',p_command->>'canvasId','page',0));
    if public.workspace_budget_grid(scope || jsonb_build_object('viewId',root_id))->'view'->>'id' is distinct from root_id::text then
      raise exception 'Sheet unavailable' using errcode='42501';
    end if;
    select workbook_id into book from public.organization_data_views where id=root_id and org_id=org;
    result := '[]';
    for tab_view in select id, sheet_name from public.organization_data_views
      where org_id=org and workbook_id=book order by sheet_position loop
      begin
        if public.workspace_budget_grid(scope || jsonb_build_object('viewId',tab_view.id))->'view'->>'id' = tab_view.id::text then
          result := result || jsonb_build_array(jsonb_build_object('viewId',tab_view.id,'name',tab_view.sheet_name));
        end if;
      exception when insufficient_privilege then continue;
      end;
    end loop;
    return result;
  end if;
  if p_command->>'action' is distinct from 'import_workbook' or req is null
    or not public.data_view_workspace_access(org,true) or p_command->'audienceConfirmed' is distinct from 'true'::jsonb then
    raise exception 'Workspace editing and audience approval required' using errcode='42501';
  end if;
  if coalesce(length(filename),0) not between 1 and 255 or coalesce(length(p_command->>'name'),0) not between 1 and 100
    or jsonb_typeof(p_command->'sheets') is distinct from 'array' or jsonb_array_length(p_command->'sheets') not between 1 and 16
    or octet_length(p_command::text)>1000000 then raise exception 'Invalid workbook' using errcode='22023'; end if;
  perform public.guard_uploaded_document_organization(org);
  if not pg_try_advisory_xact_lock(hashtextextended(org::text||req::text,0)) then raise exception 'Import in flight' using errcode='40001'; end if;
  select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=req;
  if found then
    if receipt.actor_id<>actor or receipt.command<>p_command then raise exception 'Request changed' using errcode='40001'; end if;
    return receipt.result;
  end if;
  for tab in select value from jsonb_array_elements(p_command->'sheets') loop
    pos := pos + 1;
    tab_id := case when pos=1 then root_id else gen_random_uuid() end;
    perform public.workspace_data_view_command(jsonb_build_object('action','create_view','organizationId',org,
      'viewId',tab_id,'requestId',gen_random_uuid(),'name',case when pos=1 then p_command->>'name' else tab->>'name' end,
      'source',jsonb_build_object('kind','new_table','audienceConfirmed',true,'columns',tab->'columns','rows',tab->'rows',
        'provenance',jsonb_build_object('kind','new','filename',filename,'rowCount',jsonb_array_length(tab->'rows')))));
    update public.organization_data_views set workbook_id=root_id,sheet_name=tab->>'name',sheet_position=pos where id=tab_id and org_id=org;
    update public.organization_data_tables t set provenance=t.provenance || jsonb_build_object('kind','xlsx_copy','workbookId',root_id)
      from public.organization_data_views v where v.id=tab_id and t.id=v.table_id and t.org_id=org;
  end loop;
  result := jsonb_build_object('viewId',root_id,'revision',1);
  insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result) values(org,req,actor,p_command,result);
  return result;
end $$;
revoke all on function public.workspace_workbook(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_workbook(jsonb) to authenticated;
commit;
