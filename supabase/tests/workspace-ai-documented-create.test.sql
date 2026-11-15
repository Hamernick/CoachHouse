-- Synthetic fixture only. No provider calls. Preserve both original ledger rows
-- byte-for-byte; all candidate rows/policy changes roll back in this exact DB.
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p09_documented_create_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'p09-documented-create-20261115' then
   raise exception 'Wrong create diagnostic fixture'; end if;
 if exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.ai_credit_wallets)
   or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
   raise exception 'Diagnostic fixture must begin clean and OFF'; end if;
end $$;
create temporary table documented_assertions(label text);
grant all on documented_assertions to service_role;
create function pg_temp.check_documented(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Diagnostic assertion: %',label; end if;
 insert into documented_assertions values(label); end $$;
create function pg_temp.documented_call(action text,payload jsonb default '{}') returns jsonb language sql as $$
 select public.managed_workspace_ai_accounting(action,'da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload)
$$;
create function pg_temp.documented_denied(action text,payload jsonb,expected text) returns void language plpgsql as $$
begin
 begin perform pg_temp.documented_call(action,payload); raise exception 'Unexpected diagnostic success';
 exception when others then if position(expected in sqlerrm)=0 then raise; end if; end;
 perform pg_temp.check_documented(true,expected);
end $$;
create temporary table documented_payload(value jsonb);
insert into documented_payload values(jsonb_build_object('configurationHash',repeat('a',64),
 'scope',jsonb_build_object('conversationId','fixture-conversation','configurationVersion','fixture-v1','accessRevision','fixture-access'),
 'tariff',jsonb_build_object('model','gpt-6.1-sol','version','synthetic-fixture-v1','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)));
grant select on documented_payload to service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'not authorized');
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
 'tariff',(select value->'tariff' from documented_payload),'scope',(select value->'scope' from documented_payload),
 'maximumExposureMicrodollars',null,'boundEvidence',null,'sessionSpendThresholdCents',100,
 'deadlineAt',clock_timestamp()+interval '300 seconds','accountQualified',true,'processingQualified',true);
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from documented_payload));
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
 'id','fixture-new-approval','approvalReference','fixture-diagnostic-only','evaluationId','da300000-0000-4000-8000-000000000003');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'exposure exhausted');
reset role;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object('diagnostic',jsonb_build_object(
 'purpose','create_only','retainedRunId','da100000-0000-4000-8000-000000000001','retainedAuthorizationId','fixture-prior-approval',
 'retainedConfigurationHash',repeat('a',64),'acceptedConcurrentUnknownExposure',true));

