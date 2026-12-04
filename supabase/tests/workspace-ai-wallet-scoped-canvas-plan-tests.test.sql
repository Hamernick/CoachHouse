-- Synthetic native-context fixture. No provider calls or durable changes.
begin;
do $$begin
  if current_database()<>'workspace_sharing_fixture_m1c_native_20261116' then raise exception 'Wrong account plan fixture'; end if;
end $$;
create function pg_temp.stage_read(policy_id uuid default 'fc000000-0000-4000-8000-000000000001',project_id text default 'proj_stage_fixture') returns jsonb language sql as $$
 select public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',policy_id,'staging',project_id) $$;
create function pg_temp.stage_payload(run_id uuid,policy_id uuid default 'fc000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
 select jsonb_build_object('conversationId',run_id,'parentRunId',null,'turn',1,'draftRevision',0,'configurationHash',repeat('c',64),
 'inputHash',encode(sha256(convert_to(run_id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','Internal staging question','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,
 'staging',jsonb_build_object('policyId',policy_id,'environment','staging','providerProjectId','proj_stage_fixture'),
 'tariff',jsonb_build_object('version','fixture','model','gpt-6.1-sol','inputMicrodollarsPerMillion',1000000,
 'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)) $$;
create function pg_temp.stage_call(action text,run_id uuid,payload jsonb) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,run_id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',payload) $$;
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000001"}';

insert into public.workspace_ai_staging_managed_policies (
 id,org_id,actor_ids,provider_project_id,enabled,approval_reference,allowance_microdollars,
 unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
select 'fc000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001',array['00000000-0000-0000-0000-000000000001']::uuid[],
 'proj_stage_fixture',true,'synthetic approval',1,true,true,now()-interval '2 days',now()-interval '1 day',
 jsonb_agg(jsonb_build_object('ledgerReference','synthetic-'||n,'runId','synthetic-'||n,'authorizationId','test',
  'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed'))
 from generate_series(1,5) n;
select public.assert_ai(pg_temp.stage_read()->>'reason'='staging_expired','historical trial still expires');
insert into public.workspace_ai_personal_staging_grants (policy_id,local_profile_hash,approval_reference)
values('fc000000-0000-4000-8000-000000000001',repeat('c',64),'synthetic standing grant');

insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',true)
 on conflict(org_id) do update set enabled=true;
insert into public.ai_credit_lots(id,org_id,operation_key,kind,credits,expires_at) values
 ('a1000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','test-account-plan-grant','adjustment',5000,now()+interval '1 day');
insert into public.workspace_ai_canvas_plan_test_grants(policy_id,lot_id,configuration_hash,max_runs,expires_at) values
 ('fc000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',repeat('a',64),3,now()+interval '1 day');
insert into public.organization_workspace_boards(org_id,state) values('00000000-0000-0000-0000-000000000001',
 '{"workspaceCatalog":{"entries":[{"id":"finance","state":{}},{"id":"operations","state":{}}]}}');
create function pg_temp.plan_payload(rid uuid,canvas text) returns jsonb language sql as $$
 select pg_temp.stage_payload(rid)||jsonb_build_object('configurationHash',repeat('a',64),'conversation',
  jsonb_build_object('prompt','Create a canvas plan','canvasId',canvas,'targetRevision',0))
$$;
create function pg_temp.plan_preview(rid uuid,canvas text, hash text default repeat('a',64)) returns jsonb language sql as $$
 select public.manage_workspace_ai_canvas_plan('claim',rid,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
  jsonb_build_object('canvasId',canvas,'configurationHash',hash))
$$;
set local role service_role;
select public.assert_ai(not has_table_privilege('service_role','public.workspace_ai_canvas_plan_test_grants','insert')
  and not has_table_privilege('service_role','public.workspace_ai_canvas_plan_test_claims','insert'),'grants and durable slots privately owned');
select public.assert_ai(pg_temp.plan_preview(gen_random_uuid(),'finance',repeat('e',64))='false'::jsonb,'different profile denied');
do $$declare rid uuid; name text; payload jsonb; target jsonb; receipt jsonb;
begin
 foreach name in array array['finance','operations'] loop
   rid:=gen_random_uuid(); payload:=pg_temp.plan_payload(rid,name);
   perform public.assert_ai(pg_temp.plan_preview(rid,name)='true'::jsonb,'preview account workspace');
   perform public.assert_ai(pg_temp.stage_call('reserve',rid,payload)->>'state'='reserved','reserve account plan in '||name);
   perform public.assert_ai(pg_temp.stage_call('claim',rid,payload||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','claim account plan in '||name);
   perform public.assert_ai(pg_temp.stage_call('claim',rid,payload||'{"kind":"start","providerSessionId":null}')->>'dispatch'='false','no duplicate dispatch');
   perform pg_temp.stage_call('bind',rid,payload||jsonb_build_object('providerSessionId','sess_'||rid,'rootTurnId','turn_'||rid,'providerRequestId','req_demo','transport','accepted'));
   target:=jsonb_build_object('mode','new_objective','organizationId','00000000-0000-0000-0000-000000000001','canvasId',name,'revision',0);
   receipt:=payload||jsonb_build_object('outcome','succeeded','replyKind','answer','replyText','Test plan',
     'usage',jsonb_build_object('inputTokens',2,'cachedInputTokens',0,'outputTokens',1),'observationSequence',1,'providerSessionId','sess_'||rid,'rootTurnId','turn_'||rid,
     'canvasPlan',jsonb_build_object('responseKind','proposal','runId',rid,'target',target,'summary','Test plan','sources','[]'::jsonb,
       'items',jsonb_build_array(jsonb_build_object('kind','note','referenceId',null,'evidenceIds','[]'::jsonb)),
       'dependencies',jsonb_build_object('version',1,'records','[]'::jsonb,'contextFingerprint',repeat('f',64))));
   perform public.assert_ai(public.manage_workspace_ai_canvas_plan('result',rid,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',receipt)->>'state'='recorded','record actual proposal');
   perform public.assert_ai(public.manage_workspace_ai_canvas_plan('snapshot',rid,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','{}')->'result'=receipt->'canvasPlan','read original plan from source workspace');
 end loop;
end $$;
reset role;
select public.assert_ai((select count(*)=2 and count(distinct canvas_key)=2 from public.workspace_ai_canvas_plan_test_claims),'one durable slot per run across canvases');
update public.workspace_ai_canvas_plan_test_grants set revoked_at=clock_timestamp();
set local role service_role;
select public.assert_ai(pg_temp.plan_preview(gen_random_uuid(),'finance')='false'::jsonb,'revoked');
reset role;
update public.workspace_ai_canvas_plan_test_grants set revoked_at=null,expires_at=now()-interval '1 minute';
set local role service_role;
select public.assert_ai(pg_temp.plan_preview(gen_random_uuid(),'finance')='false'::jsonb,'expired grant');
reset role;
update public.workspace_ai_canvas_plan_test_grants set expires_at=now()+interval '1 day';
set local role service_role;
select public.assert_ai(pg_temp.stage_call('reserve','a2000000-0000-4000-8000-000000000001',
 pg_temp.plan_payload('a2000000-0000-4000-8000-000000000001','finance'))->>'state'='reserved','third slot reserved');
select public.assert_ai(pg_temp.plan_preview(gen_random_uuid(),'finance')='false'::jsonb,'finite limit');
reset role;
insert into public.ai_credit_reservations(run_id,lot_id,credits) values ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',5000);
set local role service_role;
select public.assert_ai(pg_temp.stage_call('claim','a2000000-0000-4000-8000-000000000001',
 pg_temp.plan_payload('a2000000-0000-4000-8000-000000000001','finance')||'{"kind":"start","providerSessionId":null}')->>'state'='denied','wallet depletion stops a reserved provider dispatch');
rollback;
