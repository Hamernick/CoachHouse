-- P01's assigned private clone only. All synthetic rows and policy changes roll back.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_questions_20261116'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-questions-20261116'
   or exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.workspace_ai_staging_managed_policies)
   or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
   raise exception 'Wrong or nonempty question fixture';end if;
end $$;
create temporary table question_assertions(label text);
create temporary table question_state(key text primary key,value jsonb);
create temporary table question_prior_policy as select to_jsonb(p) value from public.ai_credit_policy p;
grant all on question_assertions,question_state to service_role;
create function pg_temp.qcheck(ok boolean,label text) returns void language plpgsql as $$ begin
 if ok is distinct from true then raise exception 'Question assertion: %',label;end if;
 insert into question_assertions values(label);
end $$;
create function pg_temp.keep(key text,value jsonb) returns void language sql as $$
 insert into question_state values(key,value) on conflict(key) do update set value=excluded.value $$;
create function pg_temp.get(key text) returns jsonb language sql as $$ select value from question_state where question_state.key=get.key $$;
create function pg_temp.qdefinition(required boolean default true) returns text language sql as $$
 select '{"title":"One useful question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":'||required::text||',"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":{"label":"Another direction","placeholder":"Your wording"}}]}' $$;
create function pg_temp.base_payload(run_id uuid,policy_id uuid,questions boolean default true) returns jsonb language sql as $$
 select jsonb_build_object('conversationId',run_id,'parentRunId',null,'turn',1,'draftRevision',0,
 'configurationHash',case when questions then repeat('d',64) else repeat('c',64) end,
 'inputHash',encode(sha256(convert_to(run_id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Synthetic question fixture','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',policy_id,'environment','staging','providerProjectId','proj_question_fixture'),
 'tariff',jsonb_build_object('version','fixture','model','gpt-6.1-sol','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10))
 ||case when questions then jsonb_build_object('questionProfileHash',repeat('d',64)) else '{}'::jsonb end $$;
create function pg_temp.base_call(action text,run_id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,run_id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.qcall(action text,payload jsonb default '{}',run_id uuid default 'fa100000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_question(action,run_id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('configurationHash',repeat('d',64),'questionsEnabled',true)||payload) $$;
create function pg_temp.revision(operation_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('questionId',pg_temp.get('question')->'id','revision',pg_temp.get('question')->'revision',
 'draftRevision',pg_temp.get('question')->'draftRevision','operationId',operation_id) $$;
create function pg_temp.capture(call_id text,required boolean default true) returns jsonb language sql as $$
 select pg_temp.qcall('capture',jsonb_build_object('segmentId',pg_temp.get('work')->'segmentId','providerSessionId','question-session',
 'rootTurnId','question-root','callId',call_id,'argumentsText',pg_temp.qdefinition(required),
 'argumentsHash',encode(sha256(convert_to(pg_temp.qdefinition(required),'UTF8')),'hex'),
 'questionnaire',pg_temp.qdefinition(required)::jsonb,'replyPrefix','Synthetic private prefix')) $$;
create function pg_temp.answer_text(kind text default 'answer') returns text language sql as $$
 select jsonb_build_object('status',case when kind='skip' then 'skipped' else 'answered' end,'answers',case when kind='skip'
 then '[{"name":"direction","values":[],"text":null,"skipped":true}]'::jsonb else pg_temp.get('question')->'draft' end)::text $$;
create function pg_temp.claim(operation_id uuid,kind text default 'answer',run_id uuid default 'fa100000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select pg_temp.qcall('claim',pg_temp.revision(operation_id)||jsonb_build_object('kind',kind,'responseText',pg_temp.answer_text(kind),
 'responseHash',encode(sha256(convert_to(pg_temp.answer_text(kind),'UTF8')),'hex')),run_id) $$;
create function pg_temp.financial() returns jsonb language sql as $$
 select jsonb_build_object('settled',r.settled_at,'charged',r.charged_credits,'maxCredits',r.max_credits,'maxProvider',r.max_provider_microdollars,
 'staging',r.usage->'managed'->'accounting'->'staging','profile',r.usage->'managed'->'accounting'->'questionProfileHash',
 'receipts',(select count(*) from public.workspace_ai_result_receipts),'reservations',(select count(*) from public.ai_credit_reservations),
 'entries',(select count(*) from public.ai_credit_entries),'memberReserved',(select coalesce(sum(credits),0) from public.ai_credit_reservations),
 'memberEntries',(select coalesce(sum(credits),0) from public.ai_credit_entries),
 'rollingSlots',(select count(*) from public.workspace_ai_runs where org_id=r.org_id and usage->'managed'->'accounting'->'staging'->>'environment'='staging' and created_at>clock_timestamp()-interval '24 hours'))
 from public.workspace_ai_runs r where r.id='fa100000-0000-4000-8000-000000000001' $$;
-- Owner establishes synthetic prerequisites; every application command below uses
-- the actual non-superuser service role, not owner execution plus JWT claims.
insert into public.workspace_ai_staging_managed_policies(id,org_id,actor_ids,provider_project_id,retained_evaluation_liabilities)
 values('fa000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001',array['00000000-0000-0000-0000-000000000002']::uuid[],
 'proj_question_fixture',(select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-question-proof/'||n,
 'runId','ff000000-0000-4000-8000-'||lpad(n::text,12,'0'),'authorizationId','external-synthetic-'||n,
 'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5)n));
do $$ begin begin
 update public.workspace_ai_staging_managed_policies set question_profile_hash=repeat('d',64) where id='fa000000-0000-4000-8000-000000000001';
 raise exception 'Expected immutable question profile';
 exception when raise_exception then if sqlerrm not like 'Question profile approval requires%' then raise;end if;end;
end $$;
select pg_temp.qcheck((select question_profile_hash is null from public.workspace_ai_staging_managed_policies where id='fa000000-0000-4000-8000-000000000001'),'plain draft policy cannot silently upgrade');
update public.workspace_ai_staging_managed_policies set enabled=true,approval_reference='SYNTHETIC-LOCAL-ONLY',allowance_microdollars=1000000,
 unknown_expense_accepted=true,potential_concurrent_expense_accepted=true,starts_at=clock_timestamp()-interval '1 minute',expires_at=clock_timestamp()+interval '23 hours';
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,question_profile_hash,approval_reference,
 allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
 select 'fa000000-0000-4000-8000-000000000002',true,org_id,actor_ids,provider_project_id,repeat('d',64),'SYNTHETIC-QUESTION-ONLY',
 allowance_microdollars,true,true,starts_at,expires_at,retained_evaluation_liabilities from public.workspace_ai_staging_managed_policies where id='fa000000-0000-4000-8000-000000000001';
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
do $$ begin if current_user<>'service_role' then raise exception 'Actual service role required';end if;end $$;
select pg_temp.qcheck(not has_function_privilege('service_role','public.workspace_ai_question_clock(public.workspace_ai_runs)','EXECUTE'),'clock helper private');
select pg_temp.qcheck(not has_function_privilege('authenticated','public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb)','EXECUTE'),'browser role cannot call private question RPC');
select pg_temp.qcheck(not(public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 'fa000000-0000-4000-8000-000000000001','staging','proj_question_fixture')?'questionProfileHash'),'NULL profile retains exact old readiness shape');
select pg_temp.qcheck(public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 'fa000000-0000-4000-8000-000000000002','staging','proj_question_fixture')->>'questionProfileHash'=repeat('d',64),'new profile readiness exposes its exact approved hash');
select pg_temp.qcheck(pg_temp.base_call('reserve','fa100000-0000-4000-8000-000000000001',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001'))->>'state'='denied','plain approval cannot reserve a question profile');
select pg_temp.qcheck(not exists(select 1 from public.workspace_ai_runs),'profile denial occurs before a run or SDK input');
select pg_temp.qcheck(pg_temp.base_call('reserve','fa200000-0000-4000-8000-000000000001',pg_temp.base_payload('fa200000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001',false))->>'state'='reserved','plain profile still delegates unchanged');
select pg_temp.qcheck((select usage->'managed'->'accounting'->>'questionProfileHash' is null and usage->'managed'->'questionWork' is null from public.workspace_ai_runs where id='fa200000-0000-4000-8000-000000000001'),'plain run has no question hash or budget');
select pg_temp.base_call('cancel','fa200000-0000-4000-8000-000000000001','{"operationId":"fa300000-0000-4000-8000-000000000001"}');
reset role;
-- Eighteen inert terminal prerequisites make the live question turn the 20th
-- admitted slot. They retain unknown expense and never allocate member credits.
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
 status,provider_cost_state,provider_microdollars,charged_credits,settled_at,usage)
 select ('fa400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('e',64),'plan',
 jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective','organizationId','00000000-0000-0000-0000-000000000001','userId','00000000-0000-0000-0000-000000000002','canvasId',null,'revision',0,
 'conversation',jsonb_build_object('id','fa400000-0000-4000-8000-'||lpad(n::text,12,'0'),'parentId',null,'turn',1,'draftRevision',0)),
 'Synthetic quota prerequisite',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001',false)->'tariff',0,null,
 'canceled','unconfirmed',0,0,clock_timestamp(),jsonb_build_object('managed',jsonb_build_object('accounting',jsonb_build_object('memberBilling','zero',
 'observedHighWaterMicrodollars',0,'staging',jsonb_build_object('policyId','fa000000-0000-4000-8000-000000000001','environment','staging','providerProjectId','proj_question_fixture','unknownExpenseAccepted',true,'maximumProviderExposureMicrodollars',null)))) from generate_series(1,18)n;
set local role service_role;
select pg_temp.qcheck(pg_temp.base_call('reserve','fa100000-0000-4000-8000-000000000001',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002'))->>'state'='reserved','20th turn reserves once under explicit new question policy');
select pg_temp.qcheck(pg_temp.base_call('claim','fa100000-0000-4000-8000-000000000001',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','original input has one financial dispatch claim');
select pg_temp.base_call('bind','fa100000-0000-4000-8000-000000000001',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002')||'{"providerSessionId":"question-session","rootTurnId":"question-root","providerRequestId":"req_question","transport":"accepted"}');
select pg_temp.keep('financial',pg_temp.financial());
select pg_temp.keep('started',pg_temp.qcall('begin_work'));
select pg_temp.qcheck(pg_temp.get('started')->>'dispatch'='true','DB profile and active-work gate precedes SDK input');
select pg_temp.keep('work',pg_temp.get('started')->'work');
select pg_temp.qcheck(pg_temp.qcall('begin_work')->>'dispatch'='false','beginWork duplicate cannot restart a segment');
select pg_temp.keep('clock1',pg_temp.qcall('read_work'));
select pg_sleep(0.015);
select pg_temp.keep('clock2',pg_temp.qcall('read_work'));
select pg_temp.qcheck((pg_temp.get('clock2')->'work'->>'remainingMilliseconds')::bigint<(pg_temp.get('clock1')->'work'->>'remainingMilliseconds')::bigint
 and pg_temp.get('clock2')->'work'->'deadlineAt'=pg_temp.get('clock1')->'work'->'deadlineAt','unfinished segment continues after disconnect without renewing its deadline');
select pg_temp.keep('capture',pg_temp.capture('question-call-1'));
select pg_temp.keep('question',pg_temp.get('capture')->'question');
select pg_temp.qcheck(pg_temp.get('capture')->>'state'='ready' and pg_temp.get('question')->>'state'='pending','verified required action becomes one durable pending question');
select pg_temp.qcheck(pg_temp.qcall('read')->'question'=pg_temp.get('question'),'reload recovers same opaque question and draft');
select pg_temp.qcheck(pg_temp.capture('question-call-1')->'question'->'id'=pg_temp.get('question')->'id','duplicate capture retains question identity');
select pg_temp.qcheck(pg_temp.qcall('read_work')->>'phase'='waiting' and pg_temp.qcall('read_work')->'work'='null'::jsonb,'verified durable wait pauses active work');
select pg_temp.qcheck(pg_temp.financial()=pg_temp.get('financial'),'pending question retains run, financial allocation, receipt count and 20th slot');
select pg_temp.qcheck((pg_temp.qcall('load')->'identity'->>'runId')='fa100000-0000-4000-8000-000000000001','authorized loader recovers server identity without new admission');
select pg_temp.qcheck(not(pg_temp.qcall('read')->'question' ?| array['providerSessionId','rootTurnId','callId','responseHash','replyPrefix']),'public projection excludes private provider and response evidence');
create function pg_temp.save_current(operation_id uuid,run_id uuid default 'fa100000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select pg_temp.qcall('draft',pg_temp.revision(operation_id)||jsonb_build_object('draftText',
 '[{"name":"direction","values":["first"],"text":null,"skipped":false}]','draftHash',encode(sha256(convert_to(
 '[{"name":"direction","values":["first"],"text":null,"skipped":false}]','UTF8')),'hex')),run_id) $$;
select pg_temp.keep('draftRequest',pg_temp.revision('fa300000-0000-4000-8000-000000000002')||jsonb_build_object('draftText',
 '[{"name":"direction","values":["first"],"text":null,"skipped":false}]','draftHash',encode(sha256(convert_to(
 '[{"name":"direction","values":["first"],"text":null,"skipped":false}]','UTF8')),'hex')));
select pg_temp.keep('saved',pg_temp.qcall('draft',pg_temp.get('draftRequest')));
select pg_temp.qcheck(pg_temp.get('saved')->>'state'='saved' and pg_temp.get('saved')->'question'->>'draftRevision'='1','partial answer CAS persists a new draft revision');
select pg_temp.keep('question',pg_temp.get('saved')->'question');
select pg_temp.keep('beforeReplay',(select to_jsonb(r) from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'));
select pg_temp.qcheck(pg_temp.qcall('draft',pg_temp.get('draftRequest'))->>'state'='existing','same draft operation replays read-only');
select pg_temp.qcheck((select to_jsonb(r)=pg_temp.get('beforeReplay') from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'),'draft replay leaves whole stored run unchanged');
select pg_temp.qcheck(pg_temp.qcall('draft',pg_temp.get('draftRequest')||'{"operationId":"fa300000-0000-4000-8000-000000000003"}')->>'state'='conflict','stale draft cannot overwrite saved input');
select pg_temp.qcheck(pg_temp.qcall('draft',pg_temp.revision('fa300000-0000-4000-8000-000000000004')||jsonb_build_object('draftText',
 '[{"name":"direction","values":["foreign"],"text":null,"skipped":false}]','draftHash',encode(sha256(convert_to(
 '[{"name":"direction","values":["foreign"],"text":null,"skipped":false}]','UTF8')),'hex')))->>'reason'='invalid_answer','unknown choice IDs fail server validation');
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000005','skip')->>'reason'='invalid_answer','required whole questionnaire cannot be skipped');
select pg_temp.qcheck(pg_temp.qcall('read','{"questionsEnabled":false}')->'question'->>'canSubmit'='false','feature OFF preserves draft but closes paid continuation');
select pg_temp.qcheck(pg_temp.qcall('claim',pg_temp.revision('fa300000-0000-4000-8000-000000000240')||jsonb_build_object('configurationHash',repeat('e',64),'kind','answer',
 'responseText',pg_temp.answer_text(),'responseHash',encode(sha256(convert_to(pg_temp.answer_text(),'UTF8')),'hex')))->>'reason'='admission_closed','changed deployment profile cannot dispatch saved answers');
reset role;
do $$ declare denied jsonb; begin
 begin
   update public.workspace_ai_staging_managed_policies set enabled=false where id='fa000000-0000-4000-8000-000000000002';
   set local role service_role;
   if current_user<>'service_role' then raise exception 'Actual actor required for kill switch proof';end if;
   denied:=pg_temp.claim('fa300000-0000-4000-8000-000000000241');
   if denied->>'reason' is distinct from 'admission_closed' or denied->>'dispatch' is distinct from 'false' then raise exception 'Disabled policy dispatched';end if;
   raise exception 'Rollback synthetic kill switch prerequisite' using errcode='PZ001';
 exception when sqlstate 'PZ001' then null;
 end;
 perform pg_temp.qcheck(denied->>'reason'='admission_closed','policy kill switch prevents new answer work');
end $$;
set local role service_role;
select pg_temp.keep('claimed',pg_temp.claim('fa300000-0000-4000-8000-000000000006'));
select pg_temp.qcheck(pg_temp.get('claimed')->>'dispatch'='true' and pg_temp.get('claimed')->>'responseHash'=encode(sha256(convert_to(pg_temp.get('claimed')->>'responseText','UTF8')),'hex'),'saved validated bytes and immutable response hash are claimed before SDK');
select pg_temp.qcheck((pg_temp.get('claimed')->'work'->>'remainingMilliseconds')::bigint<120000
 and pg_temp.get('claimed')->'work'->'humanDeadlineAt'=pg_temp.get('started')->'work'->'humanDeadlineAt','answer resumes remaining active budget without renewing original human deadline');
select pg_temp.keep('work',pg_temp.get('claimed')->'work');
select pg_temp.keep('beforeReplay',(select to_jsonb(r) from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'));
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000006')->>'dispatch'='false','same answer operation never dispatches twice');
select pg_temp.qcheck((select to_jsonb(r)=pg_temp.get('beforeReplay') from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'),'answer replay leaves exact claim and whole row unchanged');
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000007')->>'dispatch'='false','new operation UUID cannot replay a consumed answer');
select pg_temp.qcheck(pg_temp.financial()=pg_temp.get('financial'),'answer claim keeps the original run unsettled and financial allocation unchanged');
select pg_temp.qcall('bind',pg_temp.revision('fa300000-0000-4000-8000-000000000006')-'draftRevision'||jsonb_build_object('responseHash',pg_temp.get('claimed')->'responseHash','providerRequestId',null,'transport','unknown'));
select pg_temp.qcheck(pg_temp.qcall('read')->'question'->>'state'='unknown','lost provider submission remains durably unknown');
select pg_temp.qcheck(pg_temp.qcall('read_work')->'pendingResponse'->>'responseText'=pg_temp.get('claimed')->>'responseText','private reload recovers frozen response evidence without new dispatch');
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000006')->>'dispatch'='false','unknown transport keeps the same consumed operation');
-- Synthetic explicit acceptance receipt, never inference from missing actions.
select pg_temp.qcall('bind',pg_temp.revision('fa300000-0000-4000-8000-000000000006')-'draftRevision'||jsonb_build_object('responseHash',pg_temp.get('claimed')->'responseHash','providerRequestId','req_answer_one','transport','accepted'));
select pg_temp.qcheck(pg_temp.qcall('read')->'question'->>'state'='answered','matching acceptance receipt completes only the question');
select pg_temp.qcheck(pg_temp.qcall('bind',pg_temp.revision('fa300000-0000-4000-8000-000000000006')-'draftRevision'||jsonb_build_object('responseHash',repeat('e',64),'providerRequestId','req_answer_one','transport','accepted'))->>'dispatch'='false','wrong frozen response hash cannot bind');
-- Call two is wholly optional. Its explicit skip is a function result, not cancel.
select pg_temp.keep('question',pg_temp.capture('question-call-2',false)->'question');
select pg_temp.qcheck(pg_temp.get('question')->>'revision'='2','new call advances stable question revision');
select pg_temp.keep('claimed',pg_temp.claim('fa300000-0000-4000-8000-000000000008','skip'));
select pg_temp.qcheck(pg_temp.get('claimed')->>'dispatch'='true' and (pg_temp.get('claimed')->>'responseText')::jsonb->>'status'='skipped','explicit optional whole-call skip may resume the same provider turn');
select pg_temp.qcall('bind',pg_temp.revision('fa300000-0000-4000-8000-000000000008')-'draftRevision'||jsonb_build_object('responseHash',pg_temp.get('claimed')->'responseHash','providerRequestId','req_skip_two','transport','accepted'));
select pg_temp.keep('work',pg_temp.get('claimed')->'work');
select pg_temp.qcheck(pg_temp.capture('question-call-1')->>'reason'='question_changed','late old call cannot steal the newer question');
-- Remaining calls share the same budget and original quota slot.
do $$ declare n integer; captured jsonb; saved jsonb; claimed jsonb; op uuid; begin
 for n in 3..5 loop
   captured:=pg_temp.capture('question-call-'||n);perform pg_temp.keep('question',captured->'question');
   perform pg_temp.qcheck(captured->>'state'='ready' and (captured->'question'->>'revision')::integer=n,'bounded later pending question recovered');
   op:=('fa300000-0000-4000-8000-'||lpad((n*10)::text,12,'0'))::uuid;
   saved:=pg_temp.save_current(op);perform pg_temp.keep('question',saved->'question');
   claimed:=pg_temp.claim(('fa300000-0000-4000-8000-'||lpad((n*10+1)::text,12,'0'))::uuid);
   perform pg_temp.qcheck(claimed->>'dispatch'='true' and (claimed->'work'->>'remainingMilliseconds')::bigint<120000,'later answers share remaining cumulative work');
   perform pg_temp.keep('claimed',claimed);perform pg_temp.keep('work',claimed->'work');
   perform pg_temp.qcall('bind',pg_temp.revision(('fa300000-0000-4000-8000-'||lpad((n*10+1)::text,12,'0'))::uuid)-'draftRevision'
     ||jsonb_build_object('responseHash',claimed->'responseHash','providerRequestId','req_answer_'||n,'transport','accepted'));
 end loop;
end $$;
select pg_temp.qcheck(pg_temp.capture('question-call-6')->>'reason'='question_changed','sixth question cannot exceed one profile turn call budget');
select pg_temp.qcheck(pg_temp.financial()=pg_temp.get('financial'),'all five questions retain the same 20th slot and no extra receipt/reservation/charge');
reset role;
-- A conservative budget exhaustion cannot be reset by later source updates.
do $$ begin begin
 update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,questionWork,consumedMilliseconds}','-1') where id='fa100000-0000-4000-8000-000000000001';
 raise exception 'Expected immutable active budget';exception when raise_exception then if sqlerrm not like 'Question profile budget%' then raise;end if;end;
 begin
 update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,questionWork,humanDeadlineAt}',to_jsonb(clock_timestamp()+interval '48 hours')) where id='fa100000-0000-4000-8000-000000000001';
 raise exception 'Expected immutable human deadline';exception when raise_exception then if sqlerrm not like 'Question profile budget%' then raise;end if;end;
end $$;
select pg_temp.qcheck((select (usage->'managed'->'questionWork'->>'consumedMilliseconds')::bigint>=0 from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001'),'budget and original human deadline cannot renew');
create temporary table question_prior_membership as select * from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.qcheck(pg_temp.qcall('read')->>'reason'='access_denied','revoked actor cannot recover private questionnaire text');
select pg_temp.qcheck(pg_temp.qcall('claim',pg_temp.revision('fa300000-0000-4000-8000-000000000099')||jsonb_build_object('kind','answer','responseText',pg_temp.answer_text(),'responseHash',encode(sha256(convert_to(pg_temp.answer_text(),'UTF8')),'hex')))->>'dispatch'='false','revoked actor cannot submit another answer');
select pg_temp.keep('cancel',pg_temp.qcall('cancel',pg_temp.revision('fa300000-0000-4000-8000-000000000100')));
select pg_temp.qcheck(pg_temp.get('cancel')->>'state'='canceled' and not(pg_temp.get('cancel')?'question'),'ownership-only question cancellation persists without disclosing prose');
select pg_temp.qcheck((select usage->'managed'->'questions'->(pg_temp.get('question')->>'id')->'response'->>'operationId'='fa300000-0000-4000-8000-000000000051' from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001'),'cancellation preserves an already submitted answer receipt');
select pg_temp.qcheck(pg_temp.base_call('cancel','fa100000-0000-4000-8000-000000000001','{"operationId":"fa300000-0000-4000-8000-000000000101"}')->>'dispatch'='true','separate owned whole-turn Stop survives revocation');
select pg_temp.qcheck(pg_temp.financial()=pg_temp.get('financial'),'question cancel and owned Stop do not fabricate terminal financial results');
reset role;
insert into public.organization_memberships select * from question_prior_membership;
set local role service_role;
select pg_temp.base_call('result','fa100000-0000-4000-8000-000000000001',pg_temp.base_payload('fa100000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002')||
 '{"outcome":"canceled","replyKind":null,"replyText":null,"usage":null,"observationSequence":1,"providerSessionId":"question-session","rootTurnId":"question-root"}');
select pg_temp.qcheck((select settled_at is not null and charged_credits=0 and provider_cost_state='unconfirmed' from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001'),'only explicit terminal disposition frees the active app turn and keeps expense unknown');
reset role;
-- Historical prerequisite construction is owner-only; all read/draft/claim and
-- terminal commands on those rows still run as the actual service actor.
create function pg_temp.seed_paused(run_id uuid,age interval,consumed integer,human_deadline timestamptz) returns void language plpgsql as $$
declare original public.workspace_ai_runs; identity jsonb; binding jsonb; qid uuid:=gen_random_uuid(); q jsonb; created timestamptz:=clock_timestamp()-age; input_hash text;
begin
 select * into original from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001';
 input_hash:=encode(sha256(convert_to(run_id::text,'UTF8')),'hex');
 identity:=(original.usage->'managed'->'binding'->'identity')||jsonb_build_object('runId',run_id,'conversationId',run_id,'inputHash',input_hash);
 binding:=jsonb_build_object('providerSessionId','paused-session-'||run_id,'rootTurnId','paused-root-'||run_id,'callId','paused-call',
 'argumentsHash',encode(sha256(convert_to(pg_temp.qdefinition(),'UTF8')),'hex'),'replyPrefix','Saved before waiting');
 q:=jsonb_build_object('id',qid,'revision',1,'draftRevision',0,'questionnaire',pg_temp.qdefinition()::jsonb,'draft','[]'::jsonb,
 'binding',binding,'lastDraft',null,'response',null,'transport',null,'cancellation',null);
 insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
 status,provider_cost_state,provider_microdollars,provider_response_id,created_at,usage)
 values(run_id,original.org_id,original.actor_id,input_hash,'plan',jsonb_set(original.target,'{conversation,id}',to_jsonb(run_id::text)),
 'Synthetic historical pending turn',original.tariff,0,null,'running','unconfirmed',0,'paused-session-'||run_id,created,
 jsonb_build_object('managed',jsonb_build_object('binding',jsonb_build_object('identity',identity,'sourceFence','plain_text_only','rootTurnId','paused-root-'||run_id,'receipts','{}'::jsonb),
 'dispatch',jsonb_build_object('input',jsonb_build_object('kind','start','inputHash',input_hash,'claimedAt',created)),
 'accounting',(original.usage->'managed'->'accounting')||jsonb_build_object('memberBilling','disabled'),
 'questionWork',jsonb_build_object('profileHash',repeat('d',64),'totalMilliseconds',120000,'consumedMilliseconds',consumed,
 'initialSegmentId',gen_random_uuid(),'segmentId',null,'startedAt',null,'humanDeadlineAt',human_deadline,'replyPrefix','Saved before waiting'),
 'questions',jsonb_build_object(qid::text,q),'currentQuestionId',qid)));
end $$;
-- Valid waiting outlives both the old 120s wallclock and 15-minute recovery.
select pg_temp.seed_paused('fa600000-0000-4000-8000-000000000001',interval '20 minutes',5000,clock_timestamp()+interval '22 hours');
set local role service_role;
do $$ begin if current_user<>'service_role' then raise exception 'Actual service role required for aged recovery';end if;end $$;
select pg_temp.keep('agedRead',pg_temp.qcall('read','{}','fa600000-0000-4000-8000-000000000001'));
select pg_temp.keep('question',pg_temp.get('agedRead')->'question');
select pg_temp.qcheck(pg_temp.get('agedRead')->>'state'='ready' and pg_temp.get('question')->>'canSubmit'='true','paused older-than-15-minute turn retains remaining active budget');
select pg_temp.qcheck(public.recover_workspace_ai_runs('00000000-0000-0000-0000-000000000001')=0,'legacy recovery does not expire managed waiting questions');
select pg_temp.qcheck(public.read_workspace_ai_run('fa600000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')->>'settled_at' is null,'existing run reload leaves paused turn unsettled');
select pg_temp.qcheck((select settled_at is null and charged_credits is null and max_credits=0 and max_provider_microdollars is null
 and usage->'managed'->'accounting'->'staging'->>'policyId'='fa000000-0000-4000-8000-000000000002'
 from public.workspace_ai_runs where id='fa600000-0000-4000-8000-000000000001'),'paused reload holds original unknown exposure and active app slot');
select pg_temp.keep('saved',pg_temp.save_current('fa300000-0000-4000-8000-000000000200','fa600000-0000-4000-8000-000000000001'));
select pg_temp.qcheck(pg_temp.get('saved')->>'state'='saved','aged pending draft persists without a new admission');
select pg_temp.keep('question',pg_temp.get('saved')->'question');
select pg_temp.keep('claimed',pg_temp.claim('fa300000-0000-4000-8000-000000000201','answer','fa600000-0000-4000-8000-000000000001'));
select pg_temp.qcheck(pg_temp.get('claimed')->>'dispatch'='true' and (pg_temp.get('claimed')->'work'->>'remainingMilliseconds')::integer<=115000,'aged pending answer resumes only remaining 115-second active budget');
select pg_temp.base_call('result','fa600000-0000-4000-8000-000000000001',pg_temp.base_payload('fa600000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002')||
 jsonb_build_object('outcome','canceled','replyKind',null,'replyText',null,'usage',null,'observationSequence',1,
 'providerSessionId','paused-session-fa600000-0000-4000-8000-000000000001','rootTurnId','paused-root-fa600000-0000-4000-8000-000000000001'));
reset role;
-- Exhausted active work still permits manual draft preservation, never dispatch.
select pg_temp.seed_paused('fa700000-0000-4000-8000-000000000001',interval '1 hour',120000,clock_timestamp()+interval '22 hours');
set local role service_role;
select pg_temp.keep('question',pg_temp.qcall('read','{}','fa700000-0000-4000-8000-000000000001')->'question');
select pg_temp.qcheck(pg_temp.get('question')->>'canSubmit'='false','exhausted cumulative budget closes submission');
select pg_temp.keep('saved',pg_temp.save_current('fa300000-0000-4000-8000-000000000210','fa700000-0000-4000-8000-000000000001'));
select pg_temp.keep('question',pg_temp.get('saved')->'question');
select pg_temp.qcheck(pg_temp.get('saved')->>'state'='saved','exhaustion does not block manual partial intake');
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000211','answer','fa700000-0000-4000-8000-000000000001')->>'reason'='work_exhausted','exhausted active budget cannot dispatch an answer');
select pg_temp.base_call('result','fa700000-0000-4000-8000-000000000001',pg_temp.base_payload('fa700000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000002')||
 jsonb_build_object('outcome','canceled','replyKind',null,'replyText',null,'usage',null,'observationSequence',1,
 'providerSessionId','paused-session-fa700000-0000-4000-8000-000000000001','rootTurnId','paused-root-fa700000-0000-4000-8000-000000000001'));
reset role;
-- An original-turn human deadline can never be renewed by answering later.
select pg_temp.seed_paused('fa800000-0000-4000-8000-000000000001',interval '25 hours',5000,clock_timestamp()-interval '1 hour');
set local role service_role;
select pg_temp.keep('question',pg_temp.qcall('read','{}','fa800000-0000-4000-8000-000000000001')->'question');
select pg_temp.qcheck(pg_temp.get('question')->>'canSubmit'='false','original human deadline closes continuation');
select pg_temp.keep('saved',pg_temp.save_current('fa300000-0000-4000-8000-000000000220','fa800000-0000-4000-8000-000000000001'));
select pg_temp.keep('question',pg_temp.get('saved')->'question');
select pg_temp.qcheck(pg_temp.get('saved')->>'state'='saved','expired human wait preserves manual answers');
select pg_temp.qcheck(pg_temp.claim('fa300000-0000-4000-8000-000000000221','answer','fa800000-0000-4000-8000-000000000001')->>'reason'='admission_closed','human timeout never becomes renewed dispatch consent');
-- Wrong actor/header identity does not become authority through a provider ID.
do $$ begin begin
 perform public.manage_workspace_ai_managed_question('read','fa800000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',jsonb_build_object('configurationHash',repeat('d',64),'questionsEnabled',true));
 raise exception 'Expected actor-header denial';exception when insufficient_privilege then null;end;
end $$;
select pg_temp.qcheck(pg_temp.qcall('read','{"questionsEnabled":false}','fa800000-0000-4000-8000-000000000001')->>'state'='ready','flag OFF preserves authorized draft recovery');
reset role;
select pg_temp.qcheck((select to_jsonb(p)=(select value from question_prior_policy) from public.ai_credit_policy p),'global ordinary policy and managed evaluation authorization unchanged');
select pg_temp.qcheck((select md5(prosrc)='6f8aadf160cd63f7216f2c6e1e9ac2aa' from pg_proc where oid='public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure),'original conversation RPC body unchanged');
select pg_temp.qcheck((select md5(prosrc)='92687876a3af1614c224b9a8014ef668' from pg_proc where oid='public.workspace_ai_managed_chat_admit_strict_locked(uuid,uuid,uuid,jsonb)'::regprocedure),'ordinary strict admission body unchanged');
select pg_temp.qcheck((select md5(prosrc)='c0d14672bac36d2e66ac7fc00ee3c7af' from pg_proc where oid='public.workspace_ai_managed_chat_claim_strict_locked(uuid,uuid,uuid,jsonb)'::regprocedure),'ordinary strict claim body unchanged');
select pg_temp.qcheck(not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations),'no question created a member spend entry or reservation');
select count(*) as managed_question_assertions_passed from question_assertions;
rollback;
