-- Assigned native fixture only; synthetic prerequisites and every policy/run roll back.
begin;
set local timezone='UTC';
do $$begin
 if current_database()<>'workspace_sharing_fixture_m1c_native_20261116'
 or current_setting('coach_house.fixture',true) is distinct from 'm1c-native-20261116'
 or exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.workspace_ai_staging_managed_policies)
 or exists(select 1 from public.ai_credit_policy where enabled or managed_evaluation_authorization is not null) then
  raise exception 'Wrong/nonempty native fixture';end if;
end $$;
create temporary table native_assertions(label text);
create temporary table native_state(key text primary key,value jsonb);
grant all on native_assertions,native_state to service_role;
grant insert on native_assertions to authenticated;
create function pg_temp.ncheck(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Native assertion: %',label;end if;
 insert into native_assertions values(label);
end $$;
create function pg_temp.keep(key text,value jsonb) returns void language sql as $$
 insert into native_state values(key,value) on conflict(key) do update set value=excluded.value $$;
create function pg_temp.get(key text) returns jsonb language sql as $$select value from native_state where native_state.key=get.key$$;
create function pg_temp.call(action text,run_id uuid,payload jsonb) returns jsonb language plpgsql as $$begin
 return public.manage_workspace_ai_conversation(action,run_id,'a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002',payload);
 exception when others then return jsonb_build_object('state','error','code',sqlstate);
end $$;
create function pg_temp.qcall(action text,payload jsonb default '{}') returns jsonb language plpgsql as $$begin
 return public.manage_workspace_ai_managed_question(action,'b6200000-0000-4000-8000-000000000002','a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002',
 jsonb_build_object('configurationHash',repeat('f',64),'questionsEnabled',true)||payload);
 exception when others then return jsonb_build_object('state','error','code',sqlstate);
end $$;
create function pg_temp.stage(policy_id uuid default 'c6200000-0000-4000-8000-000000000002') returns jsonb language sql as $$
 select jsonb_build_object('policyId',policy_id,'environment','staging','providerProjectId','proj_native_synthetic') $$;
create function pg_temp.source_payload(policy_id uuid default 'c6200000-0000-4000-8000-000000000002') returns jsonb language sql as $$
 select pg_temp.stage(policy_id)||jsonb_build_object('configurationHash',repeat('f',64),'nativeContextProfileHash',repeat('f',64),'canvasId',null,'sourceId','document:native-guide') $$;
create function pg_temp.base_payload(run_id uuid,parent_id uuid default null) returns jsonb language sql as $$
 select jsonb_build_object('conversationId',case when parent_id is null then run_id else 'b6200000-0000-4000-8000-000000000001'::uuid end,
 'parentRunId',parent_id,'turn',case when parent_id is null then 1 else 2 end,'draftRevision',0,'configurationHash',repeat('f',64),
 'inputHash',encode(sha256(convert_to(run_id::text,'UTF8')),'hex'),'accessRevision',repeat('b',64),'questionProfileHash',repeat('f',64),
 'conversation',jsonb_build_object('prompt','Which room hosts the board workshop?','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',null,'boundEvidence',null,'maxCredits',0,'staging',pg_temp.stage(),
 'tariff',jsonb_build_object('version','fixture','model','gpt-6.1-sol','inputMicrodollarsPerMillion',1000000,'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)) $$;
-- Metadata-only synthetic server fixture; actual port/SDK byte derivation is a separate wire proof.
create function pg_temp.native_metadata(snapshot jsonb) returns jsonb language sql as $$
 with passage_length as (select length(regexp_replace(snapshot#>>'{section,content}','<[^>]+>','','g')) as count)
 select jsonb_build_object('profileHash',repeat('f',64),'sourceId','document:native-guide','sourceVersion',snapshot->'sourceVersion','snapshotVersion',snapshot->'snapshotVersion',
 'disclosureHash',repeat('e',64),'dependencies',jsonb_build_object('version',1,'contextFingerprint',repeat('c',64),'records',jsonb_build_array(jsonb_build_object('id','document:native-guide','kind','document','fingerprint',repeat('d',64)))),
 'sources',jsonb_build_array(jsonb_build_object('id','document:native-guide','kind','workspace','title',snapshot#>>'{section,title}','href','/workspace/roadmap/native-guide?returnTo=%2Fworkspace%3Fdrawer%3Ddocuments',
 'revision',snapshot#>'{section,lastUpdated}','checkedAt','2026-11-16T00:00:00.000Z','evidence',jsonb_build_object('version',1,'coverage','complete','scope','record','checkedAt','2026-11-16T00:00:00.000Z','readAt','2026-11-16T00:00:00.000Z','characters',count,
 'textCoverage',jsonb_build_object('availableCharacters',count,'totalCharacters',count,'ranges',jsonb_build_array(jsonb_build_object('start',0,'end',count)),'complete',true),
 'location',jsonb_build_object('kind','reader_text','start',0,'end',count))))) from passage_length $$;
create function pg_temp.financial() returns jsonb language sql as $$
 select jsonb_build_object('settled',settled_at,'charged',charged_credits,'maxCredits',max_credits,'maxProvider',max_provider_microdollars,
 'accounting',usage->'managed'->'accounting','runs',(select count(*) from public.workspace_ai_runs),
 'receipts',(select count(*) from public.workspace_ai_result_receipts),'reservations',(select count(*) from public.ai_credit_reservations),'entries',(select count(*) from public.ai_credit_entries))
 from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000002' $$;
-- Owner sets synthetic prerequisites only. All application commands below switch
-- to the ACTUAL nonsuperuser service role; owner+JWT claims is not this evidence.
insert into auth.users(id) values('a6200000-0000-4000-8000-000000000001'),('a6200000-0000-4000-8000-000000000002'),('a6200000-0000-4000-8000-000000000003');
insert into public.profiles(id) select id from auth.users where id in('a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002','a6200000-0000-4000-8000-000000000003');
insert into public.organizations(user_id,profile) values('a6200000-0000-4000-8000-000000000001',
 '{"roadmap":{"sections":[{"id":"native-guide","title":"Board handbook","slug":"native-guide","content":"<p>The board workshop meets in the Cedar Room.</p>","lastUpdated":null,"documentSource":"editor"}]}}');
insert into public.ai_credit_wallets(org_id) values('a6200000-0000-4000-8000-000000000001');
insert into public.organization_memberships(org_id,member_id,role) values('a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002','staff');
insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
 values('a6200000-0000-4000-8000-000000000001','sub_native_synthetic','cus_native_synthetic','active','{"plan_tier":"organization"}');
insert into public.organization_projects values('d6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000001');
insert into public.project_asset_folders values('d6200000-0000-4000-8000-000000000001','d6200000-0000-4000-8000-000000000002','restricted','a6200000-0000-4000-8000-000000000001',null);
insert into public.project_asset_folder_grants select 'd6200000-0000-4000-8000-000000000001','d6200000-0000-4000-8000-000000000002',member_id,'view',created_at from public.organization_memberships where org_id='a6200000-0000-4000-8000-000000000001';
insert into public.core_document_folder_authorities values('a6200000-0000-4000-8000-000000000001','native-guide','d6200000-0000-4000-8000-000000000001','d6200000-0000-4000-8000-000000000002');
insert into public.organization_workspace_boards values('a6200000-0000-4000-8000-000000000001','{"workspaceCatalog":{"version":1,"entries":[{"id":"d6200000-0000-4000-8000-000000000003"}]}}');
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values('a6200000-0000-4000-8000-000000000001','default',false),('a6200000-0000-4000-8000-000000000001','d6200000-0000-4000-8000-000000000003',true);
insert into public.workspace_source_audience_members select org_id,'default',member_id,created_at,'view' from public.organization_memberships where org_id='a6200000-0000-4000-8000-000000000001';
insert into public.project_folder_workspace_grants values('d6200000-0000-4000-8000-000000000001','d6200000-0000-4000-8000-000000000002','a6200000-0000-4000-8000-000000000001','default','view');
insert into public.workspace_ai_staging_managed_policies(id,org_id,actor_ids,provider_project_id,question_profile_hash,retained_evaluation_liabilities)
 values('c6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000001',array['a6200000-0000-4000-8000-000000000002']::uuid[],'proj_native_synthetic',repeat('f',64),
 (select jsonb_agg(jsonb_build_object('ledgerReference','synthetic-native/'||n,'runId','ee000000-0000-4000-8000-'||lpad(n::text,12,'0'),'authorizationId','synthetic-native-'||n,
 'configurationHash',repeat('a',64),'wholeRowSha256',repeat('b',64),'maximumProviderExposureMicrodollars',null,'providerCostState','unconfirmed')) from generate_series(1,5)n));
do $$begin begin
 update public.workspace_ai_staging_managed_policies set native_context_profile_hash=repeat('f',64),native_context_processing_approval='not-a-new-approval';
 raise exception 'Expected native immutable policy';exception when raise_exception then if sqlerrm not like 'Native processing approval requires%' then raise;end if;end;
end $$;
select pg_temp.ncheck((select native_context_profile_hash is null from public.workspace_ai_staging_managed_policies),'old question policy cannot silently become native');
update public.workspace_ai_staging_managed_policies set enabled=true,approval_reference='SYNTHETIC-LOCAL-ONLY',allowance_microdollars=1000000,unknown_expense_accepted=true,
 potential_concurrent_expense_accepted=true,starts_at=clock_timestamp()-interval '1 minute',expires_at=clock_timestamp()+interval '23 hours';
insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,question_profile_hash,native_context_profile_hash,native_context_processing_approval,
 approval_reference,allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
 select 'c6200000-0000-4000-8000-000000000002',true,org_id,actor_ids,provider_project_id,question_profile_hash,repeat('f',64),'SYNTHETIC-NATIVE-DATA-ONLY',
 approval_reference,allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities from public.workspace_ai_staging_managed_policies;
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"a6200000-0000-4000-8000-000000000002"}';
set local role authenticated;
select pg_temp.ncheck(pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload())->>'code'='42501','actual browser role cannot call service-only native RPC despite spoofed claims');
reset role;
set local role service_role;
do $$begin if current_user<>'service_role' or (select rolsuper from pg_roles where rolname=current_user) then raise exception 'Actual nonsuper service role required';end if;end$$;
select pg_temp.ncheck(not has_function_privilege('service_role','public.workspace_ai_managed_native_source_locked(uuid,uuid,text,text)','EXECUTE'),'private source helper cannot be called directly by elevated app role');
select pg_temp.ncheck(not has_function_privilege('authenticated','public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)','EXECUTE'),'native wrapper retains service-only ACL');
select pg_temp.ncheck(not (public.read_workspace_ai_staging_managed_policy('a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002','c6200000-0000-4000-8000-000000000001','staging','proj_native_synthetic')?'nativeContextProfileHash'),'old question readiness has exact old shape');
select pg_temp.ncheck(public.read_workspace_ai_staging_managed_policy('a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002','c6200000-0000-4000-8000-000000000002','staging','proj_native_synthetic')->>'nativeContextProfileHash'=repeat('f',64),'readiness exposes only actual native profile with explicit processing approval');
select pg_temp.ncheck(pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload('c6200000-0000-4000-8000-000000000001'))->>'reason'='admission_closed','question approval is not native data permission');
select pg_temp.ncheck(pg_temp.call('native_ready','b6200000-0000-4000-8000-000000000001',pg_temp.base_payload('b6200000-0000-4000-8000-000000000001')||jsonb_build_object('staging',pg_temp.stage('c6200000-0000-4000-8000-000000000001')))->>'reason'='staging_not_authorized','zero-source profile cannot borrow a question-only policy');
select pg_temp.ncheck(pg_temp.call('native_ready','b6200000-0000-4000-8000-000000000001',pg_temp.base_payload('b6200000-0000-4000-8000-000000000001')||jsonb_build_object('configurationHash',repeat('0',64)))->>'reason'='staging_not_authorized','zero-source profile requires the exact approved compiled hash');
select pg_temp.keep('source',pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload()));
select pg_temp.ncheck(pg_temp.get('source')->>'state'='native_source' and pg_temp.get('source')->>'sourceVersion'~'^[a-f0-9]{64}$'
 and pg_temp.get('source')->>'snapshotVersion'~'^[a-f0-9]{64}$' and pg_temp.get('source')->'section'->'lastUpdated'='null'::jsonb,'nullable display label has independent authoritative source and CAS versions');
set local timezone='America/Los_Angeles';
select pg_temp.ncheck(pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload())->'snapshotVersion'=pg_temp.get('source')->'snapshotVersion','native snapshot CAS is independent of session timezone');
set local timezone='UTC';
select pg_temp.ncheck(pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload()||'{"canvasId":"d6200000-0000-4000-8000-000000000003"}')->>'code'='42501','source access does not grant private canvas context');
select pg_temp.ncheck(not exists(select 1 from public.workspace_ai_runs),'source preparation and denial do not reserve or consume a run');
select pg_temp.keep('native',pg_temp.native_metadata(pg_temp.get('source')));
select pg_temp.ncheck(pg_temp.call('reserve','b6200000-0000-4000-8000-000000000001',pg_temp.base_payload('b6200000-0000-4000-8000-000000000001')||jsonb_build_object('nativeContext',pg_temp.get('native')||jsonb_build_object('snapshotVersion',repeat('0',64))))->>'code'='40001','stale authoritative snapshot denied before reservation');
select pg_temp.ncheck(not exists(select 1 from public.workspace_ai_runs),'stale native CAS creates no financial history');
select pg_temp.keep('selectedCedar',pg_temp.get('source'));
select pg_temp.keep('selectedCedarMetadata',pg_temp.get('native'));
select pg_temp.ncheck(pg_temp.get('selectedCedar')#>>'{section,content}'='<p>The board workshop meets in the Cedar Room.</p>',
 'old fact came from the selected canonical body');
