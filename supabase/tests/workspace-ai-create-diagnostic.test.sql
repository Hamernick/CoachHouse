-- Synthetic fixture only. No provider calls. Preserve the original ledger row
-- byte-for-byte; all candidate rows/policy changes roll back in this exact DB.
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p09_create_diagnostic_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'p09-create-diagnostic-20261115' then
   raise exception 'Wrong create diagnostic fixture'; end if;
 if exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.ai_credit_wallets)
   or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
   raise exception 'Diagnostic fixture must begin clean and OFF'; end if;
end $$;
create temporary table diagnostic_assertions(label text);
grant all on diagnostic_assertions to service_role;
create function pg_temp.check_diagnostic(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Diagnostic assertion: %',label; end if;
 insert into diagnostic_assertions values(label); end $$;
create function pg_temp.diagnostic_call(action text,payload jsonb default '{}') returns jsonb language sql as $$
 select public.managed_workspace_ai_accounting(action,'da200000-0000-4000-8000-000000000002',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload)
$$;
create function pg_temp.diagnostic_denied(action text,payload jsonb,expected text) returns void language plpgsql as $$
begin
 begin perform pg_temp.diagnostic_call(action,payload); raise exception 'Unexpected diagnostic success';
 exception when others then if position(expected in sqlerrm)=0 then raise; end if; end;
 perform pg_temp.check_diagnostic(true,expected);
end $$;
create temporary table diagnostic_payload(value jsonb);
insert into diagnostic_payload values(jsonb_build_object('configurationHash',repeat('a',64),
 'scope',jsonb_build_object('conversationId','fixture-conversation','configurationVersion','fixture-v1','accessRevision','fixture-access'),
 'tariff',jsonb_build_object('model','gpt-6.1-sol','version','synthetic-fixture-v1','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)));
grant select on diagnostic_payload to service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'not authorized');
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
 'tariff',(select value->'tariff' from diagnostic_payload),'scope',(select value->'scope' from diagnostic_payload),
 'maximumExposureMicrodollars',null,'boundEvidence',null,'sessionSpendThresholdCents',100,
 'deadlineAt',clock_timestamp()+interval '300 seconds','accountQualified',true,'processingQualified',true);
set local role service_role;
select public.managed_workspace_ai_accounting('reserve','da100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from diagnostic_payload));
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
 'id','fixture-new-approval','approvalReference','fixture-diagnostic-only','evaluationId','da200000-0000-4000-8000-000000000002');
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'exposure exhausted');
reset role;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object('diagnostic',jsonb_build_object(
 'purpose','create_only','retainedRunId','da100000-0000-4000-8000-000000000001','retainedAuthorizationId','fixture-prior-approval',
 'retainedConfigurationHash',repeat('a',64),'acceptedConcurrentUnknownExposure',true));
savepoint approved_profile;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{diagnostic,retainedAuthorizationId}','"wrong"');
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'Diagnostic predecessor conflict');
rollback to approved_profile;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{diagnostic,retainedConfigurationHash}','"wrong"');
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'Diagnostic predecessor conflict');
rollback to approved_profile;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{providerProjectId}','"proj_other"');
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'Diagnostic predecessor conflict');
rollback to approved_profile;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{diagnostic,acceptedConcurrentUnknownExposure}','false');
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'Diagnostic predecessor authorization invalid');
rollback to approved_profile;
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars)
 values('da300000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 repeat('c',64),'document','{}','synthetic-other-run','{}',1,1);
set local role service_role;
select pg_temp.diagnostic_denied('reserve',(select value from diagnostic_payload),'Diagnostic predecessor conflict');
rollback to approved_profile;
set local role anon;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}');
   raise exception 'Anonymous diagnostic accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}');
   raise exception 'Authenticated diagnostic accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('reserve',(select value from diagnostic_payload))->>'created')::boolean,'one diagnostic reservation');
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('reserve',(select value from diagnostic_payload))->>'dispatch')::boolean,'lost reserve response never redispatches');
select pg_temp.check_diagnostic(pg_temp.diagnostic_call('read')->'authorization'->'diagnostic'->>'purpose'='create_only','immutable diagnostic profile readback');
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('read')->>'admissionOpen')::boolean,'named predecessor alone permits candidate initial admission');
reset role;
select pg_temp.check_diagnostic(public.workspace_ai_provider_exposure(null) is null,'two liabilities retain aggregate unknown');
savepoint repeat_diagnostic;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object('id','fixture-third-approval','evaluationId','da300000-0000-4000-8000-000000000003');
set local role service_role;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from diagnostic_payload));
 raise exception 'Repeated diagnostic accepted'; exception when others then
 if position('Diagnostic predecessor conflict' in sqlerrm)=0 then raise; end if; end;