-- Materialize a second synthetic consumed create through the historical profile.
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,
 '{evaluationId}','"da200000-0000-4000-8000-000000000002"');
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from documented_payload));
select public.managed_workspace_ai_accounting('claim','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"diagnostic-start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}');
select public.managed_workspace_ai_accounting('transport','da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 '{"attemptId":"diagnostic-start","sessionId":null,"requestId":"synthetic-400-request","state":"unknown"}');
reset role;
create temporary table pair_image as select id,to_jsonb(r) value from public.workspace_ai_runs r;
grant select on pair_image to service_role;
update documented_payload set value=jsonb_set(jsonb_set(value,'{configurationHash}',to_jsonb(repeat('b',64))),
 '{scope,configurationVersion}','"m1a-documented-create-v1"');
update public.ai_credit_policy set managed_evaluation_authorization=(managed_evaluation_authorization-'diagnostic')||jsonb_build_object(
 'mode','synthetic_documented_create_once','id','fixture-documented-approval','approvalReference','fixture-documented-only',
 'evaluationId','da300000-0000-4000-8000-000000000003','configurationHash',repeat('b',64),
 'scope',(select value->'scope' from documented_payload),'sessionSpendThresholdCents',null,'absentSessionThresholdAccepted',true,
 'retainedPair',jsonb_build_object('original',jsonb_build_object('runId','da100000-0000-4000-8000-000000000001',
 'authorizationId','fixture-prior-approval','configurationHash',repeat('a',64)),
 'diagnostic',jsonb_build_object('runId','da200000-0000-4000-8000-000000000002','authorizationId','fixture-new-approval','configurationHash',repeat('a',64)),
 'acceptedAggregateUnknownExposure',true));
savepoint approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedPair,original,runId}','"da000000-0000-4000-8000-000000000000"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedPair,diagnostic,runId}','"da100000-0000-4000-8000-000000000001"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedPair,original,authorizationId}','"wrong"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedPair,diagnostic,configurationHash}','"wrong"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedPair,acceptedAggregateUnknownExposure}','false');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair authorization invalid');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{absentSessionThresholdAccepted}','false');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'risk acceptance invalid');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{sessionSpendThresholdCents}','100');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'risk acceptance invalid');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{unknownExpenseAccepted}','false');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'risk acceptance invalid');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{providerProjectId}','"proj_wrong"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{id}','"fixture-prior-approval"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{id}','"fixture-new-approval"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{model}','"gpt-6-astra"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'not authorized');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{tariff,outputMicrodollarsPerMillion}','1');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'tariff conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{scope,accessRevision}','"wrong"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'scope identity conflict');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{mode}','"synthetic_one_test_exception"');
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'requires documented create mode');
rollback to approved_documented;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization-'absentSessionThresholdAccepted';
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'risk acceptance invalid');
rollback to approved_documented;
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars)
 values('da400000-0000-4000-8000-000000000004','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 repeat('c',64),'document','{}','synthetic-other-run','{}',1,1);
set local role service_role;
select pg_temp.documented_denied('reserve',(select value from documented_payload),'pair conflict');
rollback to approved_documented;
set local role service_role;
select pg_temp.check_documented((pg_temp.documented_call('reserve',(select value from documented_payload))->>'created')::boolean,'one documented reservation');
select pg_temp.check_documented(not (pg_temp.documented_call('reserve',(select value from documented_payload))->>'created')::boolean,'lost reserve response stays consumed');
select pg_temp.check_documented(pg_temp.documented_call('read')->'authorization'->>'mode'='synthetic_documented_create_once'
 and pg_temp.documented_call('read')->'authorization'->'sessionSpendThresholdCents'='null'::jsonb
 and pg_temp.documented_call('read')->'authorization'->'absentSessionThresholdAccepted'='true'::jsonb,
 'new readback preserves explicit absent threshold');
select pg_temp.check_documented((pg_temp.documented_call('read')->>'admissionOpen')::boolean,'exact pair allows initial admission');
reset role;
select pg_temp.check_documented(public.workspace_ai_provider_exposure(null) is null,'three liabilities aggregate unknown');
-- Readback state cannot launder the new authorization into the old profile.
savepoint candidate_reserved;
update public.ai_credit_policy set managed_evaluation_authorization=(managed_evaluation_authorization-'retainedPair'-'absentSessionThresholdAccepted')
 ||jsonb_build_object('mode','synthetic_one_test_exception','sessionSpendThresholdCents',100);
set local role service_role;
select pg_temp.check_documented(not (pg_temp.documented_call('read')->>'admissionOpen')::boolean,'old approval cannot dispatch documented candidate');
select pg_temp.documented_denied('claim','{"attemptId":"start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','admission closed');
rollback to candidate_reserved;
-- A fresh authorization cannot create a second successor for the same pair.
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'id','fixture-repeat-approval','evaluationId','da400000-0000-4000-8000-000000000004');
set local role service_role;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve','da400000-0000-4000-8000-000000000004',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from documented_payload));
 raise exception 'Repeated documented create accepted'; exception when others then
 if position('pair conflict' in sqlerrm)=0 then raise; end if; end;
end $$;
rollback to candidate_reserved;
-- A new candidate cannot itself become a predecessor, even with exact identity.
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'id','fixture-chain-approval','evaluationId','da400000-0000-4000-8000-000000000004',
 'retainedPair',jsonb_build_object('original',managed_evaluation_authorization->'retainedPair'->'original',
 'diagnostic',jsonb_build_object('runId','da300000-0000-4000-8000-000000000003','authorizationId','fixture-documented-approval',
 'configurationHash',repeat('b',64)),'acceptedAggregateUnknownExposure',true));
set local role service_role;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve','da400000-0000-4000-8000-000000000004',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from documented_payload));
 raise exception 'Chained documented create accepted'; exception when others then
 if position('pair conflict' in sqlerrm)=0 then raise; end if; end;
end $$;
rollback to candidate_reserved;
-- Persisted schema independently rejects absent/false consent and fake bounds.
do $$ declare patch jsonb; candidate public.workspace_ai_runs; begin
 foreach patch in array array['{"sessionSpendThresholdCents":100}'::jsonb,'{"absentSessionThresholdAccepted":false}'::jsonb,
   '{"unknownExpenseAccepted":false}'::jsonb,'{"retainedPair":null}'::jsonb] loop
  begin
   select * into candidate from public.workspace_ai_runs where id='da300000-0000-4000-8000-000000000003';
   candidate.id:='da500000-0000-4000-8000-000000000005';
   candidate.request_hash:=repeat('f',64);
   candidate.target:=candidate.target||patch||jsonb_build_object('evaluationId',candidate.id);
   insert into public.workspace_ai_runs select candidate.*;
   raise exception 'Malformed documented row accepted';
  exception when check_violation then null; end;
 end loop;