reset role;
-- An owner edit lands after selection and before the service attempts admission.
update public.organizations
 set profile=jsonb_set(jsonb_set(profile,'{roadmap,sections,0,content}',to_jsonb('<p>The board workshop meets in the Juniper Room.</p>'::text)),
   '{roadmap,sections,0,lastUpdated}',to_jsonb('2026-11-16T01:00:00.000Z'::text)),updated_at=clock_timestamp()
 where user_id='a6200000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.ncheck(pg_temp.call('reserve','b6200000-0000-4000-8000-000000000001',
 pg_temp.base_payload('b6200000-0000-4000-8000-000000000001')||jsonb_build_object('nativeContext',pg_temp.get('selectedCedarMetadata')))->>'code'='40001',
 'authentic older source binding cannot reserve after the owner changes the body');
select pg_temp.ncheck(not exists(select 1 from public.workspace_ai_runs),'denial after a real revision change leaves no dispatchable run');
select pg_temp.keep('source',pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload()));
select pg_temp.ncheck(pg_temp.get('source')->>'state'='native_source'
 and pg_temp.get('source')#>>'{section,title}'=pg_temp.get('selectedCedar')#>>'{section,title}'
 and pg_temp.get('source')#>>'{section,content}'='<p>The board workshop meets in the Juniper Room.</p>'
 and pg_temp.get('source')#>>'{section,lastUpdated}'='2026-11-16T01:00:00.000Z'
 and pg_temp.get('source')->'sourceVersion'<>pg_temp.get('selectedCedar')->'sourceVersion'
 and pg_temp.get('source')->'snapshotVersion'<>pg_temp.get('selectedCedar')->'snapshotVersion',
 'fresh selection with unchanged title resolves only the current exact passage and updated authority');
