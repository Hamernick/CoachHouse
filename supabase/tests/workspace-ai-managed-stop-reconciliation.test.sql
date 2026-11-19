-- Existing owned minimal fixture with the exact five live run guards and the
-- qualification guard. Synthetic SDK observations only; everything rolls back.
begin;
set local timezone='UTC';
do $$begin
 if current_database()<>'workspace_sharing_fixture_m1b_staging_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-staging-20261115' then
   raise exception 'Wrong managed Stop fixture';end if;end $$;
create temporary table stop_assertions(label text);
create temporary table stop_state(key text primary key,value jsonb);
create temporary table stop_prior_budget as select to_jsonb(b) value from staging_ai_qualification.budget b;
grant all on stop_assertions,stop_state to service_role;
create function pg_temp.stop_check(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Managed Stop assertion: %',label;end if;
 insert into stop_assertions values(label);end $$;
create function pg_temp.stop_payload(id uuid) returns jsonb language sql as $$
 select jsonb_build_object('conversationId',id,'parentRunId',null,'turn',1,'draftRevision',0,'configurationHash',repeat('c',64),
 'inputHash',encode(sha256(convert_to(id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Synthetic Stop fixture','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId','f7000000-0000-4000-8000-000000000001','environment','staging','providerProjectId','proj_stop_fixture'),
 'tariff','{"version":"managed-plain-chat-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb) $$;
create function pg_temp.stop_call(action text,id uuid,payload jsonb default '{}'::jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.stop_read(id uuid) returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_stop('read',id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','{}') $$;
create function pg_temp.stop_observation(id uuid,usage jsonb default '{"inputTokens":100,"cachedInputTokens":0,"outputTokens":0}') returns jsonb language sql as $$
 select jsonb_build_object('providerProjectId','proj_stop_fixture','providerSessionId','stop-session-'||id,
 'rootTurnId','stop-root-'||id,'providerStatus','completed','providerRequestId','req_stop_fixture',
 'observedAt',clock_timestamp(),'providerCompletedAt',floor(extract(epoch from clock_timestamp())),'usage',usage) $$;
create function pg_temp.stop_finish(id uuid,proof jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_stop('finalize',id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',proof) $$;
create function pg_temp.stop_reject(id uuid,proof jsonb,label text,code text default '42501') returns void language plpgsql as $$begin
 begin perform pg_temp.stop_finish(id,proof);raise exception 'Stop accepted invalid proof' using errcode='XX000';
 exception when others then if sqlstate<>code then raise;end if;end;
 perform pg_temp.stop_check(true,label);end $$;
create function pg_temp.stop_start(id uuid) returns void language plpgsql as $$begin
 perform pg_temp.stop_check(pg_temp.stop_call('reserve',id,pg_temp.stop_payload(id))->>'state'='reserved','synthetic run reserved under actual service role');
 perform pg_temp.stop_check(pg_temp.stop_call('claim',id,pg_temp.stop_payload(id)||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','synthetic input claimed');
 perform pg_temp.stop_call('bind',id,pg_temp.stop_payload(id)||jsonb_build_object('providerSessionId','stop-session-'||id,'rootTurnId','stop-root-'||id,'providerRequestId','req_stop_fixture','transport','accepted'));
end $$;
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'f7000000-0000-4000-8000-000000000001',true,'00000000-0000-0000-0000-000000000001',
 array['00000000-0000-0000-0000-000000000002']::uuid[],'proj_stop_fixture','synthetic-stop-only',5000000,true,true,
 statement_timestamp()-interval '1 minute',statement_timestamp()+interval '23 hours 59 minutes',
 (select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-stop/'||n,'runId',('f7900000-0000-4000-8000-'||lpad(n::text,12,'0')),
 'authorizationId','synthetic-'||n,'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),
 'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5) n);
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.stop_check(current_user='service_role' and not(select rolsuper from pg_roles where rolname=current_user) and auth.uid() is null,'actual nonsuper service/no UID');
select pg_temp.stop_check(not has_function_privilege('authenticated','public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb)','execute')
 and not has_function_privilege('anon','public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb)','execute'),'browser roles cannot access private provider bindings');
select pg_temp.stop_start('f7100000-0000-4000-8000-000000000001');
select pg_temp.stop_check(not public.save_chatkit_interrupted_reply('f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,'partial reply'),'disconnect alone does not save a stopped reply');
select pg_temp.stop_check(pg_temp.stop_read('f7100000-0000-4000-8000-000000000001')->>'state'='not_requested','active work without Stop never requests metadata recovery');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001'),'terminal metadata cannot cancel work without Stop intent');
select pg_temp.stop_check(pg_temp.stop_call('cancel','f7100000-0000-4000-8000-000000000001',jsonb_build_object('operationId',gen_random_uuid()))->>'state'='claimed','explicit Stop owns one cancel claim');
select pg_temp.stop_check(pg_temp.stop_call('cancel','f7100000-0000-4000-8000-000000000001',jsonb_build_object('operationId',gen_random_uuid()))->>'state'='existing','repeat Stop cannot claim another provider cancellation');
select pg_temp.stop_check(pg_temp.stop_read('f7100000-0000-4000-8000-000000000001')->>'state'='pending'
 and pg_temp.stop_read('f7100000-0000-4000-8000-000000000001')->>'providerProjectId'='proj_stop_fixture','owned pending Stop returns only persisted provider scope');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001')||'{"providerStatus":"in_progress"}','nonterminal root cannot release active work');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001')||'{"providerProjectId":"proj_other"}','wrong provider project denied');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001')||'{"providerSessionId":"another-session"}','wrong provider session denied');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001')||'{"rootTurnId":"another-root"}','wrong provider root denied');
select pg_temp.stop_reject('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001')||'{"usage":{"inputTokens":1,"cachedInputTokens":2,"outputTokens":0}}','invalid cached usage denied','22023');
select pg_temp.stop_check(not exists(select 1 from public.workspace_ai_result_receipts),'invalid evidence never creates terminal receipt');
-- Synthetic prior observation: cache counts may later be revised DOWN. Owner
-- fixture setup is separate from the actual service-role finalization proof.
reset role;
update public.workspace_ai_runs set provider_microdollars=10,usage=jsonb_set(usage,'{managed,accounting}',
 (usage#>'{managed,accounting}')||'{"usage":{"inputTokens":100,"cachedInputTokens":100,"outputTokens":0},"observationSequence":1,"observedHighWaterMicrodollars":10,"estimatedMicrodollars":10}')
 where id='f7100000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.stop_check(pg_temp.stop_finish('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001'))->>'status'='canceled','provider completed is retained separately from application canceled');
select pg_temp.stop_check(public.save_chatkit_interrupted_reply('f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,'partial reply'),'save authorized interrupted reply');
select pg_temp.stop_check(public.save_chatkit_interrupted_reply('f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,'partial reply'),'same Stop receipt is idempotent');
select pg_temp.stop_check(not public.save_chatkit_interrupted_reply('f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,'changed reply'),'different receipt cannot overwrite partial');
select pg_temp.stop_check((select chatkit_interrupted_reply='partial reply' and status='canceled' and proposal is null from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000001'),'recover partial without changing settlement');
select pg_temp.stop_check(public.read_workspace_ai_run('f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')->>'chatkit_interrupted_reply'='partial reply','fresh authorized read returns saved partial');
select pg_temp.stop_check(not has_function_privilege('authenticated','public.save_chatkit_interrupted_reply(uuid,uuid,uuid,text,text)','execute'),'browser cannot author assistant text');
select pg_temp.stop_check((select status='canceled' and settled_at is not null and charged_credits=0 and proposal is null
 and provider_cost_state='unconfirmed' and max_provider_microdollars is null and provider_microdollars=200
 and usage#>>'{managed,accounting,observationSequence}'='2' and usage#>>'{managed,accounting,usage,cachedInputTokens}'='0'
 and usage#>>'{managed,stopReconciliation,providerStatus}'='completed' and usage#>>'{managed,stopReconciliation,applicationOutcome}'='canceled'
 from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000001'),'raw revised cache snapshot prices 200 not blended 10; HWM and unknown liability preserved');
select pg_temp.stop_check((select result->>'status'='canceled' and result->'replyKind'='null'::jsonb and result->'replySha256'='null'::jsonb
 from public.workspace_ai_result_receipts where run_id='f7100000-0000-4000-8000-000000000001'),'cancellation terminal receipt publishes no answer');
insert into stop_state select 'first',usage#>'{managed,stopReconciliation}' from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000001';
select pg_temp.stop_check(pg_temp.stop_read('f7100000-0000-4000-8000-000000000001')->>'state'='settled','settled read exposes no provider binding or GET opportunity');
select pg_temp.stop_check(pg_temp.stop_finish('f7100000-0000-4000-8000-000000000001',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000001'))->>'state'='settled','lost finalization response is idempotent');
select pg_temp.stop_check((select usage#>'{managed,stopReconciliation}'=(select value from stop_state where key='first')
 and usage#>>'{managed,accounting,observationSequence}'='2' from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000001'),'repeat finalization never rewrites evidence or consumes another observation');
select pg_temp.stop_start('f7100000-0000-4000-8000-000000000003');
select pg_temp.stop_call('cancel','f7100000-0000-4000-8000-000000000003',jsonb_build_object('operationId',gen_random_uuid()));
reset role;
update public.workspace_ai_runs set provider_microdollars=200,usage=jsonb_set(usage,'{managed,accounting}',
 (usage#>'{managed,accounting}')||'{"observationSequence":4,"observedHighWaterMicrodollars":200,"estimatedMicrodollars":200}')
 where id='f7100000-0000-4000-8000-000000000003';
set local role service_role;
select pg_temp.stop_check(pg_temp.stop_finish('f7100000-0000-4000-8000-000000000003',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000003','null')||'{"providerStatus":"failed"}')->>'state'='settled','failed provider root also honors application Stop without output');
select pg_temp.stop_check((select usage#>'{managed,accounting,usage}'='null'::jsonb
 and usage#>'{managed,stopReconciliation,usage}'='null'::jsonb
 and usage#>>'{managed,accounting,observationSequence}'='5' and provider_microdollars=200
 and usage#>>'{managed,accounting,observedHighWaterMicrodollars}'='200'
 and usage#>'{managed,accounting,estimatedMicrodollars}'='null'::jsonb
 from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000003'),'missing whole-root usage stays NULL and cannot reduce prior observed expense');
select pg_temp.stop_start('f7100000-0000-4000-8000-000000000002');
select pg_temp.stop_call('cancel','f7100000-0000-4000-8000-000000000002',jsonb_build_object('operationId',gen_random_uuid()));
reset role;
-- Source access and generation/policy readiness may disappear AFTER owned Stop.
insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
 values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),statement_timestamp(),statement_timestamp()+interval '720 hours');
set local role service_role;
do $$begin begin
 perform public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 'f7000000-0000-4000-8000-000000000001','staging','proj_stop_fixture');
 raise exception 'Closing organization retained content readiness' using errcode='XX000';
 exception when insufficient_privilege then if sqlerrm<>'Organization unavailable' then raise;end if;end;
 perform pg_temp.stop_check(true,'actual closing state blocks ordinary content readiness');end $$;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
update public.workspace_ai_staging_managed_policies set enabled=false where id='f7000000-0000-4000-8000-000000000001';
update public.ai_credit_policy set enabled=false;
set local role service_role;
select pg_temp.stop_check(not public.can_use_workspace_ai('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002'),'fixture actor actually lost ordinary AI access');
select pg_temp.stop_check(pg_temp.stop_read('f7100000-0000-4000-8000-000000000002')->>'state'='pending','owned Stop metadata remains after source access and policy loss');
select pg_temp.stop_check(pg_temp.stop_finish('f7100000-0000-4000-8000-000000000002',pg_temp.stop_observation('f7100000-0000-4000-8000-000000000002','{"inputTokens":100,"cachedInputTokens":null,"outputTokens":0}')||'{"providerStatus":"cancelled"}')->>'state'='settled','owned Stop finalizes after revocation without active deployment profile');
select pg_temp.stop_check((select usage#>'{managed,accounting,usage,cachedInputTokens}'='null'::jsonb
 and usage#>'{managed,stopReconciliation,usage,cachedInputTokens}'='null'::jsonb
 and usage#>'{managed,accounting,estimatedMicrodollars}'='null'::jsonb and provider_cost_state='unconfirmed'
 from public.workspace_ai_runs where id='f7100000-0000-4000-8000-000000000002'),'missing cached usage stays NULL, never invented zero or session aggregate');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000003"}';
do $$begin begin
 perform public.manage_workspace_ai_managed_stop('read','f7100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','{}');
 raise exception 'Other actor saw private Stop binding';exception when insufficient_privilege then null;end;end $$;
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
select pg_temp.stop_check(not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations),'no member charge or reservation introduced');
select pg_temp.stop_check((select count(*)=3 and bool_and(charged_credits=0 and settled_at is not null and max_provider_microdollars is null and provider_cost_state='unconfirmed') from public.workspace_ai_runs),'all canceled runs retain nonrefundable durable slots and unknown expense');
reset role;
do $$begin begin
 update public.workspace_ai_runs set usage=usage#-'{managed,stopReconciliation}' where id='f7100000-0000-4000-8000-000000000001';
 raise exception 'Provider fact erased';exception when insufficient_privilege then null;end;end $$;
select pg_temp.stop_check((select jsonb_agg(to_jsonb(b)) from staging_ai_qualification.budget b)=(select jsonb_agg(value) from stop_prior_budget),'legacy qualification allowance unchanged');
select pg_temp.stop_check((select md5(prosrc)='6f8aadf160cd63f7216f2c6e1e9ac2aa' from pg_proc where oid='public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure),'conversation body and frozen 160200 prerequisite unchanged');
select count(*) as managed_stop_assertions_passed from stop_assertions;
rollback;
