-- Synthetic native-context fixture. No provider calls or durable changes.
begin;
do $$begin
  if current_database()<>'workspace_sharing_fixture_m1c_native_20261116' then raise exception 'Wrong personal staging fixture'; end if;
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
set local role service_role;
select public.assert_ai(not has_table_privilege('service_role','public.workspace_ai_personal_staging_grants','insert'),'service role cannot create grants');
select public.assert_ai(pg_temp.stage_read()->>'personalProfileHash'=repeat('c',64),'standing grant survives trial expiration');
select public.assert_ai(pg_temp.stage_read('fc000000-0000-4000-8000-000000000001','proj_other')->>'reason'='staging_not_authorized','other project denied');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
select public.assert_ai(public.read_workspace_ai_staging_managed_policy('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','fc000000-0000-4000-8000-000000000001','staging','proj_stage_fixture')->>'reason'='staging_not_authorized','other workspace member denied');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000001"}';
do $$declare
 rid uuid; payload jsonb; result jsonb;
begin
 for i in 1..22 loop
  rid:=gen_random_uuid();
  payload:=pg_temp.stage_payload(rid);
  if i=1 then
   result:=pg_temp.stage_call('reserve',rid,payload||jsonb_build_object('configurationHash',repeat('f',64)));
   perform public.assert_ai(result->>'reason'='staging_not_authorized','unapproved configuration cannot reserve');
  end if;
  result:=pg_temp.stage_call('reserve',rid,payload);
  perform public.assert_ai(result->>'state'='reserved','reserve after expiry, observed spend and daily quota: '||i||' '||result::text);
  perform public.assert_ai(pg_temp.stage_read()->>'reason'='staging_capacity_busy','another active turn is blocked');
  result:=pg_temp.stage_call('claim',rid,payload||'{"kind":"start","providerSessionId":null}');
  perform public.assert_ai(result->>'state'='claimed','claim after expiry and observed spend: '||i||' '||result::text);
  perform pg_temp.stage_call('bind',rid,payload||jsonb_build_object('providerSessionId','stage-'||rid,'rootTurnId','root-'||rid,'providerRequestId','req_stage','transport','accepted'));
  result:=pg_temp.stage_call('result',rid,payload||jsonb_build_object('outcome','succeeded','replyKind','clarify','replyText','Synthetic answer',
   'usage',jsonb_build_object('inputTokens',1000,'cachedInputTokens',0,'outputTokens',0),'observationSequence',1,'providerSessionId','stage-'||rid,'rootTurnId','root-'||rid));
  perform public.assert_ai(result->>'state'='recorded','result: '||result::text);
 end loop;
end $$;
reset role;
select public.assert_ai((select count(*)=22 and bool_and(charged_credits=0) and sum((usage#>>'{managed,accounting,observedHighWaterMicrodollars}')::numeric)>1
 from public.workspace_ai_runs where usage#>>'{managed,accounting,staging,policyId}'='fc000000-0000-4000-8000-000000000001'),'22 terminal turns above original spend threshold with zero member charge');
set local role service_role;
select public.assert_ai(pg_temp.stage_call('reserve','fc100000-0000-4000-8000-000000000003',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000003'))->>'state'='reserved','reserve before revocation');
reset role;
update public.workspace_ai_staging_managed_policies set enabled=false where id='fc000000-0000-4000-8000-000000000001';
set local role service_role;
select public.assert_ai(pg_temp.stage_read()->>'reason'='staging_disabled','kill switch revokes readiness');
select public.assert_ai(pg_temp.stage_call('claim','fc100000-0000-4000-8000-000000000003',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000003')||'{"kind":"start","providerSessionId":null}')->>'state'='denied','kill switch closes already reserved dispatch');
rollback;