select pg_temp.keep('native',pg_temp.native_metadata(pg_temp.get('source')));
reset role;
select pg_temp.ncheck(not public.workspace_ai_managed_native_metadata_valid(jsonb_set(pg_temp.get('native'),'{dependencies,contextFingerprint}',to_jsonb(repeat('1',64)::numeric))),'numeric context fingerprint is not a native metadata hash string');
select pg_temp.ncheck(not public.workspace_ai_managed_native_metadata_valid(jsonb_set(pg_temp.get('native'),'{dependencies,records,0,fingerprint}',to_jsonb(repeat('1',64)::numeric))),'numeric record fingerprint is not a native metadata hash string');
do $$declare unavailable jsonb; plain jsonb; no_source boolean; begin
 begin
  delete from public.project_folder_workspace_grants
   where folder_id='d6200000-0000-4000-8000-000000000002' and canvas_id='default';
  set local role service_role;
  unavailable:=pg_temp.call('native_source','b6200000-0000-4000-8000-000000000004',pg_temp.source_payload());
  plain:=pg_temp.call('reserve','b6200000-0000-4000-8000-000000000004',pg_temp.base_payload('b6200000-0000-4000-8000-000000000004'));
  select usage#>'{managed,binding,nativeContext}' is null into no_source
   from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000004';
  raise exception 'Rollback alternate plain reserve before quota fixture' using errcode='PZ005';
 exception when sqlstate 'PZ005' then null;end;
 perform pg_temp.ncheck(unavailable='{"state":"error","code":"42501"}'::jsonb and plain->>'state'='reserved' and no_source,
  'a separate ordinary chat can still reserve without disclosing the unavailable source');
