-- Run once in P01's combined, marked M1b native fixture. Synthetic wallet/turns
-- roll back; no provider, billing entitlement or external state is changed.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_chat_20261115' or current_setting('coach_house.fixture',true) is distinct from 'm1b-chat-20261115' then
   raise exception 'Wrong combined M1b fixture'; end if;
 if exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.ai_credit_wallets)
   or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
   raise exception 'Expected empty OFF combined fixture'; end if;
end $$;
create temporary table finance_assertions(label text);
create function pg_temp.finance_check(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'M1b finance assertion: %',label; end if; insert into finance_assertions values(label); end $$;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.headers','{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}',true);
create temporary table finance_payload(value jsonb);
insert into finance_payload values(jsonb_build_object('generationEnabled',true,'memberBillingEnabled',false,
 'maximumProviderExposureMicrodollars',1000,'boundEvidence','synthetic-native-proof-only','inputHash',repeat('a',64),'maxCredits',10,'prompt','A synthetic question',
 'tariff',jsonb_build_object('version','fixture','model','fixture','inputMicrodollarsPerMillion',1000000,'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10),
 'target',jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective','userId','00000000-0000-0000-0000-000000000002',
 'organizationId','00000000-0000-0000-0000-000000000001','canvasId',null,'revision',0,
 'conversation',jsonb_build_object('id','fa100000-0000-4000-8000-000000000001','parentId',null,'turn',1,'draftRevision',0))));
create function pg_temp.finance_admit(payload jsonb) returns jsonb language sql as $$
 select public.workspace_ai_managed_chat_admit_locked('fa100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.finance_claim(payload jsonb) returns jsonb language sql as $$
 select public.workspace_ai_managed_chat_claim_locked('fa100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.finance_result(payload jsonb) returns jsonb language sql as $$
 select public.workspace_ai_managed_chat_record_locked('fa100000-0000-4000-8000-000000000001',
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
-- Private helpers cannot be called through a direct service/client RPC.
select pg_temp.finance_check(not has_function_privilege('service_role','public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)','execute')
 and not has_function_privilege('authenticated','public.workspace_ai_managed_chat_record_locked(uuid,uuid,uuid,jsonb)','execute'),'finance helpers private');
select pg_temp.finance_check(pg_temp.finance_admit((select value from finance_payload))->>'reason'='ai_disabled','ordinary production OFF');
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',true);
insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values('00000000-0000-0000-0000-000000000001','m1b-native-fixture','included',100);
update public.ai_credit_policy set enabled=true,org_daily_provider_microdollars=1000000;
select pg_temp.finance_check(pg_temp.finance_admit(jsonb_set((select value from finance_payload),'{maximumProviderExposureMicrodollars}','null'))->>'reason'='provider_exposure_unbounded','NULL provider maximum denied');
select pg_temp.finance_check(not exists(select 1 from public.workspace_ai_runs),'denied admissions leave no run or reservation');
select pg_temp.finance_check(pg_temp.finance_admit((select value from finance_payload))->>'state'='reserved','finite synthetic production reservation');
select pg_temp.finance_check(pg_temp.finance_admit((select value from finance_payload))->>'state'='existing','reservation duplicate never redispatches');
select pg_temp.finance_check((select coalesce(sum(r.credits),0)=10 from public.ai_credit_reservations r join public.workspace_ai_runs a on a.id=r.run_id
 where r.run_id='fa100000-0000-4000-8000-000000000001' and a.settled_at is null),'member reservation holds ten credits before terminal receipt');
select pg_temp.finance_check(pg_temp.finance_claim(jsonb_build_object('kind','start','providerSessionId',null,'inputHash',repeat('a',64)))->>'state'='claimed','one input claim');
select pg_temp.finance_check(pg_temp.finance_claim(jsonb_build_object('kind','start','providerSessionId',null,'inputHash',repeat('a',64)))->>'state'='existing','lost claim receipt cannot retry input');
-- Simulate P01's authorized binding/proposal writes in the SAME transaction.
update public.workspace_ai_runs set provider_response_id='finance-session',proposal='{"kind":"answer","summary":"What is your goal?"}',
 usage=jsonb_set(usage,'{managed,binding}',jsonb_build_object('rootTurnId','finance-root')) where id='fa100000-0000-4000-8000-000000000001';
create temporary table terminal_payload(value jsonb);
insert into terminal_payload values(jsonb_build_object('outcome','succeeded','replyKind','clarify','replyText','What is your goal?','providerSessionId','finance-session','rootTurnId','finance-root','observationSequence',1,'usage',null));
select pg_temp.finance_check(pg_temp.finance_result((select value from terminal_payload))->>'memberBilling'='disabled','clarification terminal retains disabled billing');
select pg_temp.finance_check((select charged_credits=0 and settled_at is not null and provider_cost_state='unconfirmed'
 and usage->'managed'->'accounting'->'estimatedMicrodollars'='null'::jsonb from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001'),'NULL usage never zero provider expense');
select pg_temp.finance_check(public.workspace_ai_provider_exposure(null)=1000,'member completion preserves full conservative provider bound');
select pg_temp.finance_check((select coalesce(sum(r.credits),0)=0 from public.ai_credit_reservations r join public.workspace_ai_runs a on a.id=r.run_id
 where r.run_id='fa100000-0000-4000-8000-000000000001' and a.settled_at is null)
 and (select sum(credits)=10 from public.ai_credit_reservations where run_id='fa100000-0000-4000-8000-000000000001')
 and not exists(select 1 from public.ai_credit_entries where run_id='fa100000-0000-4000-8000-000000000001'),
 'terminal disabled billing releases all ten reserved member credits without spend or deleting immutable allocations');
select pg_temp.finance_result((select value from terminal_payload));
select pg_temp.finance_check((select count(*)=1 from public.workspace_ai_result_receipts),'one immutable terminal receipt');
-- Numeric repair does not require prior raw text, cannot republish, and retains
-- high-water even when a newer provider estimate decreases.
select pg_temp.finance_result(jsonb_build_object('operation','usage','providerSessionId','finance-session','rootTurnId','finance-root','observationSequence',2,
 'usage',jsonb_build_object('inputTokens',100,'cachedInputTokens',null,'outputTokens',null)));
select pg_temp.finance_result(jsonb_build_object('operation','usage','providerSessionId','finance-session','rootTurnId','finance-root','observationSequence',3,
 'usage',jsonb_build_object('inputTokens',100,'cachedInputTokens',0,'outputTokens',10)));
select pg_temp.finance_result(jsonb_build_object('operation','usage','providerSessionId','finance-session','rootTurnId','finance-root','observationSequence',4,
 'usage',jsonb_build_object('inputTokens',10,'cachedInputTokens',0,'outputTokens',1)));
select pg_temp.finance_check((select provider_microdollars=120 and (usage->'managed'->'accounting'->>'estimatedMicrodollars')::integer=12
 and charged_credits=0 and provider_cost_state='unconfirmed' from public.workspace_ai_runs where id='fa100000-0000-4000-8000-000000000001'),'revised estimate replaces and high-water remains');
select pg_temp.finance_check(not exists(select 1 from public.ai_credit_entries),'no member charges or wallet grants');
-- Managed pending/unknown expense must survive legacy recovery. An unrelated
-- expired legacy reservation still follows the original ordinary branch.
update public.workspace_ai_runs set created_at=now()-interval '40 days' where id='fa100000-0000-4000-8000-000000000001';
create temporary table managed_image as select to_jsonb(r) value from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001';
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,created_at)
 values('fa200000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('b',64),'document','{}','legacy fixture','{}',1,1,now()-interval '40 days');
select pg_temp.finance_check(public.recover_workspace_ai_runs(null)=1,'legacy recovery still handles ordinary expired reservation');
select pg_temp.finance_check((select to_jsonb(r)=(select value from managed_image) from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'),'legacy recovery leaves managed financial state unchanged');
select pg_temp.finance_check((select status='failed' and charged_credits=0 and settled_at is not null from public.workspace_ai_runs where id='fa200000-0000-4000-8000-000000000002'),'ordinary recovery outcome preserved');
update public.ai_credit_policy set enabled=false;
create temporary table terminal_image as select to_jsonb(r) value from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001';
select pg_temp.finance_check(pg_temp.finance_claim('{"kind":"cancel","operationId":"fa300000-0000-4000-8000-000000000003"}')->>'state'='existing','terminal stop is an idempotent no-dispatch result under global OFF');
select pg_temp.finance_check(pg_temp.finance_claim('{"kind":"cancel","operationId":"fa300000-0000-4000-8000-000000000003"}')->>'state'='existing','duplicate stop cannot redispatch');
select pg_temp.finance_check((select to_jsonb(r)=(select value from terminal_image) from public.workspace_ai_runs r where id='fa100000-0000-4000-8000-000000000001'),'terminal stop preserves entire completed row');
select count(*) as managed_finance_assertions_passed from finance_assertions;
rollback;
