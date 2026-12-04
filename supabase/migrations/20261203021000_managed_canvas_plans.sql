begin;

-- An operator provisions one window for this configuration and member. A
-- competing tab cannot consume another trial or overwrite the first run.
create table public.workspace_ai_canvas_plan_trials (
  org_id uuid not null, actor_id uuid not null, canvas_key text not null,
  policy_id uuid not null references public.workspace_ai_staging_managed_policies(id),
  configuration_hash text not null check (configuration_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null, run_id uuid unique,
  primary key(org_id,actor_id,canvas_key,configuration_hash)
);
alter table public.workspace_ai_canvas_plan_trials enable row level security;
revoke all on table public.workspace_ai_canvas_plan_trials from public,anon,authenticated,service_role;

-- A standing personal staging grant continues to accept its ordinary hash.
-- Only this separately claimed root turn may use the plan hash. Both the
-- reserve and provider-claim paths retain their original policy readiness.
create function public.workspace_ai_canvas_plan_trial_allows(
 p_id uuid,p_org uuid,p_actor uuid,p_target jsonb,p_hash text,p_stage jsonb
) returns boolean language sql volatile security definer set search_path='' as $$
 select exists (
   select from public.workspace_ai_canvas_plan_trials t
   join public.workspace_ai_staging_managed_policies policy on policy.id=t.policy_id
   join public.workspace_ai_personal_staging_grants grant_row on grant_row.policy_id=policy.id
   where t.run_id=p_id and t.org_id=p_org and t.actor_id=p_actor and t.configuration_hash=p_hash
    and t.canvas_key=coalesce(p_target->>'canvasId','default') and t.expires_at>clock_timestamp()
    and policy.id::text=p_stage->>'policyId' and policy.org_id=p_org and policy.actor_ids=array[p_actor]
    and policy.enabled and p_stage->>'environment'='staging' and policy.provider_project_id=p_stage->>'providerProjectId'
    and p_target->>'runtime'='managed_chat' and p_target->>'mode'='new_objective'
    and p_target#>>'{conversation,id}'=p_id::text and p_target#>>'{conversation,parentId}' is null
    and p_target#>>'{conversation,turn}'='1' and p_target->>'userId'=p_actor::text
 )
$$;
revoke all on function public.workspace_ai_canvas_plan_trial_allows(uuid,uuid,uuid,jsonb,text,jsonb) from public,anon,authenticated,service_role;

-- Apply only these two exact guards to the functions currently installed.
do $guard$
declare reserve_id regprocedure:='public.workspace_ai_managed_chat_admit_before_questions_locked(uuid,uuid,uuid,jsonb)'::regprocedure;
 claim_id regprocedure; definition text; needle text;
begin
 definition:=pg_get_functiondef(reserve_id);
 needle:=$match$if readiness ? 'personalProfileHash' and readiness->>'personalProfileHash' is distinct from p_payload->>'configurationHash' then$match$;
 if length(definition)-length(replace(definition,needle,''))<>length(needle) then raise exception 'Personal staging reserve prerequisite changed'; end if;
 execute replace(definition,needle,$replacement$if readiness ? 'personalProfileHash' and readiness->>'personalProfileHash' is distinct from p_payload->>'configurationHash'
   and not public.workspace_ai_canvas_plan_trial_allows(p_id,p_org_id,p_actor_id,p_payload->'target',p_payload->>'configurationHash',stage) then$replacement$);
 needle:=$match$g.local_profile_hash=run.usage#>>'{managed,binding,identity,configurationHash}'$match$;
 select p.oid into strict claim_id from pg_proc p where p.pronamespace='public'::regnamespace
  and p.proname in ('workspace_ai_managed_chat_claim_locked','workspace_ai_managed_chat_claim_before_commercial') and strpos(p.prosrc,needle)>0;
 definition:=pg_get_functiondef(claim_id);
 if length(definition)-length(replace(definition,needle,''))<>length(needle) then raise exception 'Personal staging claim prerequisite changed'; end if;
 execute replace(definition,needle,$replacement$(g.local_profile_hash=run.usage#>>'{managed,binding,identity,configurationHash}'
   or public.workspace_ai_canvas_plan_trial_allows(p_id,p_org_id,p_actor_id,run.target,run.usage#>>'{managed,binding,identity,configurationHash}',run.usage#>'{managed,accounting,staging}'))$replacement$);
end $guard$;

-- The existing accounting transaction settles the same provider operation. Only
-- the authorized service-side binder can replace its plain reply with a proposal.
create function public.manage_workspace_ai_canvas_plan(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.workspace_ai_runs; plan jsonb; authz jsonb; settled jsonb;
begin
  if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id or p_actor_id is null then
    raise exception 'Canvas plan unavailable' using errcode='42501'; end if;
  if p_action='claim' then
    if p_id is null or public.can_use_workspace_ai(p_org_id,p_actor_id) is not true then return 'false'::jsonb; end if;
    if public.workspace_canvas_actor_can(p_org_id,coalesce(p_payload->>'canvasId','default'),p_actor_id,'view') is not true then return 'false'::jsonb; end if;
    update public.workspace_ai_canvas_plan_trials set run_id=p_id
      where org_id=p_org_id and actor_id=p_actor_id and canvas_key=coalesce(p_payload->>'canvasId','default')
      and configuration_hash=p_payload->>'configurationHash' and expires_at>clock_timestamp()
      and (run_id is null or run_id=p_id);
    return to_jsonb(found);
  end if;
  authz:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
  if authz->>'state' is distinct from 'authorized' then raise exception 'Canvas plan unavailable' using errcode='42501'; end if;
  select * into strict r from public.workspace_ai_runs where id=p_id and org_id=p_org_id and actor_id=p_actor_id for update;
  if r.target->>'runtime' is distinct from 'managed_chat' or r.target->>'mode' is distinct from 'new_objective'
    or r.target#>>'{conversation,id}' is distinct from p_id::text or r.target#>>'{conversation,parentId}' is not null
    or r.usage#>>'{managed,binding,nativeContext}' is not null or coalesce(r.prompt,'') !~* '^[[:space:]]*((could|can|would) you[[:space:]]+)?(please[[:space:]]+)?(create|make|build|draft|generate|prepare)[[:space:]]+((me[[:space:]]+)?(a|an|the|one)[[:space:]]+)?(canvas plan\y|plan\y.*\y(on|onto|to)[[:space:]]+((my|our|the|this)[[:space:]]+)?canvas\y)'
    then raise exception 'Canvas plan requires a new source-free chat' using errcode='42501'; end if;
  if p_action='snapshot' then
    plan:=r.proposal::jsonb;
    if r.status<>'succeeded' or plan->>'responseKind' is distinct from 'proposal' then raise exception 'Canvas plan unavailable'; end if;
    return jsonb_build_object('version',1,'id',p_id,'status',r.status,'credits',r.charged_credits,
      'result',plan,'resultRevision',1,'applicability','review_required');
  end if;
  if not exists (select from public.workspace_ai_canvas_plan_trials where run_id=p_id and org_id=p_org_id and actor_id=p_actor_id
    and canvas_key=coalesce(r.target->>'canvasId','default')
    and configuration_hash=r.usage#>>'{managed,binding,identity,configurationHash}') then
    raise exception 'Canvas plan trial unavailable' using errcode='42501'; end if;
  plan:=p_payload->'canvasPlan';
  if p_action is distinct from 'result' or p_payload->>'outcome' is distinct from 'succeeded' or p_payload->>'replyKind' is distinct from 'answer'
    or p_payload ?| array['worksheet','publicGrantPlan','publicFunding'] or p_payload->>'parentRunId' is not null
    or jsonb_typeof(plan) is distinct from 'object' or octet_length(plan::text)>32000
    or plan->>'responseKind' is distinct from 'proposal' or plan->>'runId' is distinct from p_id::text
    or plan->'target' is distinct from (r.target-array['runtime','kind','userId','conversation'])
    or plan->>'summary' is distinct from p_payload->>'replyText' or plan->'sources' is distinct from '[]'::jsonb
    or jsonb_typeof(plan->'items') is distinct from 'array' or jsonb_array_length(plan->'items') not between 1 and 6
    or exists(select from jsonb_array_elements(plan->'items') i where i->>'kind' not in ('note','form','data_view') or i->>'referenceId' is not null or i->'evidenceIds' is distinct from '[]'::jsonb)
    or plan#>'{dependencies,records}' is distinct from '[]'::jsonb or (plan->'dependencies')-array['version','records','contextFingerprint']<>'{}'::jsonb
    or coalesce(plan#>>'{dependencies,contextFingerprint}','') !~ '^[a-f0-9]{64}$'
    or r.provider_response_id is distinct from p_payload->>'providerSessionId' or r.usage#>>'{managed,binding,rootTurnId}' is distinct from p_payload->>'rootTurnId'
    then raise exception 'Invalid canvas plan' using errcode='22023'; end if;
  if r.status='succeeded' and r.proposal::jsonb is distinct from plan then
    raise exception 'Canvas plan replay changed' using errcode='40001'; end if;
  settled:=public.manage_workspace_ai_conversation('result',p_id,p_org_id,p_actor_id,p_payload-'canvasPlan');
  if settled->>'state' is distinct from 'recorded' then raise exception 'Unconfirmed canvas plan'; end if;
  update public.workspace_ai_runs set proposal=plan::text where id=p_id;
  return settled;
end $$;
revoke all on function public.manage_workspace_ai_canvas_plan(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_canvas_plan(text,uuid,uuid,uuid,jsonb) to service_role;

-- A disconnect can replay an ordinary completion after a plan is already durable.
-- Keep the immutable typed result while permitting explicit retention/redaction.
create function public.preserve_completed_managed_canvas_plan() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.status='succeeded' and old.target->>'runtime'='managed_chat' and old.proposal is not null and new.proposal is not null
    and old.proposal::jsonb->>'responseKind'='proposal' and new.proposal::jsonb->>'responseKind' in ('answer','clarify')
    then new.proposal:=old.proposal; end if;
  return new;
end $$;
create trigger preserve_completed_managed_canvas_plan before update of proposal on public.workspace_ai_runs
 for each row execute function public.preserve_completed_managed_canvas_plan();
revoke all on function public.preserve_completed_managed_canvas_plan() from public,anon,authenticated,service_role;

-- Report only the request holder's receipt state. The application independently
-- reads the actual table through the normal field and canvas permission checks.
create function public.read_canvas_plan_budget_receipt(p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); org uuid:=(p_command->>'organizationId')::uuid; receipt public.organization_data_view_receipts;
begin
  if actor is null or not coalesce(public.data_view_workspace_access(org,false),false)
    or p_command->>'action' is distinct from 'create_view' or p_command#>>'{source,kind}' is distinct from 'new_table'
    or octet_length(p_command::text)>16000 then raise exception 'Budget receipt unavailable' using errcode='42501'; end if;
  perform public.guard_organization_closure(org,true);
  select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=(p_command->>'requestId')::uuid;
  if not found then return 'null'::jsonb; end if;
  if receipt.actor_id is distinct from actor then raise exception 'Budget receipt unavailable' using errcode='42501'; end if;
  if receipt.command is distinct from p_command then raise exception 'Budget request changed' using errcode='40001'; end if;
  return receipt.result;
end $$;
revoke all on function public.read_canvas_plan_budget_receipt(jsonb) from public,anon,service_role;
grant execute on function public.read_canvas_plan_budget_receipt(jsonb) to authenticated;
commit;