end $$;
set local role service_role;
-- Inert terminal synthetic prerequisites: root19, source-bearing child20.
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,status,provider_cost_state,provider_microdollars,charged_credits,settled_at,usage)
 select ('e6200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002',repeat('a',64),'plan',
 jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective','organizationId','a6200000-0000-4000-8000-000000000001','userId','a6200000-0000-4000-8000-000000000002','canvasId',null,'revision',0,
 'conversation',jsonb_build_object('id','e6200000-0000-4000-8000-'||lpad(n::text,12,'0'),'parentId',null,'turn',1,'draftRevision',0)),
 'Synthetic quota prerequisite',pg_temp.base_payload('b6200000-0000-4000-8000-000000000001')->'tariff',0,null,'canceled','unconfirmed',0,0,clock_timestamp(),
 jsonb_build_object('managed',jsonb_build_object('accounting',jsonb_build_object('memberBilling','zero','observedHighWaterMicrodollars',0,
 'staging',pg_temp.stage()||'{"unknownExpenseAccepted":true,"maximumProviderExposureMicrodollars":null}'::jsonb)) ) from generate_series(1,18)n;
set local role service_role;
select pg_temp.keep('rootPayload',pg_temp.base_payload('b6200000-0000-4000-8000-000000000001'));
select pg_temp.keep('emptyReady',pg_temp.call('native_ready','b6200000-0000-4000-8000-000000000001',pg_temp.get('rootPayload')));
select pg_temp.ncheck(pg_temp.get('emptyReady')->>'state'='native_ready' and pg_temp.get('emptyReady')->>'nativeContextProfileHash'=repeat('f',64) and not pg_temp.get('emptyReady')?'nativeContext','approved zero-source native capability needs no data disclosure');
select pg_temp.ncheck(pg_temp.call('reserve','b6200000-0000-4000-8000-000000000001',pg_temp.get('rootPayload'))->>'state'='reserved','zero-source native root reserves under actual approved profile');
select pg_temp.ncheck((select usage->'managed'->'binding'->>'nativeContextProfileHash'=repeat('f',64) and usage->'managed'->'binding'->'nativeContext' is null
 and usage->'managed'->'accounting'->>'nativeContextProfileHash'=repeat('f',64) from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000001'),'empty root durably binds capability, not a fake source');
select pg_temp.ncheck(pg_temp.call('claim','b6200000-0000-4000-8000-000000000001',pg_temp.get('rootPayload')||'{"kind":"start","providerSessionId":null}')->>'state'='claimed','empty root retains existing sole dispatch claim');
select pg_temp.call('bind','b6200000-0000-4000-8000-000000000001',pg_temp.get('rootPayload')||'{"providerSessionId":"native-session","rootTurnId":"native-root-1","providerRequestId":null,"transport":"accepted"}');
select pg_temp.ncheck(pg_temp.call('result','b6200000-0000-4000-8000-000000000001',pg_temp.get('rootPayload')||'{"outcome":"succeeded","replyKind":"answer","replyText":"Synthetic plain answer","usage":null,"observationSequence":1,"providerSessionId":"native-session","rootTurnId":"native-root-1"}')->>'state'='recorded','empty capability root publishes ordinary bounded answer');
select pg_temp.ncheck(pg_temp.call('snapshot','b6200000-0000-4000-8000-000000000001','{}')->'result'->'sources'='[]'::jsonb,'empty native capability invents no source provenance');
select pg_temp.keep('childPayload',pg_temp.base_payload('b6200000-0000-4000-8000-000000000002','b6200000-0000-4000-8000-000000000001')||jsonb_build_object('nativeContext',pg_temp.get('native')));
select pg_temp.ncheck(pg_temp.call('reserve','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload'))->>'state'='reserved','first real source can join same native-capability conversation at turn20');
select pg_temp.ncheck((select usage->'managed'->'binding'->'nativeContext'=pg_temp.get('native') and settled_at is null and charged_credits is null and max_credits=0 and max_provider_microdollars is null
 from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000002'),'source metadata is durable before SDK and keeps member zero/expense unknown');
select pg_temp.keep('financial',pg_temp.financial());
select pg_temp.ncheck(pg_temp.call('reserve','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload'))->>'state'='existing','native reservation replay remains no-dispatch existing');
select pg_temp.ncheck(pg_temp.financial()=pg_temp.get('financial'),'native replay changes no run/receipt/reservation/credits');
select pg_temp.ncheck(pg_temp.call('claim','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload')||'{"kind":"continue","providerSessionId":"native-session"}')->>'state'='claimed','source-bearing child uses existing continuation claim');
select pg_temp.call('bind','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload')||'{"providerSessionId":"native-session","rootTurnId":"native-root-2","providerRequestId":null,"transport":"accepted"}');
select pg_temp.ncheck(pg_temp.call('read','b6200000-0000-4000-8000-000000000002','{}')->'nativeContext'=pg_temp.get('native'),'private authority recovers complete immutable source metadata');
do $$declare published jsonb; continuation jsonb; authorized jsonb; denied jsonb; continuation_absent boolean; begin
 begin
  if pg_temp.call('result','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload')||'{"outcome":"succeeded","replyKind":"answer","replyText":"The board workshop meets in the Juniper Room.","usage":null,"observationSequence":1,"providerSessionId":"native-session","rootTurnId":"native-root-2"}')->>'state' is distinct from 'recorded' then
   raise exception 'Native success publication failed';end if;
  published:=pg_temp.call('snapshot','b6200000-0000-4000-8000-000000000002','{}');
  if published->'result'->'sources' is distinct from pg_temp.get('native')->'sources'
   or published->'result'->'dependencies' is distinct from pg_temp.get('native')->'dependencies' then raise exception 'Native provenance was lost';end if;
  continuation:=pg_temp.base_payload('b6200000-0000-4000-8000-000000000003','b6200000-0000-4000-8000-000000000002')
   ||jsonb_build_object('turn',3,'nativeContext',pg_temp.get('native'),'inheritNativeContext',true);
  authorized:=pg_temp.call('native_ready','b6200000-0000-4000-8000-000000000003',continuation);
  reset role;
  delete from public.project_folder_workspace_grants
   where folder_id='d6200000-0000-4000-8000-000000000002' and canvas_id='default';
  set local role service_role;
  denied:=jsonb_build_object(
   'source',pg_temp.call('native_source','b6200000-0000-4000-8000-000000000003',pg_temp.source_payload()),
   'parent',pg_temp.call('parent','b6200000-0000-4000-8000-000000000002','{}'),
   'snapshot',pg_temp.call('snapshot','b6200000-0000-4000-8000-000000000002','{}'),
   'ready',pg_temp.call('native_ready','b6200000-0000-4000-8000-000000000003',continuation),
   'reserve',pg_temp.call('reserve','b6200000-0000-4000-8000-000000000003',continuation-'inheritNativeContext'),
   'empty',pg_temp.call('reserve','b6200000-0000-4000-8000-000000000003',continuation-array['inheritNativeContext','nativeContext']));
  continuation_absent:=not exists(select 1 from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000003');
  raise exception 'Rollback alternate synthetic success before question fixture' using errcode='PZ004';
 exception when sqlstate 'PZ004' then null;end;
 perform pg_temp.ncheck(published->'result'->'sources'=pg_temp.get('native')->'sources','native success snapshot publishes actual retained source provenance');
 perform pg_temp.ncheck(published->'result'->'dependencies'=pg_temp.get('native')->'dependencies','native success snapshot preserves all disclosed dependencies');
 perform pg_temp.ncheck(published#>>'{result,sources,0,revision}'='2026-11-16T01:00:00.000Z'
  and published#>>'{result,sources,0,href}'='/workspace/roadmap/native-guide?returnTo=%2Fworkspace%3Fdrawer%3Ddocuments',
  'published citation retains the current source revision and exact section target');
 perform pg_temp.ncheck(authorized->>'state'='native_ready' and authorized->'nativeContext'=pg_temp.get('native'),
  'a source-bearing saved chat can inherit the current source while authorized');
 perform pg_temp.ncheck((select bool_and(denied->key='{"state":"error","code":"42501"}'::jsonb)
  from unnest(array['source','parent','snapshot','ready','reserve','empty']) as keys(key)),
  'revoked Board grant blocks source read, saved reply, and same-session continuation even with no chip');
 perform pg_temp.ncheck(continuation_absent,'denied continuation creates no dispatchable run');
end $$;
select pg_temp.keep('work',pg_temp.qcall('begin_work')->'work');
select pg_temp.keep('capture',pg_temp.qcall('capture',jsonb_build_object('segmentId',pg_temp.get('work')->'segmentId','providerSessionId','native-session','rootTurnId','native-root-2','callId','native-question',
 'argumentsText','{"title":"Native question","items":[{"name":"direction","prompt":"Which way?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null}],"input":null}]}',
 'argumentsHash',encode(sha256(convert_to('{"title":"Native question","items":[{"name":"direction","prompt":"Which way?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null}],"input":null}]}','UTF8')),'hex'),
 'questionnaire','{"title":"Native question","items":[{"name":"direction","prompt":"Which way?","description":null,"required":true,"multiple":false,"choices":[{"value":"first","label":"First","description":null}],"input":null}]}'::jsonb,'replyPrefix','Synthetic source-derived prefix')));
select pg_temp.keep('question',pg_temp.get('capture')->'question');
select pg_temp.ncheck(pg_temp.get('capture')->>'state'='ready','source-aware question pause shares existing admitted native run');
select pg_temp.ncheck(pg_temp.qcall('load')->'nativeContext'=pg_temp.get('native') and pg_temp.qcall('load')->>'nativeContextProfileHash'=repeat('f',64),'question loader restores native provenance/capability privately');
select pg_temp.ncheck(pg_temp.financial()=pg_temp.get('financial'),'native question pause preserves original financial allocation and20slots');
reset role;
-- Unrelated profile/canvas edits do not change the selected source or its authority.
update public.organizations set profile=profile||'{"name":"Unrelated profile edit"}'::jsonb,updated_at=clock_timestamp()
 where user_id='a6200000-0000-4000-8000-000000000001';
update public.organization_workspace_boards set state=state||'{"viewport":{"x":10,"y":20}}'::jsonb
 where org_id='a6200000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.ncheck(pg_temp.call('native_source','b6200000-0000-4000-8000-000000000001',pg_temp.source_payload())->'snapshotVersion'=pg_temp.get('source')->'snapshotVersion'
 and pg_temp.call('read','b6200000-0000-4000-8000-000000000002','{}')->>'state'='authorized','unrelated org/canvas edits preserve the same selected-source snapshot and conversation');