end $$;
rollback to repeat_diagnostic;
savepoint chain_diagnostic;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'id','fixture-chain-approval','evaluationId','da300000-0000-4000-8000-000000000003','diagnostic',jsonb_build_object(
 'purpose','create_only','retainedRunId','da200000-0000-4000-8000-000000000002','retainedAuthorizationId','fixture-new-approval',
 'retainedConfigurationHash',repeat('a',64),'acceptedConcurrentUnknownExposure',true));
set local role service_role;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve','da300000-0000-4000-8000-000000000003',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from diagnostic_payload));
 raise exception 'Chained diagnostic accepted'; exception when others then
 if position('Diagnostic predecessor conflict' in sqlerrm)=0 then raise; end if; end;
end $$;
rollback to chain_diagnostic;
savepoint old_full_approval;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization-'diagnostic';
set local role service_role;
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('read')->>'admissionOpen')::boolean,'historical full approval cannot dispatch diagnostic');
select pg_temp.diagnostic_denied('claim','{"attemptId":"start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','admission closed');
rollback to old_full_approval;
set local role service_role;
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('claim','{"attemptId":"start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'one initial create claim');
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('claim','{"attemptId":"start","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'lost create claim never grants retry');
select pg_temp.diagnostic_denied('claim','{"attemptId":"again","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','attempt limit');
select pg_temp.diagnostic_denied('claim','{"attemptId":"continue","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','initial create only');
select pg_temp.diagnostic_denied('claim','{"attemptId":"function","kind":"function","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','initial create only');
select pg_temp.diagnostic_denied('function_result','{"attemptId":"function"}','forbids function');
select pg_temp.diagnostic_denied('cancel','{"attemptId":"cancel1"}','requires saved session');
select pg_temp.diagnostic_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"invented","observationId":"get1"}','requires exact saved session');
select pg_temp.diagnostic_call('bind','{"attemptId":"start","sessionId":"fixture-session"}');
select pg_temp.diagnostic_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","turnId":null,"observationId":"get1"}','without a root turn');
select pg_temp.diagnostic_denied('retrieve','{"attemptId":"start","sessionId":"fixture-session","turnId":"invented","observationId":"get1"}','forbids root usage');
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get1"}')->>'retrieve')::boolean,'first rootless metadata ticket');
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get1"}')->>'retrieve')::boolean,'lost GET ticket remains consumed');
savepoint revoked_read;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.diagnostic_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}','metadata access denied');
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'stop survives revocation without permitting metadata read');
rollback to revoked_read;
savepoint closed_read;
reset role;
insert into public.organization_closures values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.diagnostic_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}','Organization unavailable');
rollback to closed_read;
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'one cancellation claim');
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'cancel retry never redispatches');
select pg_temp.diagnostic_denied('cancel','{"attemptId":"cancel2"}','cancellation observation limit');
select pg_temp.check_diagnostic((pg_temp.diagnostic_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get2"}')->>'retrieve')::boolean,'second metadata ticket allowed after stop');
select pg_temp.check_diagnostic(not (pg_temp.diagnostic_call('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"fixture-session","observationId":"get3"}')->>'retrieve')::boolean,'third GET denied after lost or successful earlier calls');
select pg_temp.diagnostic_denied('observe','{"attemptId":"start","sessionId":"fixture-session","turnId":"invented","observationId":"get1","observation":{}}','metadata usage promotion');
select pg_temp.check_diagnostic((select usage->'managed'->>'estimatedMicrodollars' is null and max_provider_microdollars is null
 and provider_cost_state='unconfirmed' and charged_credits is null and max_credits=0 and settled_at is null
 and (select count(*) from jsonb_object_keys(usage->'managed'->'tickets'))=2
 from public.workspace_ai_runs where id='da200000-0000-4000-8000-000000000002'),'metadata does not settle expense or create member charges');
do $$ begin
 begin perform public.reserve_workspace_ai_run('da400000-0000-4000-8000-000000000004',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('d',64),'{}','fixture','{}',1,1);
 raise exception 'Ordinary admission bypassed liability'; exception when others then
 if position('provider exposure is unknown' in sqlerrm)=0 then raise; end if; end;
end $$;
select pg_temp.check_diagnostic(public.recover_workspace_ai_runs(null)=0,'legacy recovery cannot release either liability');
reset role;
select pg_temp.check_diagnostic(public.workspace_ai_provider_exposure(null) is null,'aggregate remains unknown after stop and recovery');
select pg_temp.check_diagnostic((select to_jsonb(r)=(select value from prior_image) from public.workspace_ai_runs r where id='da100000-0000-4000-8000-000000000001'),'predecessor entire row and high-water unchanged');
select pg_temp.check_diagnostic((select count(*)=1 from public.ai_credit_wallets)
 and (select to_jsonb(w)=(select value from wallet_image) from public.ai_credit_wallets w) and (select count(*)=0 from public.ai_credit_lots)
 and (select count(*)=0 from public.ai_credit_entries) and (select count(*)=0 from public.ai_credit_reservations),'no wallet mutation');
select count(*) as diagnostic_assertions_passed from diagnostic_assertions;
rollback;
