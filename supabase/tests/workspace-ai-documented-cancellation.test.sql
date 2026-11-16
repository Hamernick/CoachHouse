-- Synthetic fixture only. No provider calls. Preserve both original ledger rows
-- byte-for-byte; all candidate rows/policy changes roll back in this exact DB.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p09_cancel_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'p09-cancel-20261115' then
   raise exception 'Wrong create diagnostic fixture'; end if;
 if exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.ai_credit_wallets)
   or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
   raise exception 'Diagnostic fixture must begin clean and OFF'; end if;
end $$;
create temporary table qualification_assertions(label text);
grant all on qualification_assertions to service_role;
create function pg_temp.check_qualification(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Diagnostic assertion: %',label; end if;
 insert into qualification_assertions values(label); end $$;
create function pg_temp.qualification_call(action text,payload jsonb default '{}') returns jsonb language sql as $$
 select public.managed_workspace_ai_accounting(action,'da400000-0000-4000-8000-000000000004',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload)
$$;
create function pg_temp.qualification_denied(action text,payload jsonb,expected text) returns void language plpgsql as $$
begin
 begin perform pg_temp.qualification_call(action,payload); raise exception 'Unexpected diagnostic success';
 exception when others then if position(expected in sqlerrm)=0 then raise; end if; end;
 perform pg_temp.check_qualification(true,expected);
end $$;
create temporary table qualification_payload(value jsonb);
insert into qualification_payload values(jsonb_build_object('configurationHash',repeat('a',64),
 'scope',jsonb_build_object('conversationId','fixture-conversation','configurationVersion','fixture-v1','accessRevision','fixture-access'),
 'tariff',jsonb_build_object('model','gpt-6.1-sol','version','synthetic-fixture-v1','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)));
grant select on qualification_payload to service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'not authorized');
reset role;
-- Construct a synthetic unresolved predecessor through the existing ordinary
-- exception path. This is not the real run444 and no request leaves the DB.
-- Runs require a wallet FK. This empty disabled fixture is never funded/enabled.
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',false);
create temporary table wallet_image as select to_jsonb(w) value from public.ai_credit_wallets w;
update public.ai_credit_policy set enabled=true,managed_evaluation_authorization=jsonb_build_object(
 'mode','synthetic_one_test_exception','id','fixture-prior-approval','approvalReference','fixture-only',
 'unknownExpenseAccepted',true,'evaluationId','da100000-0000-4000-8000-000000000001',
 'organizationId','00000000-0000-0000-0000-000000000001','actorId','00000000-0000-0000-0000-000000000002',
 'providerProjectId','proj_fixture','configurationHash',repeat('a',64),'model','gpt-6.1-sol',
 'tariff',(select value->'tariff' from qualification_payload),'scope',(select value->'scope' from qualification_payload),
 'maximumExposureMicrodollars',null,'boundEvidence',null,'sessionSpendThresholdCents',100,
 'deadlineAt',clock_timestamp()+interval '300 seconds','accountQualified',true,'processingQualified',true);
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
select public.managed_workspace_ai_accounting('claim','da100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"prior-start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}');
select public.managed_workspace_ai_accounting('transport','da100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"prior-start","sessionId":null,"requestId":null,"state":"unknown"}');
reset role;
-- Synthetic nonzero high-water/date fixture, before the preservation snapshot.
update public.workspace_ai_runs set created_at=now()-interval '40 days',provider_microdollars=500,
 usage=jsonb_set(usage,'{managed,observedHighWaterMicrodollars}','500') where id='da100000-0000-4000-8000-000000000001';
create temporary table prior_image as select to_jsonb(r) value from public.workspace_ai_runs r where id='da100000-0000-4000-8000-000000000001';
grant select on prior_image to service_role;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'id','fixture-new-approval','approvalReference','fixture-diagnostic-only','evaluationId','da400000-0000-4000-8000-000000000004');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'exposure exhausted');
reset role;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object('diagnostic',jsonb_build_object(
 'purpose','create_only','retainedRunId','da100000-0000-4000-8000-000000000001','retainedAuthorizationId','fixture-prior-approval',
 'retainedConfigurationHash',repeat('a',64),'acceptedConcurrentUnknownExposure',true));

-- Materialize a second synthetic consumed create through the historical profile.
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,
 '{evaluationId}','"da200000-0000-4000-8000-000000000002"');
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
select public.managed_workspace_ai_accounting('claim','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"diagnostic-start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}');
select public.managed_workspace_ai_accounting('transport','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"diagnostic-start","sessionId":null,"requestId":"synthetic-400-request","state":"unknown"}');
reset role;
create temporary table pair_image as select id,to_jsonb(r) value from public.workspace_ai_runs r;
grant select on pair_image to service_role;
update qualification_payload set value=jsonb_set(jsonb_set(value,'{configurationHash}',to_jsonb(repeat('b',64))),
 '{scope,configurationVersion}','"m1a-documented-create-v1"');
