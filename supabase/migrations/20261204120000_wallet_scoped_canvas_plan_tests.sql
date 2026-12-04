-- Optional operator-issued, revocable plan test access for a personal staging
-- account. The credit lot is an eligibility requirement; staging member billing
-- remains zero. Independent run counts keep unknown provider spend bounded by
-- number of starts. This migration grants no access by itself.
begin;
create table public.workspace_ai_canvas_plan_test_grants (
  policy_id uuid primary key references public.workspace_ai_personal_staging_grants(policy_id),
  lot_id uuid not null unique references public.ai_credit_lots(id),
  configuration_hash text not null check(configuration_hash ~ '^[a-f0-9]{64}$'),
  max_runs integer not null check(max_runs between 1 and 100),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create table public.workspace_ai_canvas_plan_test_claims (
  run_id uuid primary key references public.workspace_ai_runs(id) deferrable initially deferred,
  policy_id uuid not null references public.workspace_ai_canvas_plan_test_grants(policy_id),
  canvas_key text not null
);
create index workspace_ai_canvas_plan_test_claims_policy on public.workspace_ai_canvas_plan_test_claims(policy_id);
alter table public.workspace_ai_canvas_plan_test_grants enable row level security;
alter table public.workspace_ai_canvas_plan_test_claims enable row level security;
revoke all on public.workspace_ai_canvas_plan_test_grants,public.workspace_ai_canvas_plan_test_claims from public,anon,authenticated,service_role;

-- The preview passes no policy ID; reserve/dispatch require the actual staging
-- policy. Both transactional paths already hold the global AI policy lock.
create function public.workspace_ai_personal_plan_test_allows(
  p_run uuid,p_org uuid,p_actor uuid,p_canvas text,p_hash text,p_policy uuid,p_consume boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  g public.workspace_ai_canvas_plan_test_grants; prior public.workspace_ai_canvas_plan_test_claims;
  available bigint; used integer;
begin
  if p_run is null or p_org is null or p_actor is distinct from p_org or p_canvas is null
     or (p_consume and p_policy is null) or public.can_use_workspace_ai(p_org,p_actor) is not true
     or public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'view') is not true then return false; end if;
  select t.* into g from public.workspace_ai_canvas_plan_test_grants t
    join public.workspace_ai_staging_managed_policies policy on policy.id=t.policy_id
    join public.ai_credit_lots l on l.id=t.lot_id and l.org_id=policy.org_id
    join public.ai_credit_wallets wallet on wallet.org_id=l.org_id
    where policy.org_id=p_org and policy.actor_ids=array[p_actor] and policy.enabled
      and policy.environment='staging' and (p_policy is null or policy.id=p_policy)
      and t.configuration_hash=p_hash and t.revoked_at is null and t.expires_at>clock_timestamp()
      and wallet.enabled and (l.expires_at is null or l.expires_at>clock_timestamp())
      and not public.ai_credit_lot_restricted(l.id)
    order by t.expires_at,t.policy_id limit 1 for update of t;
  if not found then return false; end if;
  select l.credits-coalesce((select sum(e.credits) from public.ai_credit_entries e where e.lot_id=l.id),0)
    -coalesce((select sum(res.credits) from public.ai_credit_reservations res join public.workspace_ai_runs r on r.id=res.run_id
               where res.lot_id=l.id and r.settled_at is null),0)
    into available from public.ai_credit_lots l where l.id=g.lot_id;
  if available<=0 then return false; end if;
  select * into prior from public.workspace_ai_canvas_plan_test_claims where run_id=p_run;
  if found then return prior.policy_id=g.policy_id and prior.canvas_key=p_canvas; end if;
  select count(*) into used from public.workspace_ai_canvas_plan_test_claims where policy_id=g.policy_id;
  if used>=g.max_runs then return false; end if;
  if p_consume then
    insert into public.workspace_ai_canvas_plan_test_claims(run_id,policy_id,canvas_key) values(p_run,g.policy_id,p_canvas);
  end if;
  return true;
end $$;
revoke all on function public.workspace_ai_personal_plan_test_allows(uuid,uuid,uuid,text,text,uuid,boolean) from public,anon,authenticated,service_role;

-- Keep both original one-shot claim and its existing receipt path intact.
alter function public.workspace_ai_canvas_plan_trial_allows(uuid,uuid,uuid,jsonb,text,jsonb) rename to workspace_ai_canvas_plan_single_trial_allows;
create function public.workspace_ai_canvas_plan_trial_allows(p_id uuid,p_org uuid,p_actor uuid,p_target jsonb,p_hash text,p_stage jsonb)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if public.workspace_ai_canvas_plan_single_trial_allows(p_id,p_org,p_actor,p_target,p_hash,p_stage) then return true; end if;
  if p_stage->>'environment' is distinct from 'staging' or p_target->>'runtime' is distinct from 'managed_chat'
    or p_target->>'mode' is distinct from 'new_objective' or p_target#>>'{conversation,id}' is distinct from p_id::text
    or p_target#>>'{conversation,parentId}' is not null or p_target#>>'{conversation,turn}' is distinct from '1'
    or p_target->>'userId' is distinct from p_actor::text then return false; end if;
  if not exists(select from public.workspace_ai_staging_managed_policies policy where policy.id::text=p_stage->>'policyId'
    and policy.provider_project_id=p_stage->>'providerProjectId') then return false; end if;
  return public.workspace_ai_personal_plan_test_allows(p_id,p_org,p_actor,coalesce(p_target->>'canvasId','default'),p_hash,
    (p_stage->>'policyId')::uuid,true);
end $$;
revoke all on function public.workspace_ai_canvas_plan_trial_allows(uuid,uuid,uuid,jsonb,text,jsonb) from public,anon,authenticated,service_role;
do $migration$
declare
  fn regprocedure:='public.manage_workspace_ai_canvas_plan(text,uuid,uuid,uuid,jsonb)'::regprocedure;
  source text:=pg_get_functiondef(fn); anchor text; replacement text;
begin
  for anchor,replacement in select * from (values
    ('return to_jsonb(found);',
     'if found then return ''true''::jsonb; end if;
      return to_jsonb(public.workspace_ai_personal_plan_test_allows(p_id,p_org_id,p_actor_id,coalesce(p_payload->>''canvasId'',''default''),
        p_payload->>''configurationHash'',null,false));'),
    ('and configuration_hash=r.usage#>>''{managed,binding,identity,configurationHash}'') then',
     'and configuration_hash=r.usage#>>''{managed,binding,identity,configurationHash}'')
      and not exists(select from public.workspace_ai_canvas_plan_test_claims c
          where c.run_id=r.id and c.policy_id::text=r.usage#>>''{managed,accounting,staging,policyId}''
          and c.canvas_key=coalesce(r.target->>''canvasId'',''default'')) then')
  ) patches loop
    if length(source)-length(replace(source,anchor,''))<>length(anchor) then raise exception 'Canvas plan prerequisite changed'; end if;
    source:=replace(source,anchor,replacement);
  end loop;
  execute source;
end $migration$;
commit;
