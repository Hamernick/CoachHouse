-- Reusable INTERNAL STAGING authorization. No policy row, activation, credits,
-- provider call or renewal is created. Ordinary finite-bound admission remains.
begin;
create table public.workspace_ai_staging_managed_policies (
 id uuid primary key,
 enabled boolean not null default false,
 org_id uuid not null references public.organizations(user_id),
 actor_ids uuid[] not null check (cardinality(actor_ids) between 1 and 20 and array_position(actor_ids,null) is null),
 provider_project_id text not null check (provider_project_id ~ '^proj_[A-Za-z0-9_-]{1,190}$'),
 environment text not null default 'staging' check (environment='staging'),
 approval_reference text check (length(trim(approval_reference)) between 1 and 200),
 allowance_microdollars bigint check (allowance_microdollars between 1 and 9007199254740991),
 unknown_expense_accepted boolean not null default false,
 potential_concurrent_expense_accepted boolean not null default false,
 retained_evaluation_liabilities jsonb not null check (jsonb_typeof(retained_evaluation_liabilities)='array' and jsonb_array_length(retained_evaluation_liabilities)=5),
 starts_at timestamptz,
 expires_at timestamptz,
 activated_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 check ((starts_at is null and expires_at is null) or (starts_at is not null and expires_at>starts_at and expires_at<=starts_at+interval '24 hours')),
 check (not enabled or (approval_reference is not null and allowance_microdollars is not null and unknown_expense_accepted
   and potential_concurrent_expense_accepted and starts_at is not null and expires_at is not null and activated_at is not null))
);
alter table public.workspace_ai_staging_managed_policies enable row level security;
revoke all on public.workspace_ai_staging_managed_policies from public,anon,authenticated,service_role;
create function public.guard_workspace_ai_staging_managed_policy() returns trigger
language plpgsql security definer set search_path='' as $$
declare ref jsonb;
begin
 if tg_op='DELETE' then raise exception 'Staging policy history is immutable'; end if;
 if tg_op='UPDATE' and old.activated_at is not null then
   if (to_jsonb(new)-'enabled') is distinct from (to_jsonb(old)-'enabled') or (not old.enabled and new.enabled) then
     raise exception 'Staging policy cannot reset, recharge or renew'; end if;
 end if;
 for ref in select value from jsonb_array_elements(new.retained_evaluation_liabilities) loop
   if jsonb_typeof(ref) is distinct from 'object'
     or ref-array['ledgerReference','runId','authorizationId','configurationHash','wholeRowSha256','maximumProviderExposureMicrodollars','providerCostState']<>'{}'::jsonb
     or nullif(trim(ref->>'ledgerReference'),'') is null or length(ref->>'ledgerReference')>500
     or nullif(trim(ref->>'runId'),'') is null or nullif(trim(ref->>'authorizationId'),'') is null
     or coalesce(ref->>'configurationHash','') !~ '^[a-f0-9]{64}$' or coalesce(ref->>'wholeRowSha256','') !~ '^[a-f0-9]{64}$'
     or ref->'maximumProviderExposureMicrodollars' is distinct from 'null'::jsonb or ref->>'providerCostState' is distinct from 'unconfirmed' then
     raise exception 'External evaluation expense must remain explicitly unknown'; end if;
 end loop;
 if (select count(distinct value->>'runId') from jsonb_array_elements(new.retained_evaluation_liabilities))<>5 then
   raise exception 'Five distinct external evaluation liabilities required'; end if;
 if new.enabled and new.activated_at is null then new.activated_at:=clock_timestamp(); end if;
 return new;
end $$;
create trigger workspace_ai_staging_managed_policy_guard before insert or update or delete on public.workspace_ai_staging_managed_policies
 for each row execute function public.guard_workspace_ai_staging_managed_policy();
revoke all on function public.guard_workspace_ai_staging_managed_policy() from public,anon,authenticated,service_role;

