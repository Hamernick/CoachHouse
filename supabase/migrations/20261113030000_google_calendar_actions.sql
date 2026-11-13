begin;

-- Optional capability upgrades bind their one-time intent to the existing
-- Google account and connection generation. Ordinary connection stays empty.
alter table public.google_calendar_oauth_intents
 add column requested_capabilities text[] not null default '{}',
 add column expected_google_subject text,
 add column expected_connection_revision uuid,
 add constraint google_calendar_oauth_intent_capabilities check(
  requested_capabilities <@ array['availability','events']::text[]
  and array_position(requested_capabilities,null) is null),
 add constraint google_calendar_oauth_intent_connection_binding check(
  (cardinality(requested_capabilities)=0 and expected_google_subject is null and expected_connection_revision is null)
  or (cardinality(requested_capabilities)>0 and expected_google_subject is not null and expected_connection_revision is not null));

-- Private effect evidence, separate from replaceable Calendar sync state.
-- No connection FK: disconnect/reconnect must not erase uncertain dispatches.
create table public.google_calendar_reviewed_actions (
 operation_id uuid primary key,
 actor_id uuid not null references auth.users(id) on delete cascade,
 org_id uuid not null references public.organizations(user_id) on delete cascade,
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=131072),
 payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
 state text not null default 'reviewed' check(state in ('reviewed','dispatching','confirmed','rejected','unknown','canceled')),
 result jsonb check(result is null or (jsonb_typeof(result)='object' and octet_length(result::text)<=131072)),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp()
);
create index google_calendar_reviewed_actions_actor_org
 on public.google_calendar_reviewed_actions(actor_id,org_id,created_at desc,operation_id);
alter table public.google_calendar_reviewed_actions enable row level security;
alter table public.google_calendar_reviewed_actions force row level security;
revoke all on public.google_calendar_reviewed_actions from public,anon,authenticated,service_role;