reset role;
-- Guarded source edits/revocation are owner prerequisites; every tested read is service-role execution.
do $$declare result jsonb;begin
 begin
  update public.organizations set profile=jsonb_set(profile,'{roadmap,sections,0,content}','"<p>Changed without a display revision.</p>"') where user_id='a6200000-0000-4000-8000-000000000001';
  set local role service_role;result:=pg_temp.call('read','b6200000-0000-4000-8000-000000000002','{}');
  if result->>'code' is distinct from '40001' then raise exception 'Source edit was not blocked';end if;
  raise exception 'Rollback synthetic content edit' using errcode='PZ001';
 exception when sqlstate 'PZ001' then null;end;
 perform pg_temp.ncheck(result->>'code'='40001','unchanged nullable label cannot hide an authoritative content edit');
 begin
  delete from public.project_folder_workspace_grants where project_id='d6200000-0000-4000-8000-000000000001';
  set local role service_role;result:=pg_temp.qcall('read');
  if result->>'reason' is distinct from 'access_denied' then raise exception 'Workspace source revoke was not blocked';end if;
  raise exception 'Rollback synthetic workspace revocation' using errcode='PZ002';
 exception when sqlstate 'PZ002' then null;end;
 perform pg_temp.ncheck(result->>'reason'='access_denied','personal folder permission cannot bypass revoked workspace source eligibility');
 begin
  update public.subscriptions set status='canceled' where user_id='a6200000-0000-4000-8000-000000000001';
  set local role service_role;result:=pg_temp.call('read','b6200000-0000-4000-8000-000000000002','{}');
  if result->>'code' is distinct from '42501' then raise exception 'Storage revocation was not blocked';end if;
  raise exception 'Rollback synthetic storage revocation' using errcode='PZ003';
 exception when sqlstate 'PZ003' then null;end;
 perform pg_temp.ncheck(result->>'code'='42501','paid storage permission is current data authority, not inferred from copy/profile access');
 begin
  update public.workspace_ai_runs set usage=usage#-'{managed,binding,nativeContext}' where id='b6200000-0000-4000-8000-000000000002';
  raise exception 'Expected immutable native provenance';exception when raise_exception then if sqlerrm not like 'Disclosed native source binding is immutable%' then raise;end if;end;
 perform pg_temp.ncheck((select usage->'managed'->'binding'->'nativeContext'=pg_temp.get('native') from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000002'),'disclosed source dependency cannot be erased');
end $$;
set local role service_role;
select pg_temp.keep('draftRequest',jsonb_build_object('questionId',pg_temp.get('question')->'id','revision',1,'draftRevision',0,'operationId','f6200000-0000-4000-8000-000000000001',
 'draftText','[{"name":"direction","values":["first"],"text":null,"skipped":false}]','draftHash',encode(sha256(convert_to('[{"name":"direction","values":["first"],"text":null,"skipped":false}]','UTF8')),'hex')));
select pg_temp.keep('question',pg_temp.qcall('draft',pg_temp.get('draftRequest'))->'question');
select pg_temp.ncheck(pg_temp.get('question')->>'draftRevision'='1','native question draft saves without re-reserving20thturn');
select pg_temp.keep('responseText',to_jsonb('{"status":"answered","answers":[{"name":"direction","values":["first"],"text":null,"skipped":false}]}'::text));
select pg_temp.keep('claimRequest',jsonb_build_object('questionId',pg_temp.get('question')->'id','revision',1,'draftRevision',1,'operationId','f6200000-0000-4000-8000-000000000002','kind','answer',
 'responseText',pg_temp.get('responseText'),'responseHash',encode(sha256(convert_to(pg_temp.get('responseText')#>>'{}','UTF8')),'hex')));
select pg_temp.ncheck(pg_temp.qcall('claim',pg_temp.get('claimRequest'))->>'dispatch'='true','authorized native answer resumes same20thturn without new admission');
select pg_temp.ncheck(pg_temp.qcall('claim',pg_temp.get('claimRequest'))->>'dispatch'='false','duplicate native answer cannot redispatch');
select pg_temp.ncheck(pg_temp.financial()=pg_temp.get('financial'),'native answer adds no financial result/reservation/membercharge');
reset role;
delete from public.organization_memberships where org_id='a6200000-0000-4000-8000-000000000001' and member_id='a6200000-0000-4000-8000-000000000002';
set local role service_role;
select pg_temp.ncheck(pg_temp.qcall('read')->>'reason'='access_denied','revoked source actor cannot read saved question/prose');
select pg_temp.ncheck(pg_temp.qcall('read_work')->>'reason'='access_denied','revoked source actor cannot recover prefix/frozen provider evidence');
select pg_temp.ncheck(pg_temp.call('read','b6200000-0000-4000-8000-000000000002','{}')->>'code'='42501','native saved history is reauthorized after source membership revocation');
select pg_temp.ncheck(pg_temp.qcall('cancel',jsonb_build_object('questionId',pg_temp.get('question')->'id','revision',1,'draftRevision',1,'operationId','f6200000-0000-4000-8000-000000000003'))->>'state'='canceled','owned question cancellation survives source revocation without prose');
select pg_temp.ncheck(pg_temp.call('cancel','b6200000-0000-4000-8000-000000000002','{"operationId":"f6200000-0000-4000-8000-000000000004"}')->>'dispatch'='true','independent owned Stop remains available after native source revocation');
select pg_temp.ncheck(pg_temp.financial()=pg_temp.get('financial'),'revocation/Stop never fabricate settled cost or release unknown expense');
select pg_temp.ncheck(pg_temp.call('result','b6200000-0000-4000-8000-000000000002',pg_temp.get('childPayload')||'{"outcome":"canceled","replyKind":null,"replyText":null,"usage":null,"observationSequence":1,"providerSessionId":"native-session","rootTurnId":"native-root-2"}')->>'state'='recorded','only explicit synthetic terminal disposition closes active slot');
select pg_temp.ncheck((select settled_at is not null and charged_credits=0 and provider_cost_state='unconfirmed' and usage->'managed'->'binding'->'nativeContext'=pg_temp.get('native')
 from public.workspace_ai_runs where id='b6200000-0000-4000-8000-000000000002'),'failed/canceled native turn retains immutable disclosed source and unknown cost');
select pg_temp.ncheck(not exists(select 1 from public.ai_credit_entries) and not exists(select 1 from public.ai_credit_reservations),'native lifecycle creates no member credit movement');
select pg_temp.ncheck((select count(*)=20 from public.workspace_ai_runs) and (select count(*)=2 from public.workspace_ai_result_receipts),'exact original20slots and only2actual terminal receipts remain');
reset role;
select count(*) as passed_native_assertions from native_assertions;
rollback;
