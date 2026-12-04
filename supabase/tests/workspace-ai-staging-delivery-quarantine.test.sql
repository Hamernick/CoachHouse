-- Synthetic native-context fixture. No provider calls or durable changes.
begin;
do $$begin
  if current_database()<>'workspace_sharing_fixture_m1c_native_20261116' then raise exception 'Wrong delivery quarantine fixture'; end if;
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

create function pg_temp.start_run(run_id uuid) returns void language plpgsql as $$
begin
  perform public.assert_ai(pg_temp.stage_call('reserve',run_id,pg_temp.stage_payload(run_id))->>'state'='reserved','reserve');
  perform public.assert_ai(pg_temp.stage_call('claim',run_id,pg_temp.stage_payload(run_id)||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','claim');
end $$;
create function pg_temp.quarantine(run_id uuid, project_id text default 'proj_stage_fixture') returns jsonb language sql as $$
  select public.quarantine_workspace_ai_staging_delivery(run_id,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',project_id)
$$;
select public.assert_ai(not has_table_privilege('service_role','public.workspace_ai_staging_delivery_quarantines','insert')
  and not has_function_privilege('authenticated','public.quarantine_workspace_ai_staging_delivery(uuid,uuid,uuid,text)','execute'),'no direct marker or member RPC writes');
select pg_temp.start_run('fc100000-0000-4000-8000-000000000001');
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
  '{"providerSessionId":null,"rootTurnId":null,"providerRequestId":"req_old","transport":"unknown"}');
select public.assert_ai(pg_temp.quarantine('fc100000-0000-4000-8000-000000000001')->>'state'='unchanged'
  and pg_temp.stage_read()->>'reason'='staging_capacity_busy','fresh ambiguous run holds slot');
reset role;
-- Age the trusted dispatch claim in this rolled-back fixture.
update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,dispatch,input,claimedAt}',to_jsonb(now()-interval '3 minutes'))
where id='fc100000-0000-4000-8000-000000000001';
set local role service_role;
select public.assert_ai(pg_temp.quarantine('fc100000-0000-4000-8000-000000000001','proj_wrong')->>'state'='unchanged','wrong project has no authority');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
do $$begin
  perform pg_temp.quarantine('fc100000-0000-4000-8000-000000000001');
  raise exception 'Cross-actor recovery succeeded';
exception when insufficient_privilege then null; end $$;
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000001"}';
select public.assert_ai(pg_temp.stage_read()->>'state'='ready','ordinary read can preview a single recovery');
reset role;
select public.assert_ai(not exists(select from public.workspace_ai_staging_delivery_quarantines),'readiness is read only');
set local role service_role;
select pg_temp.start_run('fc100000-0000-4000-8000-000000000002');
select public.assert_ai(pg_temp.quarantine('fc100000-0000-4000-8000-000000000001')->>'state'='quarantined','exact recovery idempotent');
select public.assert_ai(pg_temp.stage_read()->>'reason'='staging_capacity_busy','new active run owns slot');
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000002',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002')||
  '{"providerSessionId":null,"rootTurnId":null,"providerRequestId":"req_new","transport":"unknown"}');
reset role;
update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,dispatch,input,claimedAt}',to_jsonb(now()-interval '3 minutes'))
where id='fc100000-0000-4000-8000-000000000002';
select public.assert_ai((select count(*)=1 from public.workspace_ai_staging_delivery_quarantines),'one marker');
select public.assert_ai((select charged_credits is null and max_credits=0 and max_provider_microdollars is null and settled_at is null
  and provider_cost_state='unconfirmed' and status='running' and usage#>>'{managed,binding,receipts,input,providerRequestId}'='req_old'
  from public.workspace_ai_runs where id='fc100000-0000-4000-8000-000000000001'),'uncertainty, receipt and accounting unchanged');
set local role service_role;
select public.assert_ai(pg_temp.quarantine('fc100000-0000-4000-8000-000000000002')->>'state'='unchanged'
  and pg_temp.stage_read()->>'reason'='staging_capacity_busy','second unknown cannot release another slot');
select pg_temp.stage_call('bind','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
  '{"providerSessionId":"sess_original","rootTurnId":"turn_original","providerRequestId":"req_old","transport":"accepted"}');
select public.assert_ai(pg_temp.stage_read()->>'reason'='staging_capacity_busy','late session binding preserves newer lock');
do $$declare result jsonb;
begin
  for i in 1..2 loop
    result:=pg_temp.stage_call('result','fc100000-0000-4000-8000-000000000001',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000001')||
      '{"outcome":"succeeded","replyKind":"clarify","replyText":"Late reply","usage":{"inputTokens":1000,"cachedInputTokens":0,"outputTokens":0},"observationSequence":1,"providerSessionId":"sess_original","rootTurnId":"turn_original"}');
    perform public.assert_ai(result->>'state' in ('recorded','existing'),'late terminal result is replayable');
  end loop;
end $$;
reset role;
select public.assert_ai((select count(*)=1 from public.workspace_ai_result_receipts where run_id='fc100000-0000-4000-8000-000000000001')
  and (select status='succeeded' and charged_credits=0 and settled_at is not null from public.workspace_ai_runs where id='fc100000-0000-4000-8000-000000000001'),
  'late result settled original exactly once');
set local role service_role;
select public.assert_ai(pg_temp.quarantine('fc100000-0000-4000-8000-000000000002')->>'state'='quarantined','next exact recovery after prior completion');
select public.assert_ai(pg_temp.stage_call('claim','fc100000-0000-4000-8000-000000000002',pg_temp.stage_payload('fc100000-0000-4000-8000-000000000002')||
  '{"kind":"start","providerSessionId":null}')->>'dispatch'='false','old claim never redispatches');
rollback;