-- Snapshot readiness is not dispatch authority. Admission/claim call it again
-- while holding the existing global policy lock and this exact policy row lock.
create function public.workspace_ai_staging_managed_status_locked(p_org_id uuid,p_actor_id uuid,p_policy_id uuid,p_environment text,p_provider_project_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare policy public.workspace_ai_staging_managed_policies; used integer; active integer; observed numeric;
 reason text;
begin
 select * into policy from public.workspace_ai_staging_managed_policies where id=p_policy_id;
 if not found then reason:='staging_disabled';
 elsif policy.org_id<>p_org_id or not coalesce(p_actor_id=any(policy.actor_ids),false) or p_environment is distinct from 'staging'
   or policy.provider_project_id is distinct from p_provider_project_id then reason:='staging_not_authorized';
 elsif not policy.enabled then reason:='staging_disabled';
 elsif policy.approval_reference is null or policy.allowance_microdollars is null or not policy.unknown_expense_accepted
   or not policy.potential_concurrent_expense_accepted then reason:='staging_allowance_unapproved';
 elsif policy.starts_at is null or clock_timestamp()<policy.starts_at or clock_timestamp()>=policy.expires_at then reason:='staging_expired'; end if;
 if reason is not null then return jsonb_build_object('state','denied','policyId',p_policy_id,'reason',reason,'dispatch',false); end if;
 -- Count durable run identities, not mutable counters or a fresh policy ID.
 -- Reserving consumes a nonrefundable slot; duplicate/failed transport does not
 -- authorize another run. A later explicit policy cannot erase the last 24h.
 select count(*) filter(where created_at>clock_timestamp()-interval '24 hours'),count(*) filter(where settled_at is null and status in ('reserved','running','reconciling')),
   coalesce(sum(coalesce((usage->'managed'->'accounting'->>'observedHighWaterMicrodollars')::numeric,0)) filter(where created_at>clock_timestamp()-interval '24 hours'),0)
 into used,active,observed from public.workspace_ai_runs
 where org_id=p_org_id and target->>'runtime'='managed_chat' and usage->'managed'->'accounting'->'staging'->>'environment'='staging'
;
 if used>=20 then reason:='staging_quota_exhausted';
 elsif active>=1 then reason:='staging_capacity_busy';
 elsif observed>=policy.allowance_microdollars then reason:='staging_allowance_observed_exhausted'; end if;
 if reason is not null then return jsonb_build_object('state','denied','policyId',p_policy_id,'reason',reason,'dispatch',false); end if;
 return jsonb_build_object('state','ready','binding',jsonb_build_object('policyId',p_policy_id,'environment','staging','providerProjectId',p_provider_project_id),
   'expiresAt',policy.expires_at,'allowanceMicrodollars',policy.allowance_microdollars,'submissionsUsed',used,'remainingSubmissions',20-used,
   'activeNewTurns',active,'memberMaxCredits',0,'maximumProviderExposureMicrodollars',null,'providerExpenseState','unknown','dispatch',false);
end $$;
revoke all on function public.workspace_ai_staging_managed_status_locked(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
create function public.read_workspace_ai_staging_managed_policy(p_org_id uuid,p_actor_id uuid,p_policy_id uuid,p_environment text,p_provider_project_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'Staging readiness actor denied' using errcode='42501'; end if;
 perform public.guard_uploaded_document_organization(p_org_id);
 return public.workspace_ai_staging_managed_status_locked(p_org_id,p_actor_id,p_policy_id,p_environment,p_provider_project_id);
end $$;
revoke all on function public.read_workspace_ai_staging_managed_policy(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.read_workspace_ai_staging_managed_policy(uuid,uuid,uuid,text,text) to service_role;

-- A narrowly marked production staging run holds UNKNOWN provider exposure and
-- zero member authorization. Existing strict/evaluation constraints stay intact.
do $$ declare definition text; begin
 select pg_get_constraintdef(oid) into definition from pg_constraint where conrelid='public.workspace_ai_runs'::regclass
 and conname='workspace_ai_runs_max_provider_microdollars_check';
 if definition is null then raise exception 'Missing provider exposure constraint'; end if;
 alter table public.workspace_ai_runs drop constraint workspace_ai_runs_max_provider_microdollars_check;
 execute 'alter table public.workspace_ai_runs add constraint workspace_ai_runs_max_provider_microdollars_check check ((task=''plan'' and target->>''runtime''=''managed_chat'' and coalesce((usage->''managed''->''accounting'') ? ''staging'',false) and max_provider_microdollars is null) or ('||substring(definition from 7)||'))';
 select pg_get_constraintdef(oid) into definition from pg_constraint where conrelid='public.workspace_ai_runs'::regclass and conname='workspace_ai_runs_max_credits_check';
 if definition is null then raise exception 'Missing member authorization constraint'; end if;
 alter table public.workspace_ai_runs drop constraint workspace_ai_runs_max_credits_check;
 execute 'alter table public.workspace_ai_runs add constraint workspace_ai_runs_max_credits_check check ((task=''plan'' and target->>''runtime''=''managed_chat'' and coalesce((usage->''managed''->''accounting'') ? ''staging'',false) and max_credits=0) or ('||substring(definition from 7)||'))';
end $$;
alter table public.workspace_ai_runs add constraint workspace_ai_runs_internal_staging_check check (
 not (coalesce((usage->'managed'->'accounting') ? 'staging',false)) or (task='plan' and target->>'runtime'='managed_chat' and max_provider_microdollars is null and max_credits=0
 and charged_credits is not distinct from case when settled_at is null then null else 0 end
 and provider_cost_state='unconfirmed' and usage->'managed'->'accounting'->'staging'->>'environment'='staging'
 and usage->'managed'->'accounting'->'staging'->>'policyId' is not null and usage->'managed'->'accounting'->'staging'->>'providerProjectId' is not null
 and usage->'managed'->'accounting'->'staging'->'unknownExpenseAccepted'='true'::jsonb
 and usage->'managed'->'accounting'->'staging'->'maximumProviderExposureMicrodollars'='null'::jsonb) is true
);
create function public.guard_workspace_ai_staging_managed_run() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if coalesce((old.usage->'managed'->'accounting') ? 'staging',false) then
   if tg_op='DELETE' then raise exception 'Staging admission history cannot be deleted'; end if;
   if new.id is distinct from old.id or new.org_id is distinct from old.org_id or new.actor_id is distinct from old.actor_id
     or new.target is distinct from old.target or new.usage->'managed'->'accounting'->'staging' is distinct from old.usage->'managed'->'accounting'->'staging' or new.request_hash is distinct from old.request_hash or new.tariff is distinct from old.tariff
     or new.created_at is distinct from old.created_at or new.max_provider_microdollars is not null or new.max_credits<>0
     or new.provider_cost_state<>'unconfirmed' or new.provider_microdollars is null or new.provider_microdollars<old.provider_microdollars
     or (old.settled_at is not null and new.settled_at is distinct from old.settled_at) then
     raise exception 'Staging liability requires separate accounting disposition'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger workspace_ai_staging_managed_run_guard before update or delete on public.workspace_ai_runs
 for each row execute function public.guard_workspace_ai_staging_managed_run();
revoke all on function public.guard_workspace_ai_staging_managed_run() from public,anon,authenticated,service_role;

-- Preserve the existing entrypoint OID used by P01's wrapper. Copy the
-- verified strict definition unchanged, then replace only the private router.
do $$ declare definition text; needle text; begin
 if (select md5(prosrc) from pg_proc where oid='public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)'::regprocedure) is distinct from '92687876a3af1614c224b9a8014ef668' then raise exception 'Strict admit helper drift'; end if;
 definition:=pg_get_functiondef('public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)'::regprocedure);
 needle:='CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_admit_locked(';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Unexpected strict helper signature'; end if;
 execute replace(definition,needle,'CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_admit_strict_locked(');
end $$;
create or replace function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stage jsonb; policy public.workspace_ai_staging_managed_policies; existing public.workspace_ai_runs; readiness jsonb; target jsonb;
begin
 if not p_payload ? 'staging' then return public.workspace_ai_managed_chat_admit_strict_locked(p_id,p_org_id,p_actor_id,p_payload); end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'Staging admission actor denied' using errcode='42501'; end if;
 stage:=p_payload->'staging';
 if jsonb_typeof(stage) is distinct from 'object' or stage-array['policyId','environment','providerProjectId']<>'{}'::jsonb
   or p_payload->'generationEnabled' is distinct from 'true'::jsonb or p_payload->'memberBillingEnabled' is distinct from 'false'::jsonb
   or p_payload->'maximumProviderExposureMicrodollars' is distinct from 'null'::jsonb or p_payload->'boundEvidence' is distinct from 'null'::jsonb
   or p_payload->'maxCredits' is distinct from '0'::jsonb or p_payload->'tariff'->>'model' is distinct from 'gpt-6.1-sol' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized'); end if;
 -- Existing wrapper already holds policy -> root -> parent locks. Serialize
 -- across organizations/projects as ordinary admission does, then policy row.
 perform 1 from public.ai_credit_policy where id for update;
 select * into policy from public.workspace_ai_staging_managed_policies where id=(stage->>'policyId')::uuid for update;
 select * into existing from public.workspace_ai_runs where id=p_id for update;
 if found then
   if existing.org_id<>p_org_id or existing.actor_id<>p_actor_id or existing.request_hash is distinct from p_payload->>'inputHash'
     or existing.usage->'managed'->'accounting'->'staging'->>'policyId' is distinct from stage->>'policyId'
     or existing.usage->'managed'->'accounting'->'staging'->>'providerProjectId' is distinct from stage->>'providerProjectId'
     or existing.usage->'managed'->'accounting'->'staging'->>'environment' is distinct from stage->>'environment'
     or existing.target is distinct from p_payload->'target' or existing.tariff is distinct from p_payload->'tariff' then raise exception 'Staging reservation identity conflict'; end if;
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);
 end if;
 readiness:=public.workspace_ai_staging_managed_status_locked(p_org_id,p_actor_id,(stage->>'policyId')::uuid,stage->>'environment',stage->>'providerProjectId');
 if readiness->>'state'<>'ready' then return jsonb_build_object('state','denied','runId',p_id,'reason',readiness->>'reason'); end if;
 if p_payload->'target'->>'runtime' is distinct from 'managed_chat' then raise exception 'Staging target invalid'; end if;
 target:=p_payload->'target';
 stage:=stage||jsonb_build_object('unknownExpenseAccepted',true,'maximumProviderExposureMicrodollars',null);
 -- Empty FK wallet metadata only. No enabling, balance, lots, payment or grants.
 insert into public.ai_credit_wallets(org_id,enabled) values(p_org_id,false) on conflict(org_id) do nothing;
 insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,status,provider_cost_state,provider_microdollars,usage)
 values(p_id,p_org_id,p_actor_id,p_payload->>'inputHash','plan',target,p_payload->>'prompt',p_payload->'tariff',0,null,'reserved','unconfirmed',0,
 jsonb_build_object('managed',jsonb_build_object('dispatch','{}'::jsonb,'accounting',jsonb_build_object('memberBilling','disabled',
   'estimatedMicrodollars',null,'observedHighWaterMicrodollars',0,'providerCostState','unconfirmed','staging',stage))));
 return jsonb_build_object('state','reserved','runId',p_id,'created',true,'dispatch',false);
end $$;
revoke all on function public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb),public.workspace_ai_managed_chat_admit_strict_locked(uuid,uuid,uuid,jsonb)
 from public,anon,authenticated,service_role;

-- Preserve the existing entrypoint OID used by P01's wrapper. Copy the
-- verified strict definition unchanged, then replace only the private router.
do $$ declare definition text; needle text; begin
 if (select md5(prosrc) from pg_proc where oid='public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb)'::regprocedure) is distinct from 'c0d14672bac36d2e66ac7fc00ee3c7af' then raise exception 'Strict claim helper drift'; end if;
 definition:=pg_get_functiondef('public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb)'::regprocedure);
 needle:='CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_claim_locked(';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Unexpected strict helper signature'; end if;
 execute replace(definition,needle,'CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_claim_strict_locked(');
end $$;
create or replace function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; policy public.workspace_ai_staging_managed_policies; managed jsonb; claims jsonb; reason text; kind text; active integer; observed numeric;
begin
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if run.id is null or not (coalesce((run.usage->'managed'->'accounting') ? 'staging',false)) then return public.workspace_ai_managed_chat_claim_strict_locked(p_id,p_org_id,p_actor_id,p_payload); end if;
 -- Stop authority and durable terminal-stop behavior are exactly the existing
 -- production helper. Expiry/quota/kill switches never revoke owned stop.
 if p_payload->>'kind'='cancel' then
   if not (run.usage->'managed'->'dispatch' ? 'input') and run.settled_at is null then
     if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
       or run.org_id<>p_org_id or run.actor_id<>p_actor_id then raise exception 'Staging stop actor denied' using errcode='42501'; end if;
     update public.workspace_ai_runs set status='canceled',cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()),
       charged_credits=0,settled_at=clock_timestamp(),usage=jsonb_set(usage,'{managed,accounting,memberBilling}','"zero"') where id=p_id;
     return jsonb_build_object('state','unbound','runId',p_id,'dispatch',false);
   end if;
   return public.workspace_ai_managed_chat_claim_strict_locked(p_id,p_org_id,p_actor_id,p_payload);
 end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or run.org_id<>p_org_id or run.actor_id<>p_actor_id or not public.can_use_workspace_ai(p_org_id,p_actor_id) then
   raise exception 'Staging claim actor denied' using errcode='42501'; end if;
 perform 1 from public.ai_credit_policy where id for update;
 select * into policy from public.workspace_ai_staging_managed_policies where id=(run.usage->'managed'->'accounting'->'staging'->>'policyId')::uuid for update;
 managed:=run.usage->'managed'; claims:=coalesce(managed->'dispatch','{}'::jsonb); kind:=p_payload->>'kind';
 if kind is null or kind not in ('start','continue') or p_payload->>'inputHash' is distinct from run.request_hash
   or (kind='start' and p_payload->>'providerSessionId' is not null)
   or (kind='continue' and (p_payload->>'providerSessionId' is null or run.provider_response_id is distinct from p_payload->>'providerSessionId')) then
   raise exception 'Staging claim identity conflict'; end if;
 if claims ? 'input' then
   if claims->'input'->>'kind' is distinct from kind then raise exception 'Staging claim replay conflict'; end if;
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false); end if;
 if policy.id is null or not policy.enabled or policy.org_id<>p_org_id or not coalesce(p_actor_id=any(policy.actor_ids),false)
   or policy.environment is distinct from run.usage->'managed'->'accounting'->'staging'->>'environment'
   or policy.provider_project_id is distinct from run.usage->'managed'->'accounting'->'staging'->>'providerProjectId'
   or clock_timestamp()<policy.starts_at or clock_timestamp()>=policy.expires_at or run.status<>'reserved' or run.cancel_requested_at is not null then
   return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed'); end if;
 select count(*) into active from public.workspace_ai_runs r where r.id<>p_id and r.org_id=p_org_id and r.usage->'managed'->'accounting'->'staging'->>'environment'='staging'
   and r.settled_at is null and r.status in ('reserved','running','reconciling');
 select coalesce(sum(coalesce((usage->'managed'->'accounting'->>'observedHighWaterMicrodollars')::numeric,0)),0) into observed
 from public.workspace_ai_runs where org_id=p_org_id and usage->'managed'->'accounting'->'staging'->>'environment'='staging'
 and created_at>clock_timestamp()-interval '24 hours';
 if active>=1 or observed>=policy.allowance_microdollars then return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed'); end if;
 claims:=claims||jsonb_build_object('input',jsonb_build_object('kind',kind,'inputHash',run.request_hash,'claimedAt',clock_timestamp()));
 update public.workspace_ai_runs set status='running',usage=usage||jsonb_build_object('managed',managed||jsonb_build_object('dispatch',claims)) where id=p_id;
 return jsonb_build_object('state','claimed','runId',p_id,'dispatch',true);
end $$;
revoke all on function public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb),public.workspace_ai_managed_chat_claim_strict_locked(uuid,uuid,uuid,jsonb)
 from public,anon,authenticated,service_role;
commit;
