begin;
create table public.workspace_ai_public_grant_plans (
  run_id uuid primary key references public.workspace_ai_runs(id) on delete cascade,
  parent_id uuid not null references public.workspace_ai_runs(id) on delete cascade,
  source_id uuid not null references public.workspace_ai_public_grants_evidence(run_id) on delete cascade,
  digest text not null check(digest~'^[a-f0-9]{64}$')
);
alter table public.workspace_ai_public_grant_plans enable row level security;
revoke all on public.workspace_ai_public_grant_plans from public,anon,authenticated,service_role;

-- The immediate parent establishes the conversation and upper turn boundary.
-- Later turns cannot change which original public search was requested.
create function public.resolve_managed_grant_plan_source(p_parent uuid,p_org uuid,p_actor uuid,p_canvas jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare parent_auth jsonb; source record; observed jsonb; notice jsonb; stamp timestamptz;
begin
  parent_auth:=public.manage_workspace_ai_conversation('read',p_parent,p_org,p_actor,'{}'::jsonb);
  if parent_auth->>'state' is distinct from 'authorized' or parent_auth->'canvasId' is distinct from p_canvas then
    raise exception 'Funding conversation unavailable' using errcode='42501'; end if;
  select e.run_id into source from public.workspace_ai_public_grants_evidence e
    where e.org_id=p_org and e.actor_id=p_actor and e.conversation_id=(parent_auth#>>'{identity,conversationId}')::uuid
      and e.turn<=(parent_auth#>>'{identity,turn}')::int order by e.turn desc limit 1;
  if not found then raise exception 'No prior verified funding search' using errcode='40001'; end if;
  observed:=public.manage_workspace_ai_grants_evidence('read',source.run_id,p_org,p_actor,jsonb_build_object('canvasId',p_canvas));
  if observed->>'state' is distinct from 'recorded' then raise exception 'Funding source unavailable' using errcode='42501'; end if;
  stamp:=(observed#>>'{evidence,observedAt}')::timestamptz;
  -- Same seven-day verification window, five-minute clock allowance and
  -- worldwide date-only deadline boundary as Finance opportunity matching.
  if stamp<clock_timestamp()-interval '7 days' or stamp>clock_timestamp()+interval '5 minutes' then
    raise exception 'Refresh the verified notices' using errcode='40001'; end if;
  for notice in select value from jsonb_array_elements(observed#>'{evidence,notices}') loop
    if notice->>'status' not in ('posted','forecasted') or (notice->>'deadlineDate' is not null and
      ((notice->>'deadlineDate')::date::timestamp at time zone 'UTC')+interval '36 hours'<clock_timestamp()) then
      raise exception 'Refresh the verified notices' using errcode='40001'; end if;
  end loop;
  return jsonb_build_object('binding',jsonb_build_object('sourceRunId',source.run_id,'digest',
    encode(sha256(convert_to((observed->'evidence')::text,'UTF8')),'hex')),'evidence',observed->'evidence');
end $$;
revoke all on function public.resolve_managed_grant_plan_source(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.manage_workspace_ai_grant_plan(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  prior public.workspace_ai_public_grant_plans%rowtype; run public.workspace_ai_runs%rowtype;
  parent uuid; source jsonb; binding jsonb:=p_payload->'publicGrantPlan'; result jsonb; authz jsonb; canvas jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Funding plan unavailable' using errcode='42501'; end if;
  if p_action='prepare' then
    source:=public.resolve_managed_grant_plan_source(p_id,p_org_id,p_actor_id,p_payload->'canvasId');
    return jsonb_build_object('state','ready','runId',p_id)||source;
  end if;
  if p_action='read' then
    authz:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
    if authz->>'state' is distinct from 'authorized' or authz->'canvasId' is distinct from p_payload->'canvasId' then
      raise exception 'Funding plan unavailable' using errcode='42501'; end if;
    select * into prior from public.workspace_ai_public_grant_plans where run_id=p_id;
    if not found then return jsonb_build_object('state','absent','runId',p_id); end if;
    source:=public.resolve_managed_grant_plan_source(prior.parent_id,p_org_id,p_actor_id,authz->'canvasId');
    if source#>>'{binding,sourceRunId}' is distinct from prior.source_id::text or source#>>'{binding,digest}' is distinct from prior.digest then
      raise exception 'Verified funding source changed' using errcode='40001'; end if;
    return jsonb_build_object('state','ready','runId',p_id)||source;
  end if;
  if p_action is distinct from 'result' or p_payload->>'outcome' is distinct from 'succeeded' or p_payload->>'replyKind' is distinct from 'answer'
    or p_payload->>'replyText' is distinct from 'Grant planning draft prepared.' or p_payload ?| array['worksheet','publicFunding']
    or jsonb_typeof(binding) is distinct from 'object' then raise exception 'Invalid funding plan result' using errcode='22023'; end if;
  select * into run from public.workspace_ai_runs r where r.id=p_id and r.org_id=p_org_id and r.actor_id=p_actor_id for update;
  if not found or btrim(regexp_replace(run.prompt,'[[:space:]]+',' ','g')) !~* '^(please )?(draft|write|create|prepare) (a |an )?(grant (application |pursuit )?plan|fundraising plan)( draft)? (using|from|based on) (those|these|the (previous|saved)) grants\.gov notices[.!?]?$'
    or run.provider_response_id is distinct from p_payload->>'providerSessionId' or run.usage#>>'{managed,binding,rootTurnId}' is distinct from p_payload->>'rootTurnId' then
    raise exception 'Invalid planning request' using errcode='42501'; end if;
  parent:=(run.target#>>'{conversation,parentId}')::uuid;canvas:=run.target->'canvasId';
  if parent is null or parent::text is distinct from p_payload->>'parentRunId' then raise exception 'Funding parent unavailable' using errcode='42501'; end if;
  source:=public.resolve_managed_grant_plan_source(parent,p_org_id,p_actor_id,canvas);
  if source->'binding' is distinct from binding then raise exception 'Funding evidence changed' using errcode='40001'; end if;
  select * into prior from public.workspace_ai_public_grant_plans where run_id=p_id;
  if found then
    if prior.parent_id<>parent or prior.source_id::text is distinct from binding->>'sourceRunId' or prior.digest is distinct from binding->>'digest' then
      raise exception 'Funding draft replay changed' using errcode='40001'; end if;
  elsif run.status='succeeded' then raise exception 'No original funding draft receipt' using errcode='40001'; end if;
  result:=public.manage_workspace_ai_conversation('result',p_id,p_org_id,p_actor_id,p_payload-'publicGrantPlan');
  if result->>'state'='recorded' then
    insert into public.workspace_ai_public_grant_plans values(p_id,parent,(binding->>'sourceRunId')::uuid,binding->>'digest') on conflict(run_id) do nothing;
  end if;
  return result;
end $$;
revoke all on function public.manage_workspace_ai_grant_plan(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_grant_plan(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
