-- Run only after the existing accounting migrations in the marked disposable DB.
-- Everything in this file rolls back; concurrent-session tests use the same RPC.
begin;
do $$ begin
 if not ((current_database()='workspace_sharing_fixture_p09_m1a_exception_20261114'
   and current_setting('coach_house.fixture',true)='p09-m1a-exception-20261114')
   or (current_database()='workspace_sharing_fixture_p02_m1a_evaluation_20261114'
   and current_setting('coach_house.fixture',true)='p02-m1a-evaluation-20261114')) is true then
   raise exception 'Wrong P09 disposable database'; end if;
end $$;
create temporary table managed_assertions(label text);
grant all on managed_assertions to service_role;
create function pg_temp.check_managed(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Managed assertion: %',label; end if;
 insert into managed_assertions values(label); end $$;
create function pg_temp.managed_call(action text,payload jsonb default '{}') returns jsonb language sql as $$
 select public.managed_workspace_ai_accounting(action,'99000000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload)
$$;
create function pg_temp.managed_denied(action text,payload jsonb,expected text) returns void language plpgsql as $$
begin
 begin perform pg_temp.managed_call(action,payload); raise exception 'Unexpected managed success';
 exception when others then if position(expected in sqlerrm)=0 then raise; end if; end;
 perform pg_temp.check_managed(true,expected);
end $$;
create function pg_temp.managed_ticket(id text) returns jsonb language sql as $$
 select pg_temp.managed_call('retrieve',jsonb_build_object('attemptId','attempt1','sessionId','session1','turnId','turn1','observationId',id))
$$;
create function pg_temp.managed_observation(id text,usage jsonb,outcome text default 'running') returns jsonb language sql as $$
 select jsonb_build_object('attemptId','attempt1','sessionId','session1','turnId','turn1','observationId',id,
   'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-v1',
     'retrievedAt',clock_timestamp(),'outcome',outcome,'usage',usage))
$$;
create temporary table managed_payload(value jsonb);
insert into managed_payload values(jsonb_build_object('configurationHash',repeat('a',64),'scope',jsonb_build_object('conversationId','conversation1','configurationVersion','config1','accessRevision','access1'),'tariff',jsonb_build_object(
 'model','gpt-6.1-sol','version','synthetic-v1','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)));
grant select on managed_payload to service_role;
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',true);
update public.ai_credit_policy set enabled=true,org_daily_provider_microdollars=1000000;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
savepoint bounded_path;
set local role authenticated;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('reserve',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}');
   raise exception 'Authenticated caller bypassed grant'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.managed_workspace_ai_accounting('cancel',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}');
   raise exception 'Anonymous caller bypassed grant'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.check_managed(not has_function_privilege('anon','public.managed_workspace_ai_accounting(text,uuid,uuid,uuid,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.managed_workspace_ai_accounting(text,uuid,uuid,uuid,jsonb)','EXECUTE'),'public RPC denied');
set local role service_role;
select pg_temp.managed_denied('reserve',(select value from managed_payload),'not authorized or bounded');
reset role;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_build_object('id','synthetic-authorization',
 'configurationHash',repeat('a',64),'scope',jsonb_build_object('conversationId','conversation1','configurationVersion','config1','accessRevision','access1'),'model','gpt-6.1-sol','authorizedMicrodollars',100,'maximumExposureMicrodollars',null,
 'boundEvidence','fixture-only-not-provider-proof','deadlineAt',clock_timestamp()+interval '300 seconds','accountQualified',true,'processingQualified',true);
set local role service_role;
select pg_temp.managed_denied('reserve',(select value from managed_payload),'not authorized or bounded');
reset role;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{maximumExposureMicrodollars}','100');
select set_config('request.headers','{}',true);
set local role service_role;
select pg_temp.managed_denied('reserve',(select value from managed_payload),'actor denied');
reset role;
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000003"}',true);
set local role service_role;
select pg_temp.managed_denied('reserve',(select value from managed_payload),'actor denied');
reset role;
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
set local role service_role;
select pg_temp.check_managed((pg_temp.managed_call('reserve',(select value from managed_payload))->>'created')::boolean,'reserve existing ledger');
select pg_temp.check_managed(not (pg_temp.managed_call('reserve',(select value from managed_payload))->>'created')::boolean,'duplicate reserve no dispatch');
select pg_temp.managed_denied('reserve',jsonb_set((select value from managed_payload),'{configurationHash}',to_jsonb(repeat('b',64))),'identity conflict');
select pg_temp.check_managed((select count(*)=0 from public.ai_credit_lots),'no wallet funding');
select pg_temp.check_managed((select count(*)=0 from public.ai_credit_reservations),'no member reservation');
select pg_temp.check_managed((pg_temp.managed_call('claim','{"attemptId":"attempt1","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'claim once');
select pg_temp.check_managed(not (pg_temp.managed_call('claim','{"attemptId":"attempt1","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'lost claim replay never redispatches');
select pg_temp.managed_denied('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','active turn');
select pg_temp.managed_call('bind','{"attemptId":"attempt1","sessionId":"session1","turnId":"turn1"}');
select pg_temp.check_managed((pg_temp.managed_call('read')->'binding'->>'conversationId')='conversation1'
 and not (pg_temp.managed_call('read') ? 'run'),'metadata-only durable binding');
do $$ declare payload jsonb; n integer; begin
 for n in 1..3 loop
   payload:=jsonb_build_object('attemptId','function'||n,'kind','function','payloadHash',repeat('f',64),'sessionId','session1','turnId','turn1','callId','call'||n);
   perform pg_temp.check_managed((pg_temp.managed_call('claim',payload)->>'dispatch')::boolean,'admit correlated function');
   perform pg_temp.check_managed(not (pg_temp.managed_call('claim',payload)->>'dispatch')::boolean,'duplicate function no dispatch');
 end loop;
 perform pg_temp.managed_denied('claim',jsonb_set(payload,'{payloadHash}',to_jsonb(repeat('e',64))),'dispatch identity conflict');
 perform pg_temp.managed_denied('claim',jsonb_set(payload,'{callId}','"other"'),'correlation conflict');
 perform pg_temp.managed_denied('claim',jsonb_set(payload,'{attemptId}','"function4"'),'function limit');
 payload:=jsonb_build_object('attemptId','function1','sessionId','session1','turnId','turn1','callId','call1','output','{"fixture":"m1a-fixed-probe-v1","value":"synthetic-ok"}');
 perform pg_temp.check_managed(pg_temp.managed_call('function_result',payload)->>'output'=payload->>'output','persist exact function result before transport');
 perform pg_temp.check_managed(pg_temp.managed_call('function_result',payload)->>'output'=payload->>'output','replay same saved function result');
 perform pg_temp.managed_denied('function_result',jsonb_set(payload,'{output}','"different"'),'identity conflict');
end $$;
select pg_temp.managed_call('transport','{"attemptId":"function1","state":"accepted","sessionId":"session1","requestId":"request1"}');
select pg_temp.managed_call('transport','{"attemptId":"function1","state":"unknown","sessionId":"session1","requestId":null}');
select pg_temp.check_managed((select usage->'managed'->'functions'->'function1'->'transport'->>'state'='unknown'
 and usage->'managed'->'functions'->'function1'->'transport'->>'requestId'='request1'
 and (select count(*) from jsonb_object_keys(usage->'managed'->'attempts'))=1 from public.workspace_ai_runs),'lost tool-result transport retains request and original turn');
select pg_temp.managed_denied('bind','{"attemptId":"attempt1","sessionId":"session2","turnId":"turn1"}','correlation conflict');
select pg_temp.check_managed((pg_temp.managed_ticket('obs1')->>'retrieve')::boolean,'allocate retrieval ticket before provider request');
select pg_temp.check_managed(not (pg_temp.managed_ticket('obs1')->>'retrieve')::boolean,'ticket retry cannot restart inference/retrieval');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs1','null'));
select pg_temp.check_managed((select usage->'managed'->>'estimatedMicrodollars' is null and provider_microdollars=100 from public.workspace_ai_runs),'null is unknown, liability retained');
select pg_temp.managed_ticket('obs2');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs2','{"inputTokens":10,"cachedInputTokens":null,"outputTokens":5}'));
select pg_temp.check_managed((select usage->'managed'->>'estimatedMicrodollars' is null from public.workspace_ai_runs),'partial stays unknown');
select pg_temp.managed_ticket('obs3');
select pg_temp.managed_ticket('obs4');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs4','{"inputTokens":10,"cachedInputTokens":0,"outputTokens":5}','succeeded'));
select pg_temp.check_managed((select (usage->'managed'->>'estimatedMicrodollars')::bigint=20 from public.workspace_ai_runs),'lost completion recovered without new turn');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs3','{"inputTokens":1,"cachedInputTokens":0,"outputTokens":1}'));
select pg_temp.check_managed((select (usage->'managed'->>'estimatedMicrodollars')::bigint=20 from public.workspace_ai_runs),'out-of-order retrieval cannot overwrite newer snapshot');
select pg_temp.managed_ticket('obs5');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs5','{"inputTokens":10,"cachedInputTokens":5,"outputTokens":5}','succeeded'));
select pg_temp.check_managed((select (usage->'managed'->>'estimatedMicrodollars')::bigint=15 and (usage->'managed'->>'estimateDeltaMicrodollars')::bigint=-5
 and provider_microdollars=100 and provider_cost_state='unconfirmed' from public.workspace_ai_runs),'revision replaces estimate; negative delta does not release liability');
select pg_temp.check_managed(not (pg_temp.managed_call('observe',jsonb_build_object('attemptId','attempt1','sessionId','session1','turnId','turn1','observationId','obs5',
 'observation',(select usage->'managed'->'tickets'->'obs5'->'observation' from public.workspace_ai_runs)))->>'changed')::boolean,'duplicate snapshot no delta');
select pg_temp.managed_denied('observe',pg_temp.managed_observation('obs5','null','succeeded'),'replay conflict');
select pg_temp.managed_ticket('obs6');
select pg_temp.check_managed((pg_temp.managed_ticket('obs7')->>'reviewRequired')::boolean,'finite retrieval exhaustion retains liability');
savepoint revoked;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.managed_denied('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','access denied');
select pg_temp.check_managed((pg_temp.managed_ticket('revoked')->>'reviewRequired')::boolean,'revoked usage-only reconciliation remains bounded');
select pg_temp.managed_denied('retrieve','{"attemptId":"attempt1","sessionId":"session1","turnId":"other","observationId":"revoked"}','provider identity conflict');
select pg_temp.check_managed(not (pg_temp.managed_call('cancel') ? 'run'),'revoked stop returns no run content');
select pg_temp.check_managed(not (pg_temp.managed_call('read_stop') ? 'run'),'revoked binding read contains no history');
select pg_temp.check_managed(not (pg_temp.managed_call('observe',pg_temp.managed_observation('obs6','null','succeeded')) ? 'run'),'late accounting survives revocation without source disclosure');
rollback to revoked;
savepoint closure;
reset role;
insert into public.organization_closures values('00000000-0000-0000-0000-000000000001','closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.managed_denied('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','Organization unavailable');
select pg_temp.check_managed((pg_temp.managed_ticket('closing')->>'reviewRequired')::boolean,'closure usage-only reconciliation remains bounded');
select pg_temp.check_managed(not (pg_temp.managed_call('cancel') ? 'run'),'closure stop returns no content');
rollback to closure;
savepoint turns;
select pg_temp.check_managed((pg_temp.managed_call('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'second admitted turn');
select pg_temp.managed_call('bind','{"attemptId":"attempt2","sessionId":"session1","turnId":"turn2"}');
select pg_temp.managed_call('retrieve','{"attemptId":"attempt2","sessionId":"session1","turnId":"turn2","observationId":"turn2-obs"}');
select pg_temp.managed_call('observe',jsonb_build_object('attemptId','attempt2','sessionId','session1','turnId','turn2','observationId','turn2-obs',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-v1','retrievedAt',clock_timestamp(),'outcome','succeeded',
 'usage',jsonb_build_object('inputTokens',1,'cachedInputTokens',0,'outputTokens',1))));
select pg_temp.check_managed((pg_temp.managed_call('claim','{"attemptId":"attempt3","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'third admitted turn');
select pg_temp.managed_call('bind','{"attemptId":"attempt3","sessionId":"session1","turnId":"turn3"}');
select pg_temp.managed_call('retrieve','{"attemptId":"attempt3","sessionId":"session1","turnId":"turn3","observationId":"turn3-obs"}');
select pg_temp.managed_call('observe',jsonb_build_object('attemptId','attempt3','sessionId','session1','turnId','turn3','observationId','turn3-obs',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-v1','retrievedAt',clock_timestamp(),'outcome','failed','usage',null)));
select pg_temp.managed_denied('claim','{"attemptId":"attempt4","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','attempt limit');
select pg_temp.check_managed((select max_credits=0 and provider_microdollars=100 and provider_cost_state='unconfirmed'
 and usage->'managed'->>'estimatedMicrodollars' is null from public.workspace_ai_runs),'failure retains expense, zero customer charge');
rollback to turns;
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs6','{"inputTokens":100,"cachedInputTokens":0,"outputTokens":100}','succeeded'));
select pg_temp.check_managed((select provider_microdollars=300 and provider_cost_state='unconfirmed' from public.workspace_ai_runs),'overrun raises liability');
select pg_temp.check_managed((select not enabled from public.ai_credit_policy),'overrun closes new admission');
select pg_temp.managed_call('cancel');
select pg_temp.check_managed((pg_temp.managed_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'durable cancel dispatch once');
select pg_temp.check_managed(not (pg_temp.managed_call('cancel','{"attemptId":"cancel1"}')->>'dispatch')::boolean,'duplicate cancellation retained');
select pg_temp.managed_call('transport','{"attemptId":"cancel1","state":"unknown","sessionId":"session1","requestId":null}');
select pg_temp.managed_denied('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','admission closed');
select pg_temp.check_managed((select max_credits=0 and charged_credits is null and settled_at is null from public.workspace_ai_runs),'M1a members owe zero with no inferred settlement');
select pg_temp.check_managed((select count(*)=0 from public.ai_credit_entries),'no member debit');
do $$ begin
 begin perform public.settle_workspace_ai_run('99000000-0000-4000-8000-000000000001','failed',0,0,null,'{}','session1');
   raise exception 'Legacy settlement released liability'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.check_managed(public.recover_workspace_ai_runs(null)=0,'legacy recovery leaves managed uncertainty untouched');
reset role;
select pg_temp.check_managed(public.workspace_ai_provider_exposure(null)=300,'independent provider exposure readback');
do $$ begin
 begin update public.workspace_ai_runs set max_provider_microdollars=null;
   raise exception 'Bound converted to null'; exception when insufficient_privilege then null; end;
end $$;
select count(*) as managed_assertions_passed from managed_assertions;
rollback to bounded_path;
reset role;

-- All exception permission below is disposable synthetic fixture data, rolled
-- back with this transaction. Never copy it to an operational policy.
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_build_object(
 'mode','synthetic_one_test_exception','id','synthetic-exception','approvalReference','fixture-only-not-paid-approval',
 'unknownExpenseAccepted',true,'evaluationId','99000000-0000-4000-8000-000000000001',
 'organizationId','00000000-0000-0000-0000-000000000001','actorId','00000000-0000-0000-0000-000000000002',
 'providerProjectId','proj_synthetic_fixture','configurationHash',repeat('a',64),'model','gpt-6.1-sol',
 'tariff',(select value->'tariff' from managed_payload),
 'scope',(select value->'scope' from managed_payload),'maximumExposureMicrodollars',null,'boundEvidence',null,
 'sessionSpendThresholdCents',100,'deadlineAt',clock_timestamp()+interval '300 seconds','accountQualified',true,'processingQualified',true);
do $$ declare original jsonb; patch jsonb; begin
 select managed_evaluation_authorization into original from public.ai_credit_policy;
 for patch in select value from jsonb_array_elements('[
   {"mode":"other"},{"model":"gpt-6-astra"},{"unknownExpenseAccepted":false},{"approvalReference":""},{"providerProjectId":""},
   {"evaluationId":"other"},{"actorId":"other"},{"organizationId":"other"},
   {"maximumExposureMicrodollars":1000000},{"boundEvidence":"100-cent threshold"},{"sessionSpendThresholdCents":101},
   {"accountQualified":false},{"processingQualified":false},{"configurationHash":"changed"},
   {"deadlineAt":"2020-01-01T00:00:00Z"},{"deadlineAt":"2100-01-01T00:00:00Z"}
 ]'::jsonb) loop
   update public.ai_credit_policy set managed_evaluation_authorization=original||patch;
   perform pg_temp.managed_denied('reserve',(select value from managed_payload),'Managed');
 end loop;
 update public.ai_credit_policy set managed_evaluation_authorization=original-'boundEvidence';
 perform pg_temp.managed_denied('reserve',(select value from managed_payload),'exception');
 update public.ai_credit_policy set managed_evaluation_authorization=original-'tariff';
 perform pg_temp.managed_denied('reserve',(select value from managed_payload),'tariff conflict');
 update public.ai_credit_policy set managed_evaluation_authorization=original;
 perform pg_temp.managed_denied('reserve',jsonb_set((select value from managed_payload),'{tariff,version}','"unreviewed"'),'tariff conflict');
 perform pg_temp.managed_denied('reserve',jsonb_set((select value from managed_payload),'{tariff,inputMicrodollarsPerMillion}','0'),'tariff conflict');
 perform pg_temp.managed_denied('reserve',jsonb_set((select value from managed_payload),'{tariff,outputMicrodollarsPerMillion}','0'),'tariff conflict');
 update public.ai_credit_policy set managed_evaluation_authorization=original,enabled=false;
 perform pg_temp.managed_denied('reserve',(select value from managed_payload),'exposure exhausted');
 update public.ai_credit_policy set enabled=true;
end $$;
set local role service_role;
select pg_temp.check_managed((pg_temp.managed_call('reserve',(select value from managed_payload))->>'created')::boolean,'exception admitted once in existing ledger');
select pg_temp.check_managed(not (pg_temp.managed_call('reserve',(select value from managed_payload))->>'dispatch')::boolean,'lost reserve replay grants no dispatch');
select pg_temp.check_managed((select max_provider_microdollars is null and provider_microdollars=0
 and usage->'managed'->'retainedExposureMicrodollars'='null'::jsonb and charged_credits is null from public.workspace_ai_runs),'unknown exposure distinct from observed zero and member charge');
select pg_temp.check_managed((pg_temp.managed_call('read')->>'admissionOpen')::boolean,'only exception own admission open');
select pg_temp.check_managed(pg_temp.managed_call('read')->'authorization'->>'providerProjectId'='proj_synthetic_fixture'
 and pg_temp.managed_call('read')->'authorization'->>'approvalReference'='fixture-only-not-paid-approval'
 and not (pg_temp.managed_call('read') ? 'run'),'allowlisted private project and approval metadata');
reset role;
select pg_temp.check_managed(public.workspace_ai_provider_exposure(null) is null
 and public.workspace_ai_provider_exposure('00000000-0000-0000-0000-000000000001') is null,'global and organization unknown exposure');
set local role service_role;
do $$ begin
 begin perform public.reserve_workspace_ai_run('99000000-0000-4000-8000-000000000002',
   '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('b',64),'{}','fixture','{}',1,1);
   raise exception 'Competing admission succeeded'; exception when others then
     if position('provider exposure is unknown' in sqlerrm)=0 then raise; end if; end;
end $$;
reset role;
do $$ begin
 begin perform public.reserve_workspace_ai_run_service_limits('99000000-0000-4000-8000-000000000002',
   '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('b',64),'{}','fixture','{}',1,1);
   raise exception 'Private base bypassed unknown'; exception when others then
     if position('provider exposure is unknown' in sqlerrm)=0 then raise; end if; end;
 begin update public.workspace_ai_runs set max_provider_microdollars=1000000;
   raise exception 'Unknown maximum converted to threshold'; exception when insufficient_privilege then null; end;
end $$;
savepoint drift;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||'{"providerProjectId":"proj_other"}'::jsonb;
set local role service_role;
select pg_temp.check_managed(not (pg_temp.managed_call('read')->>'admissionOpen')::boolean,'project drift closes dispatch');
rollback to drift;
savepoint tariff_drift;
update public.ai_credit_policy set managed_evaluation_authorization=jsonb_set(managed_evaluation_authorization,'{tariff,version}','"changed"');
set local role service_role;
select pg_temp.check_managed(not (pg_temp.managed_call('read')->>'admissionOpen')::boolean,'reviewed tariff drift closes dispatch');
rollback to tariff_drift;
savepoint previous_model;
update public.ai_credit_policy set managed_evaluation_authorization=managed_evaluation_authorization||'{"model":"gpt-6-astra"}'::jsonb;
set local role service_role;
select pg_temp.check_managed(not (pg_temp.managed_call('read')->>'admissionOpen')::boolean,'previous Astra approval cannot continue Sol evaluation');
select pg_temp.managed_denied('claim','{"attemptId":"attempt1","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','admission closed');
rollback to previous_model;
set local role service_role;
select pg_temp.managed_call('claim','{"attemptId":"attempt1","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}');
select pg_temp.check_managed(not (pg_temp.managed_call('claim','{"attemptId":"attempt1","kind":"start","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')->>'dispatch')::boolean,'exception duplicate claim never redispatches');
select pg_temp.managed_call('bind','{"attemptId":"attempt1","sessionId":"session1","turnId":"turn1"}');
select pg_temp.check_managed(pg_temp.managed_call('read')->'attempts'->0->>'startedAt' is not null
 and pg_temp.managed_call('read')->'attempts'->0->>'turnId'='turn1','original claim time and correlated turn are durable metadata');
select pg_temp.managed_ticket('obs1');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs1','null'));
select pg_temp.managed_ticket('obs2');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs2','{"inputTokens":200,"cachedInputTokens":null,"outputTokens":50}'));
select pg_temp.managed_ticket('obs3');
select pg_temp.managed_ticket('obs4');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs4','{"inputTokens":10,"cachedInputTokens":0,"outputTokens":5}','succeeded'));
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs3','{"inputTokens":400,"cachedInputTokens":null,"outputTokens":50}'));
select pg_temp.check_managed((select provider_microdollars=500 and usage->'managed'->>'estimatedMicrodollars'='20'
 and usage->'managed'->>'observedHighWaterMicrodollars'='500' and usage->'managed'->'retainedExposureMicrodollars'='null'::jsonb
 from public.workspace_ai_runs),'stale high-water retained separately from revised estimate and unknown total');
select pg_temp.check_managed(not (pg_temp.managed_call('observe',jsonb_build_object('attemptId','attempt1','sessionId','session1','turnId','turn1','observationId','obs4',
 'observation',(select usage->'managed'->'tickets'->'obs4'->'observation' from public.workspace_ai_runs)))->>'changed')::boolean,'duplicate exception usage no delta');
savepoint threshold;
select pg_temp.managed_ticket('obs5');
select pg_temp.managed_call('observe',pg_temp.managed_observation('obs5','{"inputTokens":1000000,"cachedInputTokens":0,"outputTokens":0}','succeeded'));
select pg_temp.check_managed(not (pg_temp.managed_call('read')->>'admissionOpen')::boolean,'observed threshold stops more admission without a hard-cost claim');
rollback to threshold;
select pg_temp.managed_call('claim','{"attemptId":"attempt2","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}');
select pg_temp.managed_call('bind','{"attemptId":"attempt2","sessionId":"session1","turnId":"turn2"}');
select pg_temp.managed_call('cancel','{"attemptId":"cancel1"}');
savepoint revoked_exception;
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.managed_denied('claim','{"attemptId":"attempt3","kind":"continue","payloadHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}','access denied');
select pg_temp.check_managed(not (pg_temp.managed_call('read_stop') ? 'run'),'revoked expense metadata contains no source');
select pg_temp.check_managed((pg_temp.managed_call('retrieve','{"attemptId":"attempt2","sessionId":"session1","turnId":"turn2","observationId":"revoked2"}')->>'retrieve')::boolean,'revoked existing-turn usage-only retrieval remains available');
select pg_temp.managed_call('observe',jsonb_build_object('attemptId','attempt2','sessionId','session1','turnId','turn2','observationId','revoked2',
 'observation',jsonb_build_object('provider','openai','scope','root_turn','model','gpt-6.1-sol','tariffVersion','synthetic-v1',
 'retrievedAt',clock_timestamp(),'outcome','canceled','usage',null)));
select pg_temp.check_managed((select max_provider_microdollars is null and provider_microdollars=500 and charged_credits is null
 and settled_at is null and max_credits=0 and usage->'managed'->>'estimatedMicrodollars' is null from public.workspace_ai_runs),'cancel and missing completion cost retain unknown liability and zero member charge');
rollback to revoked_exception;
reset role;
update public.workspace_ai_runs set created_at=now()-interval '40 days';
select pg_temp.check_managed(public.workspace_ai_provider_exposure(null) is null,'unknown liability survives month boundary');
set local role service_role;
select pg_temp.check_managed(public.recover_workspace_ai_runs(null)=0,'legacy recovery cannot release unknown exception');
do $$ begin
 begin perform public.settle_workspace_ai_run('99000000-0000-4000-8000-000000000001','canceled',0,0,null,'{}','session1');
   raise exception 'Exception falsely settled'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.check_managed((select count(*)=0 from public.ai_credit_lots)
 and (select count(*)=0 from public.ai_credit_entries) and (select count(*)=0 from public.ai_credit_reservations),'exception never funds, reserves or debits wallet');
select count(*) as exception_assertions_passed from managed_assertions;
rollback;