create function public.google_calendar_reviewed_action(
 p_actor_id uuid,p_org_id uuid,p_operation_id uuid,p_command text,
 p_payload jsonb default null,p_expected_hash text default null,p_result jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 connection public.google_calendar_connections%rowtype;
 action public.google_calendar_reviewed_actions%rowtype;
 projection jsonb;
 target_state text;
 won boolean:=false;
begin
 if p_actor_id is null or p_org_id is null then
  raise exception 'Calendar access unavailable' using errcode='42501'; end if;
 if p_command is null or p_command not in ('authorize','prepare','read','list','claim','cancel','settle')
  or (p_command not in ('authorize','list') and p_operation_id is null) then
  raise exception 'Invalid Calendar command' using errcode='22023'; end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Calendar action requires read committed isolation' using errcode='40001'; end if;

 -- Match the established organization/membership admission order before any
 -- receipt, including retries. Closure and revocation retain stored evidence.
 perform public.guard_organization_closure(p_org_id);
 if p_actor_id<>p_org_id then
  perform 1 from public.organization_memberships
   where org_id=p_org_id and member_id=p_actor_id for share;
  if not found then raise exception 'Calendar access unavailable' using errcode='42501'; end if;
 end if;
 -- One short connection-row fence serializes different reviewed intents too.
 -- The lock ends at the RPC commit; it never spans a provider HTTP request.
 select * into connection from public.google_calendar_connections
  where user_id=p_actor_id for update;
 if not found or not connection.enabled or connection.status<>'connected' or connection.refresh_secret is null then
  raise exception 'Calendar connection unavailable' using errcode='42501'; end if;

 if p_command='authorize' then
  if p_operation_id is not null or p_expected_hash is not null or p_result is not null
   or (p_payload is not null and (jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>131072)) then
   raise exception 'Invalid Calendar authorization' using errcode='22023'; end if;
  if p_payload is not null then
   if jsonb_typeof(p_payload->'googleSubject') is distinct from 'string'
    or coalesce(jsonb_typeof(p_payload->'calendarId'),'missing') not in ('string','null')
    or jsonb_typeof(p_payload->'connectionRevision') is distinct from 'string'
    or jsonb_typeof(p_payload->'requireRevision') is distinct from 'boolean'
    or jsonb_typeof(p_payload->'requireWrite') is distinct from 'boolean'
    or exists(select 1 from jsonb_object_keys(p_payload) key where key not in
     ('googleSubject','calendarId','connectionRevision','requireRevision','requireWrite')) then
    raise exception 'Invalid Calendar authorization' using errcode='22023'; end if;
   if p_payload->>'googleSubject' is distinct from connection.google_subject
    or (p_payload->>'calendarId' is not null and not exists(select 1 from jsonb_array_elements(connection.state->'selected') selected
     where selected->>'id'=p_payload->>'calendarId')) then
    raise exception 'Calendar access unavailable' using errcode='42501'; end if;
   if (p_payload->>'requireRevision')::boolean and p_payload->>'connectionRevision' is distinct from connection.revision::text then
    raise exception 'Calendar connection changed' using errcode='40001'; end if;
   if (p_payload->>'requireWrite')::boolean
    and not(connection.granted_scopes && array['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar']) then
    raise exception 'Calendar write scope unavailable' using errcode='42501'; end if;
  end if;
  return jsonb_build_object('authorized',true);
 end if;

 if p_command='list' then
  if p_operation_id is not null or p_payload is not null or p_expected_hash is not null or p_result is not null then
   raise exception 'Invalid Calendar command' using errcode='22023'; end if;
  select coalesce(jsonb_agg(item order by created_at desc,operation_id),'[]'::jsonb) into projection
   from (select created_at,operation_id,jsonb_build_object(
    'operationId',operation_id,'orgId',org_id,'payload',payload,'payloadHash',payload_hash,
    'state',state,'createdAt',created_at,'updatedAt',updated_at,'result',result) item
    from public.google_calendar_reviewed_actions
    where actor_id=p_actor_id and org_id=p_org_id and payload->>'googleSubject'=connection.google_subject
    order by created_at desc,operation_id limit 20) recent;
  return projection;
 end if;

 if p_command='prepare' then
  if not(connection.granted_scopes && array['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar']) then
   raise exception 'Calendar write scope unavailable' using errcode='42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>131072
   or p_payload->>'actorId' is distinct from p_actor_id::text
   or p_payload->>'orgId' is distinct from p_org_id::text
   or p_payload->>'operationId' is distinct from p_operation_id::text
   or p_payload->>'googleSubject' is distinct from connection.google_subject
   or p_payload->>'connectionRevision' is distinct from connection.revision::text
   or coalesce(p_payload->>'payloadHash','') !~ '^[0-9a-f]{64}$'
   or (p_expected_hash is not null and p_expected_hash is distinct from p_payload->>'payloadHash')
   or p_result is not null then
   raise exception 'Invalid Calendar review' using errcode='22023'; end if;
  if not exists(select 1 from jsonb_array_elements(connection.state->'selected') selected
   where selected->>'id'=p_payload->>'calendarId') then
   raise exception 'Calendar selection unavailable' using errcode='42501'; end if;
  if not exists(select 1 from public.google_calendar_reviewed_actions where operation_id=p_operation_id)
   and exists(select 1 from public.google_calendar_reviewed_actions
    where actor_id=p_actor_id and org_id=p_org_id and state in ('dispatching','unknown')
     and payload->>'googleSubject'=connection.google_subject and payload->>'calendarId'=p_payload->>'calendarId') then
   raise exception 'An unresolved Calendar action requires reconciliation' using errcode='40001'; end if;
  insert into public.google_calendar_reviewed_actions(operation_id,actor_id,org_id,payload,payload_hash)
   values(p_operation_id,p_actor_id,p_org_id,p_payload,p_payload->>'payloadHash')
   on conflict(operation_id) do nothing;
 elsif p_payload is not null then
  raise exception 'Invalid Calendar command' using errcode='22023';
 end if;

 select * into action from public.google_calendar_reviewed_actions
  where operation_id=p_operation_id and actor_id=p_actor_id and org_id=p_org_id for update;
 if not found or action.payload->>'googleSubject' is distinct from connection.google_subject then
  raise exception 'Calendar action unavailable' using errcode='42501'; end if;
 if p_command='prepare' and action.payload is distinct from p_payload then
  raise exception 'Calendar operation reused' using errcode='23505'; end if;
 if p_command in ('claim','cancel','settle') and p_expected_hash is distinct from action.payload_hash then
  raise exception 'Calendar review changed' using errcode='40001'; end if;
 if p_command<>'settle' and p_result is not null then
  raise exception 'Invalid Calendar result' using errcode='22023'; end if;

 if p_command='claim' and action.state='reviewed' then
  if not(connection.granted_scopes && array['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar']) then
   raise exception 'Calendar write scope unavailable' using errcode='42501'; end if;
  if action.payload->>'connectionRevision' is distinct from connection.revision::text then
   raise exception 'Calendar connection changed' using errcode='40001'; end if;
  if not exists(select 1 from jsonb_array_elements(connection.state->'selected') selected
   where selected->>'id'=action.payload->>'calendarId') then
   raise exception 'Calendar selection unavailable' using errcode='42501'; end if;
  if exists(select 1 from public.google_calendar_reviewed_actions
   where actor_id=p_actor_id and org_id=p_org_id and operation_id<>p_operation_id
    and state in ('dispatching','unknown') and payload->>'googleSubject'=connection.google_subject
    and payload->>'calendarId'=action.payload->>'calendarId') then
   raise exception 'An unresolved Calendar action requires reconciliation' using errcode='40001'; end if;
  update public.google_calendar_reviewed_actions set state='dispatching',updated_at=clock_timestamp()
   where operation_id=p_operation_id returning * into action;
  won:=true;
 elsif p_command='cancel' and action.state='reviewed' then
  update public.google_calendar_reviewed_actions set state='canceled',updated_at=clock_timestamp()
   where operation_id=p_operation_id returning * into action;
 elsif p_command='settle' then
  target_state:=p_result->>'state';
  if p_result is null or jsonb_typeof(p_result)<>'object' or octet_length(p_result::text)>131072
   or target_state is null or target_state not in ('confirmed','rejected','unknown') then
   raise exception 'Invalid Calendar result' using errcode='22023'; end if;
  if action.state in ('dispatching','unknown') then
   update public.google_calendar_reviewed_actions set state=target_state,result=p_result,updated_at=clock_timestamp()
    where operation_id=p_operation_id returning * into action;
  elsif action.state is distinct from target_state or action.result is distinct from p_result then
   raise exception 'Calendar result changed' using errcode='40001';
  end if;
 end if;
 projection:=jsonb_build_object('operationId',action.operation_id,'orgId',action.org_id,
  'payload',action.payload,'payloadHash',action.payload_hash,'state',action.state,
  'createdAt',action.created_at,'updatedAt',action.updated_at,'result',action.result);
 if p_command='claim' then return jsonb_build_object('claimed',won,'action',projection); end if;
 return projection;
end $$;
revoke all on function public.google_calendar_reviewed_action(uuid,uuid,uuid,text,jsonb,text,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.google_calendar_reviewed_action(uuid,uuid,uuid,text,jsonb,text,jsonb) to service_role;
comment on table public.google_calendar_reviewed_actions is
 'Private reviewed Calendar effect evidence. Dispatch is claimed once; unknown effects cannot be rearmed. No provider dispatch, retries, cleanup scheduler or connection cascade is implemented by this store.';
commit;
