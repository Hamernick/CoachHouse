-- Owned minimal fixture + exact live guards + 160500/160200/160600, all inside
-- one rollback-only transaction. No SDK/provider or hosted changes.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_staging_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-staging-20261115' then
   raise exception 'Wrong staging question qualification fixture';end if;
end $$;
create temporary table q600_assertions(label text);
create temporary table q600_state(key text primary key,value jsonb);
create temporary table q600_old_budget as select to_jsonb(b) value from staging_ai_qualification.budget b;
grant all on q600_assertions,q600_state to service_role;
create function pg_temp.q600_check(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Staging question qualification assertion: %',label;end if;
 insert into q600_assertions values(label);end $$;
create function pg_temp.q600_payload(id uuid,questions boolean default true) returns jsonb language sql as $$
 select jsonb_build_object('conversationId',id,'parentRunId',null,'turn',1,'draftRevision',0,
 'configurationHash',case when questions then '44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676' else repeat('c',64) end,
 'inputHash',encode(sha256(convert_to(id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Synthetic question qualification','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',case when questions then 'e1d9accb-cbed-5d75-8ad7-6f2799f21188' else 'e9c195b3-cc4e-53f1-90e3-92e413111c28' end,
 'environment','staging','providerProjectId','proj_question_fixture'),
 'tariff',jsonb_build_object('version',case when questions then 'managed-questionnaire-staging-v1' else 'managed-plain-chat-staging-v1' end,
 'model','gpt-6.1-sol','inputMicrodollarsPerMillion',2000000,'cachedMicrodollarsPerMillion',100000,'outputMicrodollarsPerMillion',10000000,'microdollarsPerCredit',2000))
 ||case when questions then jsonb_build_object('questionProfileHash','44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676') else '{}'::jsonb end $$;
create function pg_temp.q600_call(action text,id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.q600_read(policy_id uuid) returns jsonb language sql as $$
 select public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',policy_id,'staging','proj_question_fixture') $$;
create function pg_temp.q600_question(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_question(action,'f6200000-0000-4000-8000-000000000020','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('configurationHash','44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676','questionsEnabled',true)||payload) $$;
create function pg_temp.q600_reject(payload jsonb,label text) returns void language plpgsql as $$
declare result jsonb;begin
 begin
  result:=pg_temp.q600_call('reserve',(payload->>'conversationId')::uuid,payload);
  if result->>'state' is distinct from 'denied' then raise exception 'Unexpected accepted question profile' using errcode='XX000';end if;
 exception when insufficient_privilege then null;end;
 perform pg_temp.q600_check(true,label);
end $$;
-- Synthetic local approval only; the question policy inherits the EXACT window.
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,
 allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'e9c195b3-cc4e-53f1-90e3-92e413111c28',true,'00000000-0000-0000-0000-000000000001',
 array['00000000-0000-0000-0000-000000000002']::uuid[],'proj_question_fixture','synthetic-plain-only',5000000,true,true,
 statement_timestamp()-interval '1 minute',statement_timestamp()+interval '23 hours 59 minutes',
 (select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-question-qualification/'||n,'runId',('f6900000-0000-4000-8000-'||lpad(n::text,12,'0')),
 'authorizationId','synthetic-'||n,'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),
 'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5) n);
create temporary table q600_old_plain as select to_jsonb(p) value from public.workspace_ai_staging_managed_policies p where id='e9c195b3-cc4e-53f1-90e3-92e413111c28';
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities,question_profile_hash)
select extra.id,true,org_id,actor_ids,provider_project_id,'synthetic-question-only',allowance_microdollars,true,true,starts_at,expires_at,
 retained_evaluation_liabilities,'44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676'
 from public.workspace_ai_staging_managed_policies p cross join (values('e1d9accb-cbed-5d75-8ad7-6f2799f21188'::uuid),('f6000000-0000-4000-8000-000000000099'::uuid)) extra(id)
 where p.id='e9c195b3-cc4e-53f1-90e3-92e413111c28';
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.q600_check(current_user='service_role' and not(select rolsuper from pg_roles where rolname=current_user) and auth.uid() is null,'actual nonsuper service role/no fabricated UID');
select pg_temp.q600_check(not(pg_temp.q600_read('e9c195b3-cc4e-53f1-90e3-92e413111c28')?'questionProfileHash'),'plain readiness JSON remains unchanged');
select pg_temp.q600_check(pg_temp.q600_read('e1d9accb-cbed-5d75-8ad7-6f2799f21188')->>'questionProfileHash'='44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676','new question readiness exposes exact immutable hash');
select pg_temp.q600_reject(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001')-'questionProfileHash','missing top-level profile cannot silently reserve a plain run');
select pg_temp.q600_reject(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001')||'{"questionProfileHash":null}','null top-level profile cannot silently reserve a plain run');
select pg_temp.q600_reject(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001')||jsonb_build_object('configurationHash',repeat('a',64)),'configuration/profile mismatch rejected');
select pg_temp.q600_reject(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001')||jsonb_build_object('questionProfileHash',repeat('a',64),'configurationHash',repeat('a',64)),'unapproved immutable profile rejected');
select pg_temp.q600_reject(jsonb_set(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001'),'{staging,policyId}','"e9c195b3-cc4e-53f1-90e3-92e413111c28"'),'plain approval cannot become question approval');
select pg_temp.q600_reject(jsonb_set(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001'),'{tariff,version}','"managed-plain-chat-staging-v1"'),'question policy cannot use plain tariff');
select pg_temp.q600_reject(jsonb_set(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001'),'{tariff,version}','"managed-native-questionnaire-staging-v1"'),'native context remains disabled');
select pg_temp.q600_reject(jsonb_set(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001'),'{tariff,inputMicrodollarsPerMillion}','1'),'changed question tariff rejected');
select pg_temp.q600_reject(jsonb_set(pg_temp.q600_payload('f6100000-0000-4000-8000-000000000001'),'{staging,policyId}','"f6000000-0000-4000-8000-000000000099"'),'different question policy cannot use first approved profile exception');
select pg_temp.q600_check(not exists(select 1 from public.workspace_ai_runs),'all invalid profiles rejected before admission');
-- Existing plain turns consume the SAME organization-wide twenty slots.
do $$declare n integer;id uuid;begin for n in 1..3 loop
 id:=('f6200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
 perform pg_temp.q600_check(pg_temp.q600_call('reserve',id,pg_temp.q600_payload(id,false))->>'state'='reserved','plain delegate still admits');
 perform pg_temp.q600_check(pg_temp.q600_call('cancel',id,jsonb_build_object('operationId',gen_random_uuid()))->>'state'='unbound','plain owned unbound stop retained');
 end loop;end $$;
select pg_temp.q600_check(pg_temp.q600_read('e1d9accb-cbed-5d75-8ad7-6f2799f21188')->>'submissionsUsed'='3'
 and pg_temp.q600_read('e1d9accb-cbed-5d75-8ad7-6f2799f21188')->>'remainingSubmissions'='17','new question policy never resets three existing plain slots');
do $$declare n integer;id uuid;begin for n in 4..19 loop
 id:=('f6200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
 perform pg_temp.q600_check(pg_temp.q600_call('reserve',id,pg_temp.q600_payload(id))->>'state'='reserved','question slot uses original allowance');
 perform pg_temp.q600_check(pg_temp.q600_call('cancel',id,jsonb_build_object('operationId',gen_random_uuid()))->>'state'='unbound','question stop never refunds slot');
 end loop;end $$;
select pg_temp.q600_check(pg_temp.q600_call('reserve','f6200000-0000-4000-8000-000000000020',pg_temp.q600_payload('f6200000-0000-4000-8000-000000000020'))->>'state'='reserved','twentieth shared slot admits question through all actual live guards');
select pg_temp.q600_check((select usage#>>'{managed,accounting,questionProfileHash}'='44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676'
 and usage#>>'{managed,questionWork,totalMilliseconds}'='120000' and charged_credits is null and max_credits=0 and max_provider_microdollars is null
 from public.workspace_ai_runs where id='f6200000-0000-4000-8000-000000000020'),'160200 immutable question accounting/work stamp follows guarded INSERT');
select pg_temp.q600_check(pg_temp.q600_read('e9c195b3-cc4e-53f1-90e3-92e413111c28')->>'reason'='staging_quota_exhausted'
 and pg_temp.q600_read('e1d9accb-cbed-5d75-8ad7-6f2799f21188')->>'reason'='staging_quota_exhausted','both profiles share exhausted quota');
select pg_temp.q600_reject(pg_temp.q600_payload('f6200000-0000-4000-8000-000000000021'),'twenty-first question cannot acquire another slot');
select pg_temp.q600_check(pg_temp.q600_call('claim','f6200000-0000-4000-8000-000000000020',pg_temp.q600_payload('f6200000-0000-4000-8000-000000000020')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','already admitted twentieth question can start without re-admission');
select pg_temp.q600_call('bind','f6200000-0000-4000-8000-000000000020',pg_temp.q600_payload('f6200000-0000-4000-8000-000000000020')||'{"providerSessionId":"q600-session","rootTurnId":"q600-root","providerRequestId":"req_q600","transport":"accepted"}');
insert into q600_state values('work',pg_temp.q600_question('begin_work')->'work');
select pg_temp.q600_check((select (value->>'remainingMilliseconds')::bigint between 1 and 120000 from q600_state where key='work'),'question starts original cumulative work budget');
insert into q600_state values('question',pg_temp.q600_question('capture',jsonb_build_object('segmentId',(select value->'segmentId' from q600_state where key='work'),
 'providerSessionId','q600-session','rootTurnId','q600-root','callId','q600-call','argumentsText','{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}',
 'argumentsHash',encode(sha256(convert_to('{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}','UTF8')),'hex'),
 'questionnaire','{"title":"Synthetic question","items":[{"name":"direction","prompt":"Which direction?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null},{"value":"second","label":"Second","description":null}],"input":null}]}'::jsonb,'replyPrefix','Synthetic prefix')));
select pg_temp.q600_check((select value->>'state'='ready' and value#>>'{question,state}'='pending' and value#>>'{question,canSubmit}'='true' from q600_state where key='question'),'twentieth admitted question persists and remains answerable');
select pg_temp.q600_check(pg_temp.q600_question('read_work')->>'phase'='waiting','verified durable question pauses active work');
select pg_temp.q600_check(not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations)
 and not exists(select 1 from public.workspace_ai_result_receipts),'question creation adds no member charge/reservation/terminal receipt');
select pg_temp.q600_check(pg_temp.q600_call('cancel','f6200000-0000-4000-8000-000000000020',jsonb_build_object('operationId',gen_random_uuid()))->>'state'='claimed','question turn retains the existing owned Stop claim');
select pg_temp.q600_check(public.manage_workspace_ai_managed_stop('finalize','f6200000-0000-4000-8000-000000000020',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('providerProjectId','proj_question_fixture','providerSessionId','q600-session','rootTurnId','q600-root',
 'providerStatus','completed','providerRequestId','req_q600_stop','observedAt',clock_timestamp(),'providerCompletedAt',null,'usage',null))->>'status'='canceled','applied Stop700 settles a waiting question without output or another slot');
select pg_temp.q600_check(pg_temp.q600_question('read')->'question'->>'canSubmit'='false','whole-turn Stop closes paid question continuation while preserving its draft');
select pg_temp.q600_check((select count(*)=20 and bool_and(charged_credits=0 and max_provider_microdollars is null and provider_cost_state='unconfirmed')
 from public.workspace_ai_runs),'plain and question history retain all twenty nonrefundable unknown-cost slots');
reset role;
select pg_temp.q600_check((select to_jsonb(p)=(select value from q600_old_plain) from public.workspace_ai_staging_managed_policies p where id='e9c195b3-cc4e-53f1-90e3-92e413111c28'),'original plain policy byte-for-byte unchanged');
select pg_temp.q600_check((select starts_at=(select starts_at from public.workspace_ai_staging_managed_policies where id='e9c195b3-cc4e-53f1-90e3-92e413111c28')
 and expires_at=(select expires_at from public.workspace_ai_staging_managed_policies where id='e9c195b3-cc4e-53f1-90e3-92e413111c28') from public.workspace_ai_staging_managed_policies where id='e1d9accb-cbed-5d75-8ad7-6f2799f21188'),'question policy uses exact original window');
select pg_temp.q600_check((select jsonb_agg(to_jsonb(b)) from staging_ai_qualification.budget b)=(select jsonb_agg(value) from q600_old_budget),'old qualification budget never changed');
select pg_temp.q600_check((select md5(prosrc)='b5a0d5d0c98ab706398e3122c60dad46' from pg_proc
 where oid='public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb)'::regprocedure),'Stop700 RPC remains byte-for-byte unchanged');
select count(*) as staging_question_qualification_assertions_passed from q600_assertions;
rollback;