end $$;
set local role service_role;
select pg_temp.check_documented((pg_temp.documented_call('claim','{"attemptId":"start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'one initial create claim');
select pg_temp.check_documented(not (pg_temp.documented_call('claim','{"attemptId":"start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'lost create claim never grants retry');
select pg_temp.documented_denied('claim','{"attemptId":"again","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','attempt limit');
select pg_temp.documented_denied('claim','{"attemptId":"continue","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','initial create only');
select pg_temp.documented_denied('claim','{"attemptId":"function","kind":"function","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','initial create only');
select pg_temp.documented_denied('function_result','{"attemptId":"function"}','forbids function');
select pg_temp.documented_denied('cancel','{"attemptId":"cancel1"}','requires saved session');
select pg_temp.documented_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"invented","observationId":"get1"}','requires exact saved session');
select pg_temp.documented_call('transport','{"attemptId":"start","sessionId":null,"requestId":"synthetic-http-400","state":"unknown"}');
select pg_temp.check_documented((select max_provider_microdollars is null and settled_at is null and charged_credits is null
 and provider_cost_state='unconfirmed' from public.workspace_ai_runs where id='da300000-0000-4000-8000-000000000003'),
 'HTTP rejection with no session does not establish zero provider expense');
select pg_temp.documented_call('bind','{"attemptId":"start","sessionId":"fixture-session"}');
savepoint predecessor_correlation;
reset role;
update public.workspace_ai_runs set provider_response_id='late-prior-session' where id='da100000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.check_documented(not (pg_temp.documented_call('read')->>'admissionOpen')::boolean,'changed predecessor closes dispatch');
select pg_temp.check_documented((pg_temp.documented_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'stop survives late predecessor correlation');
rollback to predecessor_correlation;
select pg_temp.documented_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","turnId":null,"observationId":"get1"}','without a root turn');
select pg_temp.documented_denied('retrieve','{"attemptId":"start","sessionId":"fixture-session","turnId":"invented","observationId":"get1"}','forbids root usage');
select pg_temp.check_documented((pg_temp.documented_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get1"}')->>'retrieve')::boolean,'first rootless metadata ticket');
select pg_temp.check_documented(not (pg_temp.documented_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get1"}')->>'retrieve')::boolean,'lost GET ticket remains consumed');
savepoint revoked_read;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.documented_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}','metadata access denied');
select pg_temp.check_documented((pg_temp.documented_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'stop survives revocation without permitting metadata read');
rollback to revoked_read;
savepoint closed_read;
reset role;
insert into public.organization_closures values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.documented_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}','Organization unavailable');
rollback to closed_read;
select pg_temp.check_documented((pg_temp.documented_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'one cancellation claim');
select pg_temp.check_documented(not (pg_temp.documented_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'cancel retry never redispatches');
select pg_temp.documented_denied('cancel','{"attemptId":"cancel2"}','cancellation observation limit');
select pg_temp.check_documented((pg_temp.documented_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}')->>'retrieve')::boolean,'second metadata ticket allowed after stop');
select pg_temp.check_documented(not (pg_temp.documented_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get3"}')->>'retrieve')::boolean,'third GET denied after lost or successful earlier calls');
select pg_temp.documented_denied('observe','{"attemptId":"start","sessionId":"fixture-session","turnId":"invented","observationId":"get1","observation":{}}','metadata usage promotion');
select pg_temp.check_documented((select usage->'managed'->>'estimatedMicrodollars' is null and max_provider_microdollars is null
 and provider_cost_state='unconfirmed' and charged_credits is null and max_credits=0 and settled_at is null
 and (select count(*) from jsonb_object_keys(usage->'managed'->'tickets'))=2
 from public.workspace_ai_runs where id='da300000-0000-4000-8000-000000000003'),'metadata does not settle expense or create member charges');
do $$ begin
 begin perform public.reserve_workspace_ai_run('da400000-0000-4000-8000-000000000004',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('d',64),'{}','fixture','{}',1,1);
 raise exception 'Ordinary admission bypassed liability'; exception when others then
 if position('provider exposure is unknown' in sqlerrm)=0 then raise; end if; end;
end $$;
select pg_temp.check_documented(public.recover_workspace_ai_runs(null)=0,'legacy recovery cannot release either liability');
reset role;
select pg_temp.check_documented(public.workspace_ai_provider_exposure(null) is null,'aggregate remains unknown after stop and recovery');
select pg_temp.check_documented((select count(*)=2 and bool_and(to_jsonb(r)=p.value) from public.workspace_ai_runs r join pair_image p using(id)),'both predecessor entire rows and high-water unchanged');
select pg_temp.check_documented((select count(*)=1 from public.ai_credit_wallets)
 and (select to_jsonb(w)=(select value from wallet_image) from public.ai_credit_wallets w) and (select count(*)=0 from public.ai_credit_lots)
 and (select count(*)=0 from public.ai_credit_entries) and (select count(*)=0 from public.ai_credit_reservations),'no wallet mutation');
select count(*) as documented_assertions_passed from documented_assertions;
rollback;
