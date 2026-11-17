-- Run against the owned minimal fixture with the exact captured legacy guard
-- installed, followed by 160500, inside the same rollback-only transaction.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_staging_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-staging-20261115' then
   raise exception 'Wrong managed qualification fixture'; end if;
end $$;
create temporary table qualification_assertions(label text);
grant all on qualification_assertions to service_role;
create temporary table qualification_prior_budget as select to_jsonb(b) value from staging_ai_qualification.budget b;
create temporary table qualification_prior_runs as select id,to_jsonb(r) value from public.workspace_ai_runs r;
create temporary table qualification_prior_policy as select to_jsonb(p) value from public.ai_credit_policy p;
create function pg_temp.qs_check(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Managed qualification assertion: %',label; end if;
 insert into qualification_assertions values(label); end $$;
create function pg_temp.qs_payload(id uuid,policy_id uuid default 'fe000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select jsonb_build_object('conversationId',id,'parentRunId',null,'turn',1,'draftRevision',0,
 'configurationHash',repeat('d',64),'inputHash',encode(sha256(convert_to(id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Synthetic plain qualification','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',policy_id,'environment','staging','providerProjectId','proj_stage_fixture'),
 'tariff','{"version":"managed-plain-chat-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb) $$;
create function pg_temp.qs_call(action text,id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.qs_row(patch jsonb default '{}'::jsonb) returns public.workspace_ai_runs language plpgsql as $$
declare id uuid:=gen_random_uuid(); p jsonb:=pg_temp.qs_payload(id); stage jsonb;
begin
 stage:=p->'staging'||'{"unknownExpenseAccepted":true,"maximumProviderExposureMicrodollars":null}'::jsonb;
 return jsonb_populate_record(null::public.workspace_ai_runs,jsonb_build_object('id',id,
 'org_id','00000000-0000-0000-0000-000000000001','actor_id','00000000-0000-0000-0000-000000000002',
 'request_hash',p->>'inputHash','task','plan','prompt','Synthetic direct guard probe','tariff',p->'tariff',
 'target',jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective',
 'organizationId','00000000-0000-0000-0000-000000000001','userId','00000000-0000-0000-0000-000000000002',
 'canvasId',null,'revision',0,'conversation',jsonb_build_object('id',id,'parentId',null,'turn',1,'draftRevision',0)),
 'max_credits',0,'max_provider_microdollars',null,'status','reserved','provider_cost_state','unconfirmed','provider_microdollars',0,
 'usage',jsonb_build_object('managed',jsonb_build_object('dispatch','{}'::jsonb,'accounting',jsonb_build_object(
 'memberBilling','disabled','estimatedMicrodollars',null,'observedHighWaterMicrodollars',0,'providerCostState','unconfirmed','staging',stage))))||patch);
end $$;
create function pg_temp.qs_insert(patch jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare r public.workspace_ai_runs:=pg_temp.qs_row(patch);
begin
 insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
 status,provider_cost_state,provider_microdollars,usage,charged_credits,settled_at,cancel_requested_at,provider_response_id,proposal)
 values(r.id,r.org_id,r.actor_id,r.request_hash,r.task,r.target,r.prompt,r.tariff,r.max_credits,r.max_provider_microdollars,
 r.status,r.provider_cost_state,r.provider_microdollars,r.usage,r.charged_credits,r.settled_at,r.cancel_requested_at,r.provider_response_id,r.proposal);
 return r.id;
end $$;
create function pg_temp.qs_reject(patch jsonb,label text,code text default '42501') returns void language plpgsql as $$
begin
 begin perform pg_temp.qs_insert(patch); raise exception 'Unexpected accepted qualification probe';
 exception when others then if sqlstate<>code then raise; end if; end;
 perform pg_temp.qs_check(true,label);
end $$;
-- Local synthetic policy authority only. The entire setup and lifecycle roll back.
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,
 approval_reference,allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'fe000000-0000-4000-8000-000000000001',true,'00000000-0000-0000-0000-000000000001',
 array['00000000-0000-0000-0000-000000000002']::uuid[],'proj_stage_fixture','synthetic-qualification-only',5000000,true,true,
 statement_timestamp()-interval '1 minute',statement_timestamp()+interval '23 hours 59 minutes',
 (select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-qualification/'||n,'runId',('fe900000-0000-4000-8000-'||lpad(n::text,12,'0')),
 'authorizationId','synthetic-'||n,'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),
 'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5) n);
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'fe000000-0000-4000-8000-000000000002',true,org_id,actor_ids,provider_project_id,'expired-synthetic-only',allowance_microdollars,
 true,true,statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 hour',retained_evaluation_liabilities
 from public.workspace_ai_staging_managed_policies where id='fe000000-0000-4000-8000-000000000001';
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',false) on conflict do nothing;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.qs_check(current_user='service_role' and not (select rolsuper from pg_roles where rolname=current_user)
 and auth.role()='service_role' and auth.uid() is null,'actual nonsuper service role, no owner-with-JWT substitution');
select pg_temp.qs_check(not has_function_privilege('service_role',(select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='staging_ai_qualification' and p.proname='admit'),'execute'),
 'legacy trigger function remains private');
select pg_temp.qs_check(not has_table_privilege('authenticated','public.workspace_ai_runs','INSERT'),'authenticated callers cannot spoof service context through direct insertion');
select pg_temp.qs_check((select count(*)=5 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and (p.proname,md5(p.prosrc)) in (
 ('capture_workspace_research_messages','530cd0fdc6ac0eaa649ee428fa6f6335'),
 ('guard_deleted_workspace_chat','dbf3cd762577fccd074454def3fe432d'),
 ('guard_workspace_ai_closure','5482ccdde75d7fdbe6a01c0c7da021e4'),
 ('guard_ai_retired_content','dc7ee084c15c32b005801ab1e1fca5f3'),
 ('guard_workspace_research_conversation','257ce872e602b0711aef264b8cb78cc0'))),'all five captured live run guards exact');
select pg_temp.qs_reject('{"max_credits":1}','member credit authorization rejected');
select pg_temp.qs_reject('{"charged_credits":1}','member charge rejected');
select pg_temp.qs_reject('{"max_provider_microdollars":1000}','fake finite exposure rejected');
select pg_temp.qs_reject('{"provider_microdollars":1}','precharged expense rejected');
select pg_temp.qs_reject('{"org_id":"00000000-0000-0000-0000-000000000003"}','wrong organization rejected');
select pg_temp.qs_reject(jsonb_build_object('tariff',jsonb_set((pg_temp.qs_row()).tariff,'{version}','"managed-questionnaire-staging-v1"')),'questions profile rejected');
select pg_temp.qs_reject(jsonb_build_object('tariff',jsonb_set((pg_temp.qs_row()).tariff,'{version}','"managed-native-chat-staging-v1"')),'native profile rejected');
select pg_temp.qs_reject(jsonb_build_object('tariff',jsonb_set((pg_temp.qs_row()).tariff,'{inputMicrodollarsPerMillion}','1')),'changed tariff rejected');
select pg_temp.qs_reject(jsonb_build_object('usage',jsonb_set((pg_temp.qs_row()).usage,'{managed,accounting,staging,environment}','"production"')),'wrong environment rejected');
select pg_temp.qs_reject(jsonb_build_object('usage',jsonb_set((pg_temp.qs_row()).usage,'{managed,accounting,staging,providerProjectId}','"proj_other"')),'wrong project rejected');
select pg_temp.qs_reject(jsonb_build_object('usage',jsonb_set((pg_temp.qs_row()).usage,'{managed,accounting,staging,policyId}','"fe000000-0000-4000-8000-000000000099"')),'unapproved policy rejected');
select pg_temp.qs_reject(jsonb_build_object('usage',jsonb_set((pg_temp.qs_row()).usage,'{managed,accounting,staging,policyId}','"fe000000-0000-4000-8000-000000000002"')),'expired policy rejected at insert guard');
select pg_temp.qs_reject(jsonb_build_object('usage',(pg_temp.qs_row()).usage||'{"extra":true}'),'extra usage rejected');
select pg_temp.qs_reject(jsonb_build_object('usage',jsonb_set((pg_temp.qs_row()).usage,'{managed,accounting,staging,unknownExpenseAccepted}','false')),'missing risk consent rejected');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000003"}';
select pg_temp.qs_reject('{}','spoofed trusted actor rejected');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claims='{"role":"authenticated"}';
select pg_temp.qs_reject('{}','wrong auth role rejected');
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
reset role;
savepoint disabled_policy;
update public.workspace_ai_staging_managed_policies set enabled=false where id='fe000000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.qs_reject('{}','disabled policy rejected');
reset role;
rollback to disabled_policy;
set local role service_role;
-- Full actual-role managed dispatcher/admission/claim/correlation/receipt path.
select pg_temp.qs_check(pg_temp.qs_call('reserve','fe100000-0000-4000-8000-000000000001',pg_temp.qs_payload('fe100000-0000-4000-8000-000000000001'))->>'state'='reserved','actual managed plain admission crosses real legacy trigger');
select pg_temp.qs_check(pg_temp.qs_call('reserve','fe100000-0000-4000-8000-000000000001',pg_temp.qs_payload('fe100000-0000-4000-8000-000000000001'))->>'state'='existing','duplicate admission preserves slot');
select pg_temp.qs_check(pg_temp.qs_call('claim','fe100000-0000-4000-8000-000000000001',pg_temp.qs_payload('fe100000-0000-4000-8000-000000000001')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','actual managed claim, no SDK call');
select pg_temp.qs_call('bind','fe100000-0000-4000-8000-000000000001',pg_temp.qs_payload('fe100000-0000-4000-8000-000000000001')||'{"providerSessionId":"synthetic-qualification-session","rootTurnId":"synthetic-root","providerRequestId":"synthetic-req","transport":"accepted"}');
select pg_temp.qs_check(pg_temp.qs_call('result','fe100000-0000-4000-8000-000000000001',pg_temp.qs_payload('fe100000-0000-4000-8000-000000000001')||'{"outcome":"succeeded","replyKind":"clarify","replyText":"Synthetic response only","usage":null,"observationSequence":1,"providerSessionId":"synthetic-qualification-session","rootTurnId":"synthetic-root"}')->>'state'='recorded','synthetic terminal receipt retained within rollback');
select pg_temp.qs_check((select max_credits=0 and charged_credits=0 and max_provider_microdollars is null and provider_cost_state='unconfirmed'
 from public.workspace_ai_runs where id='fe100000-0000-4000-8000-000000000001'),'unknown liability and zero member cost preserved');
select pg_temp.qs_check(not exists(select 1 from public.ai_credit_reservations where run_id='fe100000-0000-4000-8000-000000000001')
 and not exists(select 1 from public.ai_credit_entries where run_id='fe100000-0000-4000-8000-000000000001'),'no member reservation or charge entry');
reset role;
select pg_temp.qs_check((select jsonb_agg(to_jsonb(b)) from staging_ai_qualification.budget b)
 =(select jsonb_agg(value) from qualification_prior_budget),'new trial never increments or changes old qualification budget');
-- The original bounded qualification still executes its original allowance.
savepoint legacy_valid;
set local role service_role;
select pg_temp.qs_check(pg_temp.qs_insert('{"task":"document","target":{"kind":"plan"},"usage":{},"max_credits":1,"max_provider_microdollars":1000,"provider_cost_state":"pending","provider_microdollars":null}') is not null,'valid legacy bounded qualification still admits');
reset role;
select pg_temp.qs_check((select reserved_calls=1 and reserved_microdollars=1000 from staging_ai_qualification.budget where id),'legacy calls debit only the original budget');
rollback to legacy_valid;
set local role service_role;
select pg_temp.qs_reject('{"task":"document","target":{"kind":"plan"},"usage":{},"max_credits":1,"max_provider_microdollars":null}','original unknown-bound rejection preserved','P0001');
select pg_temp.qs_reject('{"task":"document","target":{"kind":"plan"},"usage":{},"max_credits":1,"max_provider_microdollars":250001}','original finite bound ceiling preserved','P0001');
reset role;
savepoint legacy_disabled;
update staging_ai_qualification.budget set enabled=false where id;
set local role service_role;
select pg_temp.qs_reject('{"task":"document","target":{"kind":"plan"},"usage":{},"max_credits":1,"max_provider_microdollars":1000}','original disabled allowance rejected','P0001');
reset role;
rollback to legacy_disabled;
select pg_temp.qs_check((select count(*)=(select count(*) from qualification_prior_runs) and coalesce(bool_and(to_jsonb(r)=p.value),true)
 from public.workspace_ai_runs r join qualification_prior_runs p using(id)),'preexisting run history preserved');
select pg_temp.qs_check((select to_jsonb(p)=(select value from qualification_prior_policy) from public.ai_credit_policy p),'global AI policy unchanged');
select count(*) as managed_qualification_assertions_passed from qualification_assertions;
rollback;
