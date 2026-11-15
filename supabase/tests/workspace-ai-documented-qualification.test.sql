-- Synthetic fixture only. No provider calls. Preserve both original ledger rows
-- byte-for-byte; all candidate rows/policy changes roll back in this exact DB.
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p09_documented_qualification_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'p09-documented-qualification-20261115' then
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
savepoint approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,original,configurationHash}','"wrong"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,diagnostic,authorizationId}','"wrong"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,documentedCreate,configurationHash}','"wrong"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,documentedCreate,providerSessionId}','"wrong"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,acceptedAggregateUnknownExposure}','false');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained authorization invalid');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,acceptedPotentialConcurrentExpense}','false');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained authorization invalid');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{limits,maximumHttpRequests}','42');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict or limits');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{absentSessionThresholdAccepted}','false');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'risk acceptance invalid');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{sessionSpendThresholdCents}','100');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'risk acceptance invalid');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{mode}','"synthetic_documented_create_once"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'pair authorization invalid');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{id}','"fixture-documented-approval"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{model}','"gpt-6-astra"');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'not authorized');
rollback to approved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{tariff,outputMicrodollarsPerMillion}','1');
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'tariff conflict');
rollback to approved_qualification;
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars)
 values('da500000-0000-4000-8000-000000000005','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 repeat('c',64),'document','{}','extra-liability','{}',1,1);
set local role service_role;
select pg_temp.qualification_denied('reserve',(select value from qualification_payload),'retained conflict');
rollback to approved_qualification;
set local role service_role;
select pg_temp.check_qualification((pg_temp.qualification_call('reserve',(select value from qualification_payload))->>'created')::boolean,'one qualification reserve');
select pg_temp.check_qualification(not (pg_temp.qualification_call('reserve',(select value from qualification_payload))->>'created')::boolean,'lost reserve response never creates again');
select pg_temp.check_qualification(pg_temp.qualification_call('read')->'authorization'->>'mode'='synthetic_documented_qualification_once'
 and (pg_temp.qualification_call('read')->'authorization'->'limits'->>'maximumHttpRequests')::integer=41,'immutable full contract readback');
reset role;
savepoint reserved_qualification;
-- Fresh approval cannot reuse the retained triple or turn this candidate into a predecessor.
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||jsonb_build_object(
 'id','fixture-repeat-approval','evaluationId','da500000-0000-4000-8000-000000000005');
set local role service_role;
do $$ begin begin
 perform public.managed_workspace_ai_accounting('reserve','da500000-0000-4000-8000-000000000005',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
 raise exception 'Repeated qualification accepted'; exception when others then
 if position('retained conflict' in sqlerrm)=0 then raise; end if; end; end $$;
rollback to reserved_qualification;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{retainedRuns,documentedCreate}',
 '{"runId":"da400000-0000-4000-8000-000000000004","authorizationId":"fixture-qualification-approval","configurationHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","providerSessionId":"invented"}')
 ||jsonb_build_object('id','fixture-chain-approval','evaluationId','da500000-0000-4000-8000-000000000005');
set local role service_role;
do $$ begin begin
 perform public.managed_workspace_ai_accounting('reserve','da500000-0000-4000-8000-000000000005',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',(select value from qualification_payload));
 raise exception 'Chained qualification accepted'; exception when others then
 if position('retained conflict' in sqlerrm)=0 then raise; end if; end; end $$;
rollback to reserved_qualification;
-- Missing/false persisted consent and changed ceilings fail schema constraints.
do $$ declare patch jsonb; candidate public.workspace_ai_runs; begin
 foreach patch in array array['{"sessionSpendThresholdCents":100}'::jsonb,'{"absentSessionThresholdAccepted":false}'::jsonb,
   '{"unknownExpenseAccepted":false}'::jsonb,'{"retainedRuns":null}'::jsonb,'{"limits":{}}'::jsonb] loop
  begin
   select * into candidate from public.workspace_ai_runs where id='da400000-0000-4000-8000-000000000004';
   candidate.id:='da600000-0000-4000-8000-000000000006'; candidate.request_hash:=repeat('f',64);
   candidate.target:=candidate.target||patch||jsonb_build_object('evaluationId',candidate.id);
   insert into public.workspace_ai_runs select candidate.*;
   raise exception 'Malformed qualification accepted'; exception when check_violation then null; end;
 end loop;
end $$;
set local role service_role;
select pg_temp.check_qualification((pg_temp.qualification_call('claim','{"attemptId":"start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'one initial create');
select pg_temp.check_qualification(not (pg_temp.qualification_call('claim','{"attemptId":"start","kind":"start","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'lost create receipt cannot retry');
select pg_temp.qualification_call('bind','{"attemptId":"start","sessionId":"qualification-session","turnId":"root1"}');
select pg_temp.qualification_denied('claim','{"attemptId":"early-followup","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','active turn');
select pg_temp.check_qualification((pg_temp.qualification_call('claim','{"attemptId":"function","kind":"function","sessionId":"qualification-session","turnId":"root1","callId":"call1","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'one function dispatch');
select pg_temp.check_qualification(not (pg_temp.qualification_call('claim','{"attemptId":"function","kind":"function","sessionId":"qualification-session","turnId":"root1","callId":"call1","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')->>'dispatch')::boolean,'duplicate function is not dispatched');
select pg_temp.qualification_denied('claim','{"attemptId":"function2","kind":"function","sessionId":"qualification-session","turnId":"root1","callId":"call2","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','function limit');
select pg_temp.check_qualification(pg_temp.qualification_call('function_result',jsonb_build_object('attemptId','function','sessionId','qualification-session',
 'turnId','root1','callId','call1','output','{"fixture":"m1a-fixed-probe-v1","value":"synthetic-ok"}'))->>'output'='{"fixture":"m1a-fixed-probe-v1","value":"synthetic-ok"}','canonical function saved');
reset role;
create function pg_temp.qualification_observe(attempt text,root text,ordinal integer,outcome text,usage_value jsonb) returns jsonb language plpgsql as $$
declare ticket jsonb; obs jsonb; payload jsonb; begin
 payload:=jsonb_build_object('attemptId',attempt,'sessionId','qualification-session','turnId',root,'observationId',attempt||'-usage-'||ordinal::text);
 ticket:=pg_temp.qualification_call('retrieve',payload);
 if ticket->>'retrieve' is distinct from 'true' then return ticket; end if;
 obs:=jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-fixture-v1',
 'retrievedAt',clock_timestamp(),'outcome',outcome,'usage',usage_value);
 return pg_temp.qualification_call('observe',payload||jsonb_build_object('observation',obs)); end $$;
set local role service_role;
select pg_temp.qualification_observe('start','root1',1,'running','null');
select pg_temp.qualification_observe('start','root1',2,'running','{"inputTokens":100,"cachedInputTokens":null,"outputTokens":null}');
select pg_temp.check_qualification((select usage->'managed'->'estimatedMicrodollars'='null'::jsonb and max_provider_microdollars is null
 from public.workspace_ai_runs where id='da400000-0000-4000-8000-000000000004'),'null and partial usage retain unknown');
savepoint failed_turn;
select pg_temp.qualification_observe('start','root1',3,'failed','null');
select pg_temp.qualification_denied('claim','{"attemptId":"failed-followup","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','active turn');
rollback to failed_turn;
select pg_temp.qualification_observe('start','root1',3,'succeeded','{"inputTokens":100,"cachedInputTokens":0,"outputTokens":10}');
select pg_temp.qualification_observe('start','root1',4,'succeeded','{"inputTokens":10,"cachedInputTokens":0,"outputTokens":1}');
select pg_temp.check_qualification((select provider_microdollars=120 and (usage->'managed'->>'estimatedMicrodollars')::integer=12
 and charged_credits is null and max_credits=0 from public.workspace_ai_runs where id='da400000-0000-4000-8000-000000000004'),
 'revised usage replaces estimate but preserves high-water and zero member charge');
select pg_temp.check_qualification(not (pg_temp.qualification_observe('start','root1',4,'succeeded','null')->>'retrieve')::boolean,'duplicate observation ticket never GETs again');
select pg_temp.qualification_observe('start','root1',5,'succeeded','null');
select pg_temp.qualification_observe('start','root1',6,'succeeded','null');
select pg_temp.check_qualification(not (pg_temp.qualification_observe('start','root1',7,'succeeded','null')->>'retrieve')::boolean,'six usage tickets per root');
select pg_temp.qualification_call('claim','{"attemptId":"followup","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('bind','{"attemptId":"followup","sessionId":"qualification-session","turnId":"root2"}');
select pg_temp.qualification_denied('claim','{"attemptId":"lost-completion","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','active turn');
select pg_temp.qualification_observe('followup','root2',1,'succeeded','{"inputTokens":10,"cachedInputTokens":0,"outputTokens":1}');
select pg_temp.qualification_call('claim','{"attemptId":"counting","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.qualification_call('bind','{"attemptId":"counting","sessionId":"qualification-session","turnId":"root3"}');
select pg_temp.qualification_denied('claim','{"attemptId":"fourth","kind":"continue","payloadHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}','attempt limit');
savepoint revoked_read;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.qualification_denied('read_claim','{"kind":"session","sessionId":"qualification-session","observationId":"read1"}','access denied');
select pg_temp.check_qualification((pg_temp.qualification_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'stop survives revoked source access');
rollback to revoked_read;
savepoint closed_read;
reset role;
insert into public.organization_closures values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.qualification_denied('read_claim','{"kind":"session","sessionId":"qualification-session","observationId":"read1"}','Organization unavailable');
rollback to closed_read;
savepoint off_read;
reset role;
update public.ai_credit_policy set enabled=false,managed_evaluation_authorization=null;
set local role service_role;
select pg_temp.qualification_denied('read_claim','{"kind":"session","sessionId":"qualification-session","observationId":"read1"}','read authorization closed');
select pg_temp.check_qualification((pg_temp.qualification_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'stop survives OFF policy');
rollback to off_read;
select pg_temp.check_qualification((pg_temp.qualification_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'one global cancellation');
select pg_temp.check_qualification(not (pg_temp.qualification_call('cancel','{"attemptId":"cancel"}')->>'dispatch')::boolean,'cancellation replay never redispatches');
select pg_temp.qualification_denied('cancel','{"attemptId":"different-turn-cancel"}','cancellation observation limit');
select pg_temp.qualification_observe('counting','root3',1,'canceled','null');
-- All eighteen content/SSE tickets remain bounded after own cancellation.
do $$ declare kind text; ceiling integer; n integer; result jsonb; begin
 foreach kind in array array['events','root_list','session','history'] loop
  ceiling:=case kind when 'events' then 4 when 'root_list' then 3 when 'session' then 6 when 'history' then 5 end;
  for n in 1..ceiling loop
   result:=pg_temp.qualification_call('read_claim',jsonb_build_object('kind',kind,'sessionId','qualification-session','observationId',kind||'-'||n));
   perform pg_temp.check_qualification((result->>'retrieve')::boolean,kind||' ticket '||n);
  end loop;
  result:=pg_temp.qualification_call('read_claim',jsonb_build_object('kind',kind,'sessionId','qualification-session','observationId',kind||'-overflow'));
  perform pg_temp.check_qualification(not (result->>'retrieve')::boolean,kind||' ceiling');
 end loop; end $$;
select pg_temp.check_qualification(not (pg_temp.qualification_call('read_claim','{"kind":"session","sessionId":"qualification-session","observationId":"session-1"}')->>'retrieve')::boolean,'lost read ticket remains spent');
select pg_temp.qualification_denied('read_claim','{"kind":"events","sessionId":"qualification-session","observationId":"session-1"}','read replay conflict');
select pg_temp.qualification_denied('read_claim','{"kind":"session","sessionId":"wrong","observationId":"new"}','read identity conflict');
select pg_temp.qualification_denied('retrieve','{"scope":"session_metadata","attemptId":"start","sessionId":"qualification-session","observationId":"bypass"}','require diagnostic authorization');
select pg_temp.check_qualification(public.recover_workspace_ai_runs(null)=0,'ordinary recovery cannot release unknown liabilities');
reset role;
select pg_temp.check_qualification(public.workspace_ai_provider_exposure(null) is null,'all four liabilities retain aggregate unknown');
select pg_temp.check_qualification((select count(*)=3 and bool_and(to_jsonb(r)=p.value) from public.workspace_ai_runs r join triple_image p using(id)),
 'all three prior rows remain byte-for-byte unchanged');
select pg_temp.check_qualification((select max_provider_microdollars is null and provider_cost_state='unconfirmed' and settled_at is null
 and charged_credits is null and max_credits=0 and (select count(*) from jsonb_object_keys(usage->'managed'->'attempts'))=3
 and (select count(*) from jsonb_object_keys(usage->'managed'->'functions'))=1
 and (select count(*) from jsonb_object_keys(usage->'managed'->'cancellations'))=1
 and (select count(*) from jsonb_object_keys(usage->'managed'->'readTickets'))=18
 from public.workspace_ai_runs where id='da400000-0000-4000-8000-000000000004'),'complete fixed sequence retains expense without member charges');
select pg_temp.check_qualification((select count(*)=1 from public.ai_credit_wallets)
 and (select to_jsonb(w)=(select value from wallet_image) from public.ai_credit_wallets w)
 and (select count(*)=0 from public.ai_credit_lots) and (select count(*)=0 from public.ai_credit_entries)
 and (select count(*)=0 from public.ai_credit_reservations),'empty disabled wallet and financial rows unchanged');
select count(*) as qualification_assertions_passed from qualification_assertions;
rollback;
