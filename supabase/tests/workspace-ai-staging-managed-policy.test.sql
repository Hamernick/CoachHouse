-- P01 is sole writer in the EXISTING combined fixture. All staging policy and
-- run fixtures roll back; preserve prior financial history and hosted state.
begin;
set local timezone='UTC';
do $$ begin
 if not coalesce(((current_database()='workspace_sharing_fixture_m1b_chat_20261115' and current_setting('coach_house.fixture',true)='m1b-chat-20261115')
   or (current_database()='workspace_sharing_fixture_m1b_staging_20261115' and current_setting('coach_house.fixture',true)='m1b-staging-20261115')),false) then
   raise exception 'Wrong combined staging policy fixture'; end if;
end $$;
create temporary table stage_prior_runs as select id,to_jsonb(r) value from public.workspace_ai_runs r;
create temporary table stage_prior_wallets as select org_id,to_jsonb(w) value from public.ai_credit_wallets w;
create temporary table stage_prior_policy as select to_jsonb(p) value from public.ai_credit_policy p;
create temporary table stage_assertions(label text);
grant all on stage_assertions to service_role;
create function pg_temp.stage_check(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Staging policy assertion: %',label; end if; insert into stage_assertions values(label); end $$;
create function pg_temp.stage_read(policy_id uuid default 'fc000000-0000-4000-8000-000000000001',project_id text default 'proj_stage_fixture') returns jsonb language sql as $$
 select public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',policy_id,'staging',project_id) $$;
create function pg_temp.stage_payload(run_id uuid,policy_id uuid default 'fc000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select jsonb_build_object('conversationId',run_id,'parentRunId',null,'turn',1,'draftRevision',0,'configurationHash',repeat('c',64),
 'inputHash',encode(sha256(convert_to(run_id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Internal staging question','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',policy_id,'environment','staging','providerProjectId','proj_stage_fixture'),
 'tariff',jsonb_build_object('version','fixture','model','gpt-6.1-sol','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)) $$;
create function pg_temp.stage_call(action text,run_id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,run_id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_disabled','missing policy is OFF');
reset role;
insert into public.workspace_ai_staging_managed_policies(id,org_id,actor_ids,provider_project_id,retained_evaluation_liabilities)
 values('fc000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001',array['00000000-0000-0000-0000-000000000002']::uuid[],
 'proj_stage_fixture',(select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-external-evaluation/'||n,'runId',('fd000000-0000-4000-8000-'||lpad(n::text,12,'0')),
 'authorizationId','external-fixture-'||n,'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),
 'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5) n));
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_disabled','draft policy cannot authorize work');
select pg_temp.stage_check(not has_table_privilege('service_role','public.workspace_ai_staging_managed_policies','update'),'service clients cannot arm policy');
reset role;
savepoint draft_policy;
do $$ begin begin update public.workspace_ai_staging_managed_policies set enabled=true; raise exception 'Unapproved staging activation accepted';
 exception when check_violation then null; end; end $$;
rollback to draft_policy;
-- Synthetic local authority only. No user/provider approval is inferred here.
update public.workspace_ai_staging_managed_policies set enabled=true,approval_reference='synthetic-native-proof-only',allowance_microdollars=1000000,
 unknown_expense_accepted=true,potential_concurrent_expense_accepted=true,starts_at=clock_timestamp()-interval '1 minute',expires_at=clock_timestamp()+interval '23 hours';
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
 select 'fc000000-0000-4000-8000-000000000003',true,org_id,actor_ids,provider_project_id,'expired-native-fixture',allowance_microdollars,true,true,
 clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',retained_evaluation_liabilities from public.workspace_ai_staging_managed_policies
 where id='fc000000-0000-4000-8000-000000000001';
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
 select 'fc000000-0000-4000-8000-000000000004',true,org_id,array['00000000-0000-0000-0000-000000000001']::uuid[],provider_project_id,
 'other-actor-native-fixture',allowance_microdollars,true,true,starts_at,expires_at,retained_evaluation_liabilities from public.workspace_ai_staging_managed_policies
 where id='fc000000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read('fc000000-0000-4000-8000-000000000003')->>'reason'='staging_expired','expired policy cannot admit work');
select pg_temp.stage_check(pg_temp.stage_read('fc000000-0000-4000-8000-000000000004')->>'reason'='staging_not_authorized','eligible organization member outside policy actor allowlist denied');
reset role;
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read()->>'state'='ready' and (pg_temp.stage_read()->>'remainingSubmissions')::integer=20,'approved native fixture starts with twenty slots');
select pg_temp.stage_check(pg_temp.stage_read('fc000000-0000-4000-8000-000000000001','proj_other')->>'reason'='staging_not_authorized','wrong credential project denied');
select pg_temp.stage_check(public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 'fc000000-0000-4000-8000-000000000001','production','proj_stage_fixture')->>'reason'='staging_not_authorized','production environment cannot use internal staging');
select pg_temp.stage_check(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001'))->>'state'='reserved','one unknown-expense zero-member turn reserved');
select pg_temp.stage_check(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001'))->>'state'='existing','duplicate reserve never consumes another slot');
select pg_temp.stage_check(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000002',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002'))->>'reason'='staging_capacity_busy','one new concurrent application turn');
select pg_temp.stage_check(pg_temp.stage_call('claim','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','sole atomic staging claim');
select pg_temp.stage_check(pg_temp.stage_call('claim','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||'{"kind":"start","providerSessionId":null}')->>'state'='existing','lost claim cannot redispatch');
-- Called inside the staging fixture immediately after the original start claim.
savepoint rejected_create;
create function pg_temp.reject_schema(id uuid, request_id text default 'req_invalid_schema') returns jsonb language sql as $$
  select pg_temp.stage_call('bind',id,pg_temp.stage_payload(id)||jsonb_build_object('transport','unknown','providerSessionId',null,
    'rootTurnId',null,'providerRequestId',request_id,'createRejection',jsonb_build_object('code','invalid_json_schema','httpStatus',400,'providerProjectId','proj_stage_fixture')))
$$;
savepoint accepted_before_reject;
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
  '{"transport":"accepted","providerSessionId":"sess_started","rootTurnId":null,"providerRequestId":"req_accepted"}');
do $$ begin
  perform pg_temp.reject_schema('fc100000-0000-4000-8000-000000000001');
  raise exception 'Accepted create was reclassified';
exception when invalid_parameter_value then null;
end $$;
rollback to accepted_before_reject;
do $$ begin
  perform pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
    '{"transport":"unknown","providerSessionId":null,"rootTurnId":null,"providerRequestId":"req_wrong","createRejection":{"code":"invalid_json_schema","httpStatus":500,"providerProjectId":"proj_stage_fixture","message":"body text"}}');
  raise exception 'Ambiguous or free-form error accepted';
exception when invalid_parameter_value then null;
end $$;
select pg_temp.stage_check(pg_temp.reject_schema('fc100000-0000-4000-8000-000000000001')->'createRejected'='true','explicit rejected create');
select pg_temp.stage_check(pg_temp.reject_schema('fc100000-0000-4000-8000-000000000001')->'createRejected'='true','exact replay');
do $$ begin
  perform pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
    '{"transport":"accepted","providerSessionId":"sess_conflict","rootTurnId":"turn_conflict","providerRequestId":"req_other"}');
  raise exception 'Late session overwrote terminal create rejection';
exception when invalid_parameter_value then null;
end $$;
reset role;
select pg_temp.stage_check((select status='failed' and charged_credits=0 and settled_at is not null and provider_response_id is null
  and provider_microdollars=0 and provider_cost_state='unconfirmed' and usage#>>'{managed,binding,rootTurnId}' is null
  and usage#>>'{managed,binding,receipts,input,createRejection,code}'='invalid_json_schema'
  from public.workspace_ai_runs where id='fc100000-0000-4000-8000-000000000001'),'no fabricated provider identifiers, cost or usage');
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000002',
  pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002'))->>'state'='reserved','fresh normal chat admission');
select pg_temp.stage_call('claim','fc100000-0000-4000-8000-000000000002',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002')||'{"kind":"start","providerSessionId":null}');
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000002',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002')||
  '{"transport":"unknown","providerSessionId":null,"rootTurnId":null,"providerRequestId":"req_old"}');
do $$ begin
  perform pg_temp.reject_schema('fc100000-0000-4000-8000-000000000002','req_old');
  raise exception 'Historical unknown was reclassified';
exception when invalid_parameter_value then null;
end $$;
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_capacity_busy','uncertain old run still occupies capacity');
rollback to rejected_create;
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||'{"providerSessionId":"stage-session","rootTurnId":"stage-root","providerRequestId":"req_stage","transport":"accepted"}');
select pg_temp.stage_call('result','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
 '{"outcome":"succeeded","replyKind":"clarify","replyText":"Which goal?","usage":null,"observationSequence":1,"providerSessionId":"stage-session","rootTurnId":"stage-root"}');
select pg_temp.stage_check((pg_temp.stage_read()->>'remainingSubmissions')::integer=19,'terminal turn frees concurrency but never refunds its slot');
reset role;
select pg_temp.stage_check(public.workspace_ai_provider_exposure(null) is null,'unknown staging expense keeps aggregate unknown');
set local role service_role;
savepoint observed_allowance;
select pg_temp.stage_call('usage','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
 '{"usage":{"inputTokens":1000000,"cachedInputTokens":0,"outputTokens":0},"observationSequence":2,"providerSessionId":"stage-session","rootTurnId":"stage-root"}');
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_allowance_observed_exhausted','observed allowance threshold closes admission without claiming a cost guarantee');
rollback to observed_allowance;
reset role;
savepoint policy_kill;
update public.workspace_ai_staging_managed_policies set enabled=false;
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_disabled','independent staging kill gate');
reset role;
do $$ begin begin update public.workspace_ai_staging_managed_policies set enabled=true; raise exception 'Policy renewed';
 exception when raise_exception then if sqlerrm='Policy renewed' then raise; end if; end; end $$;
rollback to policy_kill;
-- Durable slots do not depend on billing, output success, or completed usage.
set local role service_role;
do $$ declare n integer; id uuid; payload jsonb; begin
 for n in 2..20 loop
  id:=('fc100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid; payload:=pg_temp.stage_payload(id);
  perform pg_temp.stage_check(pg_temp.stage_call('reserve',id,payload)->>'state'='reserved','slot '||n);
  -- No dispatch occurred. Owned stop releases application concurrency only.
  perform pg_temp.stage_check(pg_temp.stage_call('cancel',id,jsonb_build_object('operationId',gen_random_uuid()))->>'state'='unbound','unclaimed slot stop '||n);
 end loop; end $$;
select pg_temp.stage_check(pg_temp.stage_read()->>'reason'='staging_quota_exhausted','twentieth durable identity exhausts quota');
select pg_temp.stage_check(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000021',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000021'))->>'reason'='staging_quota_exhausted','twenty-first work denied');
reset role;
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
 select 'fc000000-0000-4000-8000-000000000002',true,org_id,actor_ids,provider_project_id,'second-explicit-native-fixture',allowance_microdollars,
 true,true,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '23 hours',retained_evaluation_liabilities from public.workspace_ai_staging_managed_policies
 where id='fc000000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.stage_check(pg_temp.stage_read('fc000000-0000-4000-8000-000000000002')->>'reason'='staging_quota_exhausted','a later policy cannot reset rolling quota');
reset role;
select pg_temp.stage_check((select count(*)=20 and bool_and(max_credits=0 and charged_credits=0 and max_provider_microdollars is null and provider_cost_state='unconfirmed')
 from public.workspace_ai_runs where coalesce((usage->'managed'->'accounting') ? 'staging',false)),'all staging work retains unknown provider expense and zero member charges');
select pg_temp.stage_check((select count(*)=(select count(*) from stage_prior_runs) and coalesce(bool_and(to_jsonb(r)=p.value),true)
 from public.workspace_ai_runs r join stage_prior_runs p using(id)),'all prior run rows preserved');
select pg_temp.stage_check((select count(*)=(select count(*) from stage_prior_wallets) and coalesce(bool_and(to_jsonb(w)=p.value),true)
 from public.ai_credit_wallets w join stage_prior_wallets p using(org_id)),'existing wallet rows unchanged');
select pg_temp.stage_check((select to_jsonb(p)=(select value from stage_prior_policy) from public.ai_credit_policy p),'ordinary global policy unchanged');
select pg_temp.stage_check(not exists(select 1 from public.ai_credit_entries where run_id::text like 'fc100000%')
 and not exists(select 1 from public.ai_credit_reservations where run_id::text like 'fc100000%'),'no wallet spend or member encumbrance');
select count(*) as staging_policy_assertions_passed from stage_assertions;
rollback;
