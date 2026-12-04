begin;

-- Empty on installation. A normal managed policy does not authorize worksheets.
create table if not exists public.workspace_ai_worksheet_profiles(
  policy_id uuid primary key references public.workspace_ai_staging_managed_policies(id) on delete cascade,
  configuration_hash text not null check(configuration_hash ~ '^[0-9a-f]{64}$')
);
alter table public.workspace_ai_worksheet_profiles enable row level security;
alter table public.workspace_ai_worksheet_lookups enable row level security;
revoke all on public.workspace_ai_worksheet_profiles,public.workspace_ai_worksheet_lookups from public,anon,authenticated,service_role;

-- A prior worksheet rollout may already own the same receipts underneath a
-- newer accounting wrapper. Keep that active writer and its reservations.
do $install$
begin
  if exists (
    with recursive owners(oid,body) as (
      select p.oid,p.prosrc from pg_catalog.pg_proc p
      where p.oid='public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure
      union
      select p.oid,p.prosrc from owners o
      cross join lateral pg_catalog.regexp_matches(o.body,'public\.(manage_workspace_ai_conversation_before_[a-z0-9_]+)[(]','g') refs
      join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure('public.'||refs[1]||'(text,uuid,uuid,uuid,jsonb)')
    )
    select 1 from owners where body like '%workspace_ai_worksheet_lookups%' and body like '%Invalid worksheet terminal receipt%'
  ) then return; end if;
  alter function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) rename to manage_workspace_ai_conversation_before_report_creation;
  revoke all on function public.manage_workspace_ai_conversation_before_report_creation(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
  execute $writer$
create function public.manage_workspace_ai_conversation(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  bound public.workspace_ai_worksheet_lookups%rowtype; run public.workspace_ai_runs%rowtype;
  sel jsonb:=p_payload->'worksheetSelection'; tool jsonb:=p_payload->'worksheet'; evidence jsonb:=tool->'evidence';
  result jsonb; receipt jsonb; sid uuid; config text;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Managed caller unavailable' using errcode='42501';
  end if;
  if p_action not in ('reserve','result','claim') then
    return public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload);
  end if;
  if p_action='reserve' then
    if sel is not null or p_payload ? 'worksheetProfileHash' then
      sid:=(p_payload#>>'{staging,policyId}')::uuid;
      config:=p_payload->>'configurationHash';
      if not exists(select 1 from public.workspace_ai_worksheet_profiles where policy_id=sid and configuration_hash=config for share)
        or p_payload->>'worksheetProfileHash' is distinct from config or p_payload ? 'nativeContext' or p_payload->>'questionProfileHash' is not null
        or p_payload->>'conversationId' is distinct from p_id::text or p_payload->>'turn' is distinct from '1'
        or p_payload->>'parentRunId' is not null
        or jsonb_typeof(sel) is distinct from 'object' or sel-array['workbookId','viewId','tableId','viewRevision','columns']<>'{}'::jsonb
        or not sel ?& array['workbookId','viewId','tableId','viewRevision','columns']
        or (sel->>'workbookId')::uuid is null or (sel->>'viewId')::uuid is null or (sel->>'tableId')::uuid is null
        or jsonb_typeof(sel->'viewRevision') is distinct from 'number' or (sel->>'viewRevision')::integer<1
        or jsonb_typeof(sel->'columns') is distinct from 'array' or jsonb_array_length(sel->'columns') not between 1 and 26
        or (select count(distinct k) from jsonb_array_elements_text(sel->'columns') k where k ~ '^[a-z][a-z0-9_]{0,39}$')<>jsonb_array_length(sel->'columns')
      then raise exception 'Worksheet profile or selection unavailable' using errcode='42501'; end if;
    end if;
    result:=public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload-array['worksheetSelection','worksheetProfileHash']);
    if result->>'state' not in ('reserved','existing') then return result; end if;
    -- The inner owner holds the run lock and has already checked the complete identity.
    select * into bound from public.workspace_ai_worksheet_lookups where run_id=p_id;
    if result->>'state'='reserved' and sel is not null then
      insert into public.workspace_ai_worksheet_lookups(run_id,org_id,actor_id,conversation_id,turn,policy_id,configuration_hash,canvas_id,selection)
        values(p_id,p_org_id,p_actor_id,(p_payload->>'conversationId')::uuid,(p_payload->>'turn')::integer,sid,config,
          coalesce(p_payload#>>'{conversation,canvasId}','default'),sel);
    elsif bound.selection is distinct from sel then raise exception 'Worksheet selection changed' using errcode='40001'; end if;
    return result;
  end if;
  select * into bound from public.workspace_ai_worksheet_lookups where run_id=p_id;
  if bound.run_id is not null and (bound.org_id<>p_org_id or bound.actor_id<>p_actor_id) then
    raise exception 'Worksheet owner unavailable' using errcode='42501'; end if;

  if p_action='claim' then
    if bound.run_id is not null and not exists(select 1 from public.workspace_ai_worksheet_profiles
      where policy_id=bound.policy_id and configuration_hash=bound.configuration_hash for share) then
      raise exception 'Worksheet profile unavailable' using errcode='42501'; end if;
    return public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload);
  end if;
  if bound.run_id is null and tool is null then
    return public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload);
  end if;
  if p_payload->>'outcome' in ('failed','canceled') and tool is null then
    return public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload);
  end if;
  -- The legacy result owner atomically records the actual root, outcome, usage,
  -- placeholder and message IDs. Only stable addresses and requested predicates
  -- accompany that transaction; raw cells never enter SDK or stored assistant text.
  if bound.run_id is null or tool is null or p_payload->>'outcome' is distinct from 'succeeded'
    or p_payload->>'replyKind' is distinct from 'answer' or p_payload->>'replyText' is distinct from 'Worksheet lookup completed.'
    or tool-array['callId','evidence']<>'{}'::jsonb or nullif(btrim(tool->>'callId'),'') is null or length(tool->>'callId')>200
    or jsonb_typeof(evidence) is distinct from 'object' or not evidence ?& array['version','actorId','organizationId','canvasId','selection','query','searchedRows','rows']
    or evidence-array['version','actorId','organizationId','canvasId','selection','query','searchedRows','rows']<>'{}'::jsonb
    or evidence->'version' is distinct from '1'::jsonb or evidence->>'actorId' is distinct from bound.actor_id::text
    or evidence->>'organizationId' is distinct from bound.org_id::text or evidence->>'canvasId' is distinct from bound.canvas_id
    or evidence->'selection' is distinct from bound.selection or (p_payload->>'conversationId')::uuid is distinct from bound.conversation_id
    or (p_payload->>'turn')::integer is distinct from bound.turn or p_payload->>'configurationHash' is distinct from bound.configuration_hash
    or jsonb_typeof(evidence->'rows') is distinct from 'array' or jsonb_array_length(evidence->'rows')>500
    or jsonb_typeof(evidence->'searchedRows') is distinct from 'number' or (evidence->>'searchedRows')::integer not between jsonb_array_length(evidence->'rows') and 500
    or (select count(distinct r->>'rowId') from jsonb_array_elements(evidence->'rows') r)<>jsonb_array_length(evidence->'rows')
    or exists(select 1 from jsonb_array_elements(evidence->'rows') r where jsonb_typeof(r) is distinct from 'object'
      or r-array['rowId','rowRevision']<>'{}'::jsonb or (r->>'rowId')::uuid is null or coalesce(r->>'rowRevision','') !~ '^[1-9][0-9]{0,9}$')
    or jsonb_typeof(evidence->'query') is distinct from 'object' or (evidence->'query')-array['columns','equals']<>'{}'::jsonb
    or jsonb_typeof(evidence#>'{query,columns}') is distinct from 'array' or jsonb_array_length(evidence#>'{query,columns}') not between 1 and 26
    or not ((bound.selection->'columns') @> (evidence#>'{query,columns}'))
    or jsonb_typeof(evidence#>'{query,equals}') is distinct from 'array' or jsonb_array_length(evidence#>'{query,equals}') not between 1 and 8
    or exists(select 1 from jsonb_array_elements(evidence#>'{query,equals}') q where q-array['column','value']<>'{}'::jsonb
      or not q ?& array['column','value'] or not (bound.selection->'columns' ? (q->>'column')) or jsonb_typeof(q->'value') not in ('string','number','boolean','null'))
    then raise exception 'Invalid worksheet terminal receipt' using errcode='22023'; end if;
  select * into run from public.workspace_ai_runs where id=p_id and org_id=p_org_id and actor_id=p_actor_id for update;
  if not found or run.provider_response_id is distinct from p_payload->>'providerSessionId'
    or run.usage#>>'{managed,binding,rootTurnId}' is distinct from p_payload->>'rootTurnId' then
    raise exception 'Worksheet root unavailable' using errcode='42501'; end if;
  receipt:=tool||jsonb_build_object('rootTurnId',p_payload->>'rootTurnId','providerSessionId',p_payload->>'providerSessionId');
  select * into bound from public.workspace_ai_worksheet_lookups where run_id=p_id for update;
  if bound.terminal is not null and bound.terminal is distinct from receipt then raise exception 'Worksheet terminal changed' using errcode='40001'; end if;
  result:=public.manage_workspace_ai_conversation_before_report_creation(p_action,p_id,p_org_id,p_actor_id,p_payload-'worksheet');
  if result->>'state'='recorded' then update public.workspace_ai_worksheet_lookups set terminal=receipt where run_id=p_id and terminal is null; end if;
  return result;
end $$;
$writer$;
  revoke all on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
  grant execute on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) to service_role;
end $install$;

-- A server setting alone cannot make a source available. The same member
-- allowance and private worksheet registration must both be current.
create function public.workspace_ai_worksheet_profile_ready(p_org uuid,p_actor uuid,p_policy uuid,p_project text,p_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare readiness jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor then return false; end if;
  if not exists(select 1 from public.workspace_ai_worksheet_profiles w where w.policy_id=p_policy and w.configuration_hash=p_hash) then return false; end if;
  readiness:=public.read_workspace_ai_staging_managed_policy(p_org,p_actor,p_policy,'staging',p_project);
  return coalesce(readiness->>'state'='ready' and readiness#>>'{binding,policyId}'=p_policy::text
    and readiness#>>'{binding,environment}'='staging' and readiness#>>'{binding,providerProjectId}'=p_project,false);
end $$;
revoke all on function public.workspace_ai_worksheet_profile_ready(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.workspace_ai_worksheet_profile_ready(uuid,uuid,uuid,text,text) to service_role;

-- Resolve only the named, authorized view. The native reader checks canvas and
-- table rights and locks the selected data. No raw row values are returned here.
create function public.resolve_native_worksheet_report_fields(p_org uuid,p_canvas text,p_view uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; book uuid;
begin
  if auth.uid() is null or p_canvas is null then raise exception 'Worksheet unavailable' using errcode='42501'; end if;
  snapshot:=public.native_table_analysis(p_org,p_view,p_canvas);
  select coalesce(v.workbook_id,v.id) into strict book from public.organization_data_views v
    where v.org_id=p_org and v.id=p_view and v.source='table' and v.table_id=(snapshot#>>'{view,tableId}')::uuid;
  return jsonb_build_object('workbookId',book,'viewId',p_view,'tableId',snapshot#>'{view,tableId}',
    'viewRevision',snapshot#>'{view,revision}','columns',coalesce((select jsonb_agg(jsonb_build_object('key',c->>'key','label',c->>'label','type',c->>'type'))
    from jsonb_array_elements(snapshot->'columns') c where (snapshot#>'{view,config,columns}') ? (c->>'key') and coalesce((c->>'queryable')::boolean,true)), '[]'::jsonb));
end $$;
revoke all on function public.resolve_native_worksheet_report_fields(uuid,text,uuid) from public,anon,service_role;
grant execute on function public.resolve_native_worksheet_report_fields(uuid,text,uuid) to authenticated;
commit;
