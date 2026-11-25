-- Administrator-issued standing access for an owner's explicitly pinned local
-- plain chat profile. Issuing a grant is a separate operation. Disabling the
-- immutable parent policy revokes the grant, including claims after reserve.
begin;

create table public.workspace_ai_personal_staging_grants (
  policy_id uuid primary key references public.workspace_ai_staging_managed_policies(id),
  local_profile_hash text not null check (local_profile_hash ~ '^[a-f0-9]{64}$'),
  approval_reference text not null check (length(trim(approval_reference)) between 1 and 200),
  granted_at timestamptz not null default clock_timestamp()
);
alter table public.workspace_ai_personal_staging_grants enable row level security;
revoke all on public.workspace_ai_personal_staging_grants from public, anon, authenticated, service_role;

-- Retain each environment's existing trial rules, including historical slot caps.
do $migration$
declare definition text:=pg_get_functiondef('public.workspace_ai_staging_managed_status_locked(uuid,uuid,uuid,text,text)'::regprocedure);
begin
  execute replace(definition,'FUNCTION public.workspace_ai_staging_managed_status_locked(','FUNCTION public.workspace_ai_trial_staging_status_locked(');
end $migration$;
revoke all on function public.workspace_ai_trial_staging_status_locked(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
create or replace function public.workspace_ai_staging_managed_status_locked(
  p_org_id uuid,p_actor_id uuid,p_policy_id uuid,p_environment text,p_provider_project_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  profile text;
  policy public.workspace_ai_staging_managed_policies;
  reason text;
begin
  select local_profile_hash into profile from public.workspace_ai_personal_staging_grants where policy_id=p_policy_id;
  if not found then
    return public.workspace_ai_trial_staging_status_locked(p_org_id,p_actor_id,p_policy_id,p_environment,p_provider_project_id);
  end if;
  select * into strict policy from public.workspace_ai_staging_managed_policies where id=p_policy_id;
  if not policy.enabled or policy.activated_at is null then reason:='staging_disabled';
  elsif policy.org_id is distinct from p_org_id or p_org_id is distinct from p_actor_id
    or policy.actor_ids is distinct from array[p_actor_id] or p_environment is distinct from 'staging'
    or policy.provider_project_id is distinct from p_provider_project_id
    or policy.question_profile_hash is not null or (to_jsonb(policy)->>'native_context_profile_hash') is not null then reason:='staging_not_authorized';
  elsif not policy.unknown_expense_accepted or not policy.potential_concurrent_expense_accepted
    or clock_timestamp()<policy.starts_at then reason:='staging_allowance_unapproved';
  elsif exists(select 1 from public.workspace_ai_runs r where r.org_id=p_org_id
    and r.target->>'runtime'='managed_chat' and r.usage#>>'{managed,accounting,staging,environment}'='staging'
    and r.status in ('reserved','running','reconciling') and r.settled_at is null) then reason:='staging_capacity_busy';
  end if;
  if reason is not null then
    return jsonb_build_object('state','denied','policyId',p_policy_id,'reason',reason,'dispatch',false);
  end if;
  return jsonb_build_object('state','ready','binding',jsonb_build_object('policyId',p_policy_id,
    'environment','staging','providerProjectId',p_provider_project_id),'personalProfileHash',profile,
    'activeNewTurns',0,'memberMaxCredits',0,'maximumProviderExposureMicrodollars',null,'providerExpenseState','unknown','dispatch',false);
end $$;
revoke all on function public.workspace_ai_staging_managed_status_locked(uuid,uuid,uuid,text,text)
  from public,anon,authenticated,service_role;

-- The question/commercial routers delegate plain staging turns to these two
-- functions. Keep their existing auth, claim identity, locks and replay rules.
do $migration$
declare
  reserve_id regprocedure := 'public.workspace_ai_managed_chat_admit_before_questions_locked(uuid,uuid,uuid,jsonb)'::regprocedure;
  claim_id regprocedure;
  source text;
  needle text;
begin
  select p.oid into strict claim_id from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('workspace_ai_managed_chat_claim_locked','workspace_ai_managed_chat_claim_before_commercial')
    and strpos(p.prosrc,'if active>=1 or observed>=policy.allowance_microdollars')>0;
  source:=pg_get_functiondef(reserve_id);
  needle:='if p_payload->''target''->>''runtime'' is distinct from ''managed_chat'' then';
  if length(source)-length(replace(source,needle,''))<>length(needle) then raise exception 'Personal staging reserve prerequisite changed'; end if;
  execute replace(source,needle,$reserve$
 if readiness ? 'personalProfileHash' and readiness->>'personalProfileHash' is distinct from p_payload->>'configurationHash' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');
 end if;
 $reserve$||needle);

  source:=pg_get_functiondef(claim_id);
  needle:='or clock_timestamp()<policy.starts_at or clock_timestamp()>=policy.expires_at';
  if length(source)-length(replace(source,needle,''))<>length(needle) then raise exception 'Personal staging claim prerequisite changed'; end if;
  source:=replace(source,needle,$claim$
   or clock_timestamp()<policy.starts_at
   or (case when exists(select 1 from public.workspace_ai_personal_staging_grants g where g.policy_id=policy.id)
     then not exists(select 1 from public.workspace_ai_personal_staging_grants g where g.policy_id=policy.id
       and g.local_profile_hash=run.usage#>>'{managed,binding,identity,configurationHash}'
       and policy.actor_ids=array[p_actor_id] and p_actor_id=p_org_id
       and policy.question_profile_hash is null and (to_jsonb(policy)->>'native_context_profile_hash') is null)
     else clock_timestamp()>=policy.expires_at end)$claim$);
  needle:='if active>=1 or observed>=policy.allowance_microdollars then';
  if length(source)-length(replace(source,needle,''))<>length(needle) then raise exception 'Personal staging observed usage prerequisite changed'; end if;
  execute replace(source,needle,$claim$if active>=1 or (observed>=policy.allowance_microdollars and not exists(
    select 1 from public.workspace_ai_personal_staging_grants g where g.policy_id=policy.id)) then$claim$);
end $migration$;
commit;
