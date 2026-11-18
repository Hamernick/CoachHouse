-- P01 isolated fixture with captured staging guards; always rolled back.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_staging_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-staging-20261115' then
   raise exception 'Wrong staging question qualification fixture';end if;
end $$;
create temporary table one_question_assertions(label text);
create temporary table one_question_state(key text primary key,value jsonb);
create temporary table one_question_old_budget as select to_jsonb(b) value from staging_ai_qualification.budget b;
grant all on one_question_assertions,one_question_state to service_role;
create function pg_temp.one_question_check(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Staging question qualification assertion: %',label;end if;
 insert into one_question_assertions values(label);end $$;
create function pg_temp.one_question_payload(id uuid,questions boolean default true) returns jsonb language sql as $$
 select jsonb_build_object('conversationId',id,'parentRunId',null,'turn',1,'draftRevision',0,
 'configurationHash',case when questions then '288e516f6f85da6eb4305ab075ecb6dec7d44e7d6eb1427d9e4fbcc7f1d60b59' else repeat('c',64) end,
 'inputHash',encode(sha256(convert_to(id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Synthetic question qualification','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',case when questions then '08b9ed12-8418-4214-a5d5-acb9036e4438' else 'e9c195b3-cc4e-53f1-90e3-92e413111c28' end,
 'environment','staging','providerProjectId','proj_question_fixture'),
 'tariff',jsonb_build_object('version',case when questions then 'managed-questionnaire-staging-v1' else 'managed-plain-chat-staging-v1' end,
 'model','gpt-6.1-sol','inputMicrodollarsPerMillion',2000000,'cachedMicrodollarsPerMillion',100000,'outputMicrodollarsPerMillion',10000000,'microdollarsPerCredit',2000))
 ||case when questions then jsonb_build_object('questionProfileHash','288e516f6f85da6eb4305ab075ecb6dec7d44e7d6eb1427d9e4fbcc7f1d60b59') else '{}'::jsonb end $$;
create function pg_temp.one_question_call(action text,id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.one_question_read(policy_id uuid) returns jsonb language sql as $$
 select public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',policy_id,'staging','proj_question_fixture') $$;
create function pg_temp.one_question_question(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_question(action,'f6200000-0000-4000-8000-000000000020','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('configurationHash','288e516f6f85da6eb4305ab075ecb6dec7d44e7d6eb1427d9e4fbcc7f1d60b59','questionsEnabled',true)||payload) $$;
create function pg_temp.one_question_reject(payload jsonb,label text) returns void language plpgsql as $$
declare result jsonb;begin
 begin
  result:=pg_temp.one_question_call('reserve',(payload->>'conversationId')::uuid,payload);
  if result->>'state' is distinct from 'denied' then raise exception 'Unexpected accepted question profile' using errcode='XX000';end if;
 exception when insufficient_privilege then null;end;
 perform pg_temp.one_question_check(true,label);
end $$;
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,
 allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'e9c195b3-cc4e-53f1-90e3-92e413111c28',true,'00000000-0000-0000-0000-000000000001',
 array['00000000-0000-0000-0000-000000000002']::uuid[],'proj_question_fixture','synthetic-plain-only',5000000,true,true,
 statement_timestamp()-interval '1 minute',statement_timestamp()+interval '23 hours 59 minutes',
 (select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-question-qualification/'||n,'runId',('f6900000-0000-4000-8000-'||lpad(n::text,12,'0')),
 'authorizationId','synthetic-'||n,'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),
 'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5) n);
create temporary table one_question_old_plain as select to_jsonb(p) value from public.workspace_ai_staging_managed_policies p where id='e9c195b3-cc4e-53f1-90e3-92e413111c28';

-- The existing question policy already expired; the new policy is separate.
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,
 allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,
 retained_evaluation_liabilities,question_profile_hash)
select 'e1d9accb-cbed-5d75-8ad7-6f2799f21188',true,org_id,actor_ids,provider_project_id,'synthetic-expired',
 allowance_microdollars,true,true,clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',
 retained_evaluation_liabilities,'44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676'
from public.workspace_ai_staging_managed_policies where id='e9c195b3-cc4e-53f1-90e3-92e413111c28';
create temporary table old_question_policy as select to_jsonb(p) value
 from public.workspace_ai_staging_managed_policies p where id='e1d9accb-cbed-5d75-8ad7-6f2799f21188';
insert into public.workspace_ai_staging_managed_policies(id,org_id,actor_ids,provider_project_id,
 retained_evaluation_liabilities,question_profile_hash)
select '08b9ed12-8418-4214-a5d5-acb9036e4438',org_id,actor_ids,provider_project_id,
 retained_evaluation_liabilities,'288e516f6f85da6eb4305ab075ecb6dec7d44e7d6eb1427d9e4fbcc7f1d60b59'
from public.workspace_ai_staging_managed_policies where id='e1d9accb-cbed-5d75-8ad7-6f2799f21188';

set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.one_question_check(current_user='service_role' and not(select rolsuper from pg_roles where rolname=current_user)
 and auth.uid() is null,'actual nonsuper service role, no UID');
select pg_temp.one_question_check(pg_temp.one_question_read('e1d9accb-cbed-5d75-8ad7-6f2799f21188')->>'reason'='staging_expired','old question policy expired');
select pg_temp.one_question_reject(pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020'),'disabled first insert cannot admit');
reset role;
update public.workspace_ai_staging_managed_policies set enabled=true,approval_reference='synthetic-single-question',
 allowance_microdollars=5000000,unknown_expense_accepted=true,potential_concurrent_expense_accepted=true,
 starts_at=statement_timestamp(),expires_at=statement_timestamp()+interval '1 hour'
 where id='08b9ed12-8418-4214-a5d5-acb9036e4438';
set local role service_role;
do $$declare n integer;id uuid;begin for n in 1..3 loop
 id:=('f6200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
 perform pg_temp.one_question_check(pg_temp.one_question_call('reserve',id,pg_temp.one_question_payload(id,false))->>'state'='reserved','plain delegate still admits');
 perform pg_temp.one_question_check(pg_temp.one_question_call('cancel',id,jsonb_build_object('operationId',gen_random_uuid()))->>'state'='unbound','plain owned unbound stop retained');
 end loop;end $$;

select pg_temp.one_question_check(pg_temp.one_question_read('08b9ed12-8418-4214-a5d5-acb9036e4438')->>'submissionsUsed'='3',
 'new policy inherits three paid-work slots without reset');
select pg_temp.one_question_reject(pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020')-'questionProfileHash','missing hash denied');
select pg_temp.one_question_reject(jsonb_set(pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020'),'{conversation,targetRevision}','1'),'wrong revision denied');
select pg_temp.one_question_check(pg_temp.one_question_call('reserve','f6200000-0000-4000-8000-000000000020',pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020'))->>'state'='reserved','one fresh root admitted');
select pg_temp.one_question_reject(pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000021'),'second run cannot admit concurrently with first');
select pg_temp.one_question_check(pg_temp.one_question_call('claim','f6200000-0000-4000-8000-000000000020',pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','already admitted single question can start without re-admission');
select pg_temp.one_question_call('bind','f6200000-0000-4000-8000-000000000020',pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000020')||'{"providerSessionId":"one_question-session","rootTurnId":"one_question-root","providerRequestId":"req_one_question","transport":"accepted"}');
insert into one_question_state values('work',pg_temp.one_question_question('begin_work')->'work');
select pg_temp.one_question_check((select (value->>'remainingMilliseconds')::bigint between 1 and 120000 from one_question_state where key='work'),'question starts original cumulative work budget');
insert into one_question_state values('capture_payload',jsonb_build_object('segmentId',(select value->'segmentId' from one_question_state where key='work'),
 'providerSessionId','one_question-session','rootTurnId','one_question-root','callId','one_question-call','argumentsText','{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":false,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}',
 'argumentsHash',encode(sha256(convert_to('{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":false,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}','UTF8')),'hex'),
 'questionnaire','{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":false,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}'::jsonb,'replyPrefix','Synthetic prefix'));
insert into one_question_state values('question',pg_temp.one_question_question('capture',(select value from one_question_state where key='capture_payload')));
select pg_temp.one_question_check((select value->>'state'='ready' and value#>>'{question,state}'='pending' and value#>>'{question,canSubmit}'='true' from one_question_state where key='question'),'single admitted question persists and remains answerable');
select pg_temp.one_question_check(pg_temp.one_question_question('read_work')->>'phase'='waiting','verified durable question pauses active work');
select pg_temp.one_question_check(not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations)
 and not exists(select 1 from public.workspace_ai_result_receipts),'question creation adds no member charge/reservation/terminal receipt');

insert into one_question_state values('answer_payload',(
 select jsonb_build_object('questionId',value#>'{question,id}','revision',value#>'{question,revision}',
 'draftRevision',value#>'{question,draftRevision}','operationId','f6210000-0000-4000-8000-000000000001',
 'kind','skip','responseText',response,'responseHash',encode(sha256(convert_to(response,'UTF8')),'hex'))
 from one_question_state cross join (values('{"status":"skipped","answers":[{"name":"direction","values":[],"text":null,"skipped":true}]}')) r(response)
 where key='question'));
insert into one_question_state values('answer_claim',pg_temp.one_question_question('claim',(select value from one_question_state where key='answer_payload')));
select pg_temp.one_question_check((select value->>'dispatch'='true' from one_question_state where key='answer_claim'),
 'admitted question can still claim one answer after exhausting its admission');
select pg_temp.one_question_check(pg_temp.one_question_question('claim',(select value from one_question_state where key='answer_payload'))->>'dispatch'='false',
 'exact answer replay cannot dispatch twice');
select pg_temp.one_question_question('bind',(select value-array['draftRevision','kind','responseText'] from one_question_state where key='answer_payload')
 ||'{"transport":"accepted","providerRequestId":"req_answer"}'::jsonb);
select pg_temp.one_question_check(pg_temp.one_question_question('capture',(select value from one_question_state where key='capture_payload')
 ||jsonb_build_object('callId','different-call','segmentId',(select value#>'{work,segmentId}' from one_question_state where key='answer_claim')))->>'reason'='question_changed',
 'a second provider question cannot capture or acquire a second answer');
select pg_temp.one_question_check(pg_temp.one_question_call('cancel','f6200000-0000-4000-8000-000000000020',jsonb_build_object('operationId',gen_random_uuid()))->>'state'='claimed','question turn retains the existing owned Stop claim');
select pg_temp.one_question_check(public.manage_workspace_ai_managed_stop('finalize','f6200000-0000-4000-8000-000000000020',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('providerProjectId','proj_question_fixture','providerSessionId','one_question-session','rootTurnId','one_question-root',
 'providerStatus','completed','providerRequestId','req_one_question_stop','observedAt',clock_timestamp(),'providerCompletedAt',null,'usage',null))->>'status'='canceled','applied Stop700 settles the one question without output or another slot');
select pg_temp.one_question_check(pg_temp.one_question_question('read')->'question'->>'canSubmit'='false','whole-turn Stop closes paid question continuation while preserving its response');

select pg_temp.one_question_reject(pg_temp.one_question_payload('f6200000-0000-4000-8000-000000000021'),'second run cannot admit after settlement');
select pg_temp.one_question_check(pg_temp.one_question_read('08b9ed12-8418-4214-a5d5-acb9036e4438')->>'reason'='staging_quota_exhausted',
 'lifetime policy slot stays consumed even when no active run remains');
select pg_temp.one_question_check(pg_temp.one_question_read('e9c195b3-cc4e-53f1-90e3-92e413111c28')->>'submissionsUsed'='4',
 'plain readiness sees all four shared slots');
select pg_temp.one_question_check((select count(*)=4 and bool_and(charged_credits=0 and max_provider_microdollars is null
 and provider_cost_state='unconfirmed') from public.workspace_ai_runs),'history and unknown liability retained; member charge zero');
reset role;
select pg_temp.one_question_check((select to_jsonb(p)=(select value from old_question_policy)
 from public.workspace_ai_staging_managed_policies p where id='e1d9accb-cbed-5d75-8ad7-6f2799f21188'),'expired policy unchanged');
select pg_temp.one_question_check((select to_jsonb(p)=(select value from one_question_old_plain)
 from public.workspace_ai_staging_managed_policies p where id='e9c195b3-cc4e-53f1-90e3-92e413111c28'),'plain policy unchanged');
select pg_temp.one_question_check((select jsonb_agg(to_jsonb(b)) from staging_ai_qualification.budget b)=
 (select jsonb_agg(value) from one_question_old_budget),'legacy budget unchanged');
select count(*) as single_question_assertions_passed from one_question_assertions;
rollback;