update public.ai_credit_policy set managed_evaluation_authorization=(managed_evaluation_authorization-'diagnostic')||jsonb_build_object(
 'mode','synthetic_documented_create_once','id','fixture-documented-approval','approvalReference','fixture-documented-only',
 'evaluationId','da300000-0000-4000-8000-000000000003','configurationHash',repeat('b',64),
 'scope',(select value->'scope' from qualification_payload),'sessionSpendThresholdCents',null,'absentSessionThresholdAccepted',true,
 'retainedPair',jsonb_build_object('original',jsonb_build_object('runId','da100000-0000-4000-8000-000000000001',
 'authorizationId','fixture-prior-approval','configurationHash',repeat('a',64)),
 'diagnostic',jsonb_build_object('runId','da200000-0000-4000-8000-000000000002','authorizationId','fixture-new-approval','configurationHash',repeat('a',64)),
 'acceptedAggregateUnknownExposure',true));

-- Third prior is the historical create-only profile. Its known session/stop do
-- not establish final zero expense and cannot be upgraded to continuation.
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
select public.managed_workspace_ai_accounting('claim','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"documented-start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select public.managed_workspace_ai_accounting('bind','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','{"attemptId":"documented-start","sessionId":"prior-session"}');
select public.managed_workspace_ai_accounting('cancel','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','{"attemptId":"prior-cancel"}');
reset role;
create temporary table triple_image as select id,to_jsonb(r) value from public.workspace_ai_runs r;
grant select on triple_image to service_role;
update qualification_payload set value=jsonb_set(value,'{scope,configurationVersion}','"m1a-documented-qualification-v1"');
update public.ai_credit_policy set managed_evaluation_authorization=(managed_evaluation_authorization-'retainedPair')||jsonb_build_object(
 'mode','synthetic_documented_qualification_once','id','fixture-qualification-approval','approvalReference','fixture-complete-M1a-only',
 'evaluationId','da400000-0000-4000-8000-000000000004','scope',(select value->'scope' from qualification_payload),
 'limits','{"maximumCreates": 1, "maximumUserInputs": 2, "maximumFunctionOutputs": 1, "maximumCancels": 1, "maximumEventStreams": 4, "maximumRootLists": 3, "maximumSessionGets": 6, "maximumHistoryGets": 5, "maximumUsageGetsPerTurn": 6, "maximumHttpRequests": 41, "maximumAdmittedTurns": 3, "maximumDeletes": 0, "maximumPaginationRequests": 0, "requestTimeoutMs": 15000, "turnDeadlineMs": 120000, "evaluationDeadlineMs": 360000, "retries": 0}'::jsonb,
 'retainedRuns',jsonb_build_object('original',managed_evaluation_authorization->'retainedPair'->'original',
 'diagnostic',managed_evaluation_authorization->'retainedPair'->'diagnostic',
 'documentedCreate',jsonb_build_object('runId','da300000-0000-4000-8000-000000000003','authorizationId','fixture-documented-approval',
 'configurationHash',repeat('b',64),'providerSessionId','prior-session'),
 'acceptedAggregateUnknownExposure',true,'acceptedPotentialConcurrentExpense',true));

set local timezone='UTC';
set local role service_role;
select pg_temp.qualification_call('reserve',(select value from qualification_payload));
select pg_temp.qualification_call('claim','{"attemptId":"full-start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('bind','{"attemptId":"full-start","sessionId":"full-prior-session","turnId":"full-root1"}');
select pg_temp.qualification_call('claim','{"attemptId":"full-function","kind":"function","sessionId":"full-prior-session","turnId":"full-root1","callId":"full-call","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('retrieve','{"attemptId":"full-start","sessionId":"full-prior-session","turnId":"full-root1","observationId":"full-start-usage"}');
select pg_temp.qualification_call('observe',jsonb_build_object('attemptId','full-start','sessionId','full-prior-session','turnId','full-root1','observationId','full-start-usage',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-fixture-v1','retrievedAt',clock_timestamp(),'outcome','succeeded','usage',null)));
select pg_temp.qualification_call('claim','{"attemptId":"full-follow","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('bind','{"attemptId":"full-follow","sessionId":"full-prior-session","turnId":"full-root2"}');
select pg_temp.qualification_call('retrieve','{"attemptId":"full-follow","sessionId":"full-prior-session","turnId":"full-root2","observationId":"full-follow-usage"}');
select pg_temp.qualification_call('observe',jsonb_build_object('attemptId','full-follow','sessionId','full-prior-session','turnId','full-root2','observationId','full-follow-usage',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-fixture-v1','retrievedAt',clock_timestamp(),'outcome','succeeded','usage',null)));
select pg_temp.qualification_call('claim','{"attemptId":"full-count","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('bind','{"attemptId":"full-count","sessionId":"full-prior-session","turnId":"full-root3"}');
select pg_temp.qualification_call('cancel','{"attemptId":"full-cancel"}');
select pg_temp.qualification_call('retrieve','{"attemptId":"full-count","sessionId":"full-prior-session","turnId":"full-root3","observationId":"full-count-usage"}');
select pg_temp.qualification_call('observe',jsonb_build_object('attemptId','full-count','sessionId','full-prior-session','turnId','full-root3','observationId','full-count-usage',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-fixture-v1','retrievedAt',clock_timestamp(),'outcome','canceled','usage',null)));
reset role;
update public.workspace_ai_runs set provider_microdollars=22387,usage=jsonb_set(usage,'{managed,observedHighWaterMicrodollars}','22387')
 where id='da400000-0000-4000-8000-000000000004';
create temporary table four_image as select id,to_jsonb(r) value,encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') snapshot_hash from public.workspace_ai_runs r;
grant select on four_image to service_role;
create function pg_temp.cancellation_call(action text,payload jsonb default '{}') returns jsonb language sql as $$
 select public.managed_workspace_ai_accounting(action,'da500000-0000-4000-8000-000000000005',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.cancellation_denied(action text,payload jsonb,expected text) returns void language plpgsql as $$
begin begin perform pg_temp.cancellation_call(action,payload); raise exception 'Unexpected cancellation success';
 exception when others then if position(expected in sqlerrm)=0 then raise; end if; end;
 perform pg_temp.check_qualification(true,expected); end $$;
update qualification_payload set value=jsonb_set(jsonb_set(value,'{scope,configurationVersion}','"m1a-cancellation-requalification-v1"'),
 '{configurationHash}','"6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"');
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'mode','synthetic_cancellation_requalification_once','id','fixture-cancellation-approval','evaluationId','da500000-0000-4000-8000-000000000005',
 'configurationHash',(select value->>'configurationHash' from qualification_payload),'scope',(select value->'scope' from qualification_payload),
 'deadlineAt',clock_timestamp()+interval '170 seconds','limits','{"maximumCreates": 1, "maximumUserInputs": 0, "maximumFunctionOutputs": 0, "maximumCancels": 1, "maximumEventStreams": 1, "maximumRootLists": 1, "maximumSessionGets": 0, "maximumHistoryGets": 0, "maximumUsageGetsPerTurn": 6, "maximumHttpRequests": 10, "maximumAdmittedTurns": 1, "maximumDeletes": 0, "maximumPaginationRequests": 0, "requestTimeoutMs": 15000, "turnDeadlineMs": 120000, "evaluationDeadlineMs": 180000, "retries": 0}'::jsonb,
 'retainedRuns',(select jsonb_object_agg(role,ref)||jsonb_build_object('acceptedAggregateUnknownExposure',true,'acceptedPotentialConcurrentExpense',true) from (
 select case r.id when 'da100000-0000-4000-8000-000000000001' then 'original' when 'da200000-0000-4000-8000-000000000002' then 'diagnostic'
 when 'da300000-0000-4000-8000-000000000003' then 'documentedCreate' else 'fullQualification' end role,
 jsonb_build_object('runId',r.id,'authorizationId',target->>'authorizationId','configurationHash',request_hash,'wholeRowSha256',f.snapshot_hash)
 ||case when provider_response_id is not null then jsonb_build_object('providerSessionId',provider_response_id) else '{}'::jsonb end ref
 from public.workspace_ai_runs r join four_image f using(id)) refs));
savepoint approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,original,wholeRowSha256}',to_jsonb(repeat('0',64)));
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'Cancellation retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,diagnostic,wholeRowSha256}',to_jsonb(repeat('0',64)));
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'Cancellation retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,documentedCreate,wholeRowSha256}',to_jsonb(repeat('0',64)));
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'Cancellation retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,fullQualification,wholeRowSha256}',to_jsonb(repeat('0',64)));
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'Cancellation retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,acceptedPotentialConcurrentExpense}','false');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained authorization invalid');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,acceptedAggregateUnknownExposure}','false');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained authorization invalid');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{limits,maximumCreates}','2');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{configurationHash}','"wrong"');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'not authorized');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,fullQualification,providerSessionId}','"wrong"');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{sessionSpendThresholdCents}','100');
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'risk acceptance invalid');
rollback to approved_cancel;
-- A fifth unresolved row, or any change to a frozen prior snapshot, denies admission.
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars)
 values('da600000-0000-4000-8000-000000000006','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('c',64),'document','{}','extra','{}',1,1);
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_cancel;
update public.workspace_ai_runs set provider_microdollars=22388 where id='da400000-0000-4000-8000-000000000004';
set local role service_role;
select pg_temp.cancellation_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_cancel;
set local timezone='America/New_York';
set local role service_role;
select pg_temp.check_qualification((pg_temp.cancellation_call('reserve',(select value from qualification_payload))->>'created')::boolean,'UTC hashes work with different caller timezone');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('reserve',(select value from qualification_payload))->>'created')::boolean,'reservation replay never reauthorizes');
reset role;
set local timezone='UTC';
savepoint reserved_cancel;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object('id','repeat-cancel','evaluationId','da600000-0000-4000-8000-000000000006');
set local role service_role;
do $$ begin begin perform public.managed_workspace_ai_accounting('reserve','da600000-0000-4000-8000-000000000006',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
 raise exception 'Repeat cancellation accepted'; exception when others then if position('retained conflict' in sqlerrm)=0 then raise; end if; end; end $$;
rollback to reserved_cancel;
-- A candidate is never an eligible fourth predecessor for another candidate.
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,fullQualification,runId}',
 '"da500000-0000-4000-8000-000000000005"')||jsonb_build_object('id','chain-cancel','evaluationId','da600000-0000-4000-8000-000000000006');
set local role service_role;
do $$ begin begin perform public.managed_workspace_ai_accounting('reserve','da600000-0000-4000-8000-000000000006',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
 raise exception 'Chained cancellation accepted'; exception when others then if position('retained conflict' in sqlerrm)=0 then raise; end if; end; end $$;
rollback to reserved_cancel;
-- The previous broader mode cannot dispatch this candidate.
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{mode}','"synthetic_documented_qualification_once"');
set local role service_role;
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read')->>'admissionOpen')::boolean,'old full approval cannot dispatch cancellation profile');
rollback to reserved_cancel;
set local role service_role;
select pg_temp.cancellation_denied('claim','{"attemptId":"wrong-wire","kind":"start","payloadHash":"0000000000000000000000000000000000000000000000000000000000000000"}','request hash conflict');
select pg_temp.check_qualification((pg_temp.cancellation_call('claim','{"attemptId":"start","kind":"start","payloadHash":"6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"}')->>'dispatch')::boolean,'one counting start');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('claim','{"attemptId":"start","kind":"start","payloadHash":"6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"}')->>'dispatch')::boolean,'lost start claim never retries');
select pg_temp.cancellation_denied('claim','{"attemptId":"continue","kind":"continue","payloadHash":"6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"}','initial create only');
select pg_temp.cancellation_denied('claim','{"attemptId":"function","kind":"function","payloadHash":"6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"}','initial create only');
select pg_temp.cancellation_denied('function_result','{"attemptId":"function"}','forbids function');
select pg_temp.cancellation_call('bind','{"attemptId":"start","sessionId":"cancel-session","turnId":"cancel-root"}');
select pg_temp.check_qualification((pg_temp.cancellation_call('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"events1"}')->>'retrieve')::boolean,'one SSE claim');
select pg_temp.check_qualification((pg_temp.cancellation_call('read_claim','{"kind":"root_list","sessionId":"cancel-session","observationId":"roots1"}')->>'retrieve')::boolean,'one root inventory claim');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"events1"}')->>'retrieve')::boolean,'lost SSE ticket stays spent');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"events2"}')->>'retrieve')::boolean,'no second SSE');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read_claim','{"kind":"root_list","sessionId":"cancel-session","observationId":"roots2"}')->>'retrieve')::boolean,'no second root inventory');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read_claim','{"kind":"history","sessionId":"cancel-session","observationId":"history"}')->>'retrieve')::boolean,'history forbidden');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('read_claim','{"kind":"session","sessionId":"cancel-session","observationId":"session"}')->>'retrieve')::boolean,'session content forbidden');
select pg_temp.cancellation_denied('read_claim','{"kind":"root_list","sessionId":"cancel-session","observationId":"page","after":"cursor"}','read identity conflict');
savepoint revoked;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.cancellation_denied('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"revoked"}','access denied');
select pg_temp.check_qualification((pg_temp.cancellation_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'stop survives revocation');
select pg_temp.check_qualification((pg_temp.cancellation_call('retrieve','{"attemptId":"start","sessionId":"cancel-session","turnId":"cancel-root","observationId":"revoked-usage"}')->>'retrieve')::boolean,'expense-only retrieval survives revocation');
rollback to revoked;
savepoint closed;
reset role;
insert into public.organization_closures values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.cancellation_denied('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"closed"}','Organization unavailable');
rollback to closed;
savepoint off;
reset role;
update public.ai_credit_policy set enabled=false,managed_evaluation_authorization=null;
set local role service_role;
select pg_temp.cancellation_denied('read_claim','{"kind":"events","sessionId":"cancel-session","observationId":"off"}','read authorization closed');
select pg_temp.check_qualification((pg_temp.cancellation_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'stop survives policy OFF');
rollback to off;
select pg_temp.check_qualification((pg_temp.cancellation_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'one cancellation');
select pg_temp.check_qualification(not (pg_temp.cancellation_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'cancel duplicate cannot redispatch');
select pg_temp.cancellation_denied('cancel','{"attemptId":"cancel2"}','cancellation observation limit');
do $$ declare n integer; t jsonb; payload jsonb; begin
 for n in 1..6 loop
 payload:=jsonb_build_object('attemptId','start','sessionId','cancel-session','turnId','cancel-root','observationId','usage'||n);
 t:=pg_temp.cancellation_call('retrieve',payload);
 perform pg_temp.check_qualification((t->>'retrieve')::boolean,'usage ticket '||n);
 if n=6 then
 perform pg_temp.cancellation_call('observe',payload||jsonb_build_object('observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol',
 'tariffVersion','synthetic-fixture-v1','retrievedAt',clock_timestamp(),'outcome','canceled','usage',null)));
 end if;
 end loop; end $$;
select pg_temp.check_qualification(not (pg_temp.cancellation_call('retrieve','{"attemptId":"start","sessionId":"cancel-session","turnId":"cancel-root","observationId":"usage7"}')->>'retrieve')::boolean,'six usage maximum');
select pg_temp.cancellation_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"cancel-session","observationId":"metadata"}','require diagnostic authorization');
select pg_temp.cancellation_denied('delete','{"attemptId":"start","sessionId":"cancel-session","turnId":"cancel-root","observationId":"usage1"}','lacks retrieval ticket');
select pg_temp.check_qualification(public.recover_workspace_ai_runs(null)=0,'ordinary recovery cannot dispose unknown expense');
reset role;
select pg_temp.check_qualification(public.workspace_ai_provider_exposure(null) is null,'all five liabilities remain unknown');
select pg_temp.check_qualification((select count(*)=4 and bool_and(to_jsonb(r)=f.value) from public.workspace_ai_runs r join four_image f using(id)),'four complete prior rows unchanged');
select pg_temp.check_qualification((select count(*)=1 from public.ai_credit_wallets) and (select to_jsonb(w)=(select value from wallet_image) from public.ai_credit_wallets w)
 and not exists(select 1 from public.ai_credit_lots) and not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations),'no wallet or financial mutation');
select count(*) as cancellation_assertions_passed from qualification_assertions;
rollback;
