-- Actual service-role proof in the single marked, synthetic M1b fixture.
begin;
set local timezone='UTC';
do $$ begin
 if current_database()<>'workspace_sharing_fixture_m1b_chat_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'm1b-chat-20261115'
   or exists(select 1 from public.workspace_ai_runs) or exists(select 1 from public.ai_credit_wallets) then
   raise exception 'Wrong empty combined M1b fixture'; end if;
end $$;
create temporary table chat_assertions(label text);
grant all on chat_assertions to service_role;
create function pg_temp.chat_check(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'M1b conversation assertion: %',label; end if;
 insert into chat_assertions values(label); end $$;
create temporary table chat_payload(value jsonb);
grant all on chat_payload to service_role;
insert into chat_payload values(jsonb_build_object('conversationId','fb100000-0000-4000-8000-000000000001','parentRunId',null,
 'turn',1,'draftRevision',0,'configurationHash',repeat('c',64),'inputHash',repeat('a',64),'accessRevision',repeat('b',64),
 'conversation',jsonb_build_object('prompt','A synthetic plain question','canvasId',null,'targetRevision',0),
 'generationEnabled',true,'memberBillingEnabled',false,'maximumProviderExposureMicrodollars',1000,
 'boundEvidence','synthetic-native-proof-only','maxCredits',10,
 'tariff',jsonb_build_object('version','fixture','model','fixture','inputMicrodollarsPerMillion',1000000,
   'cachedMicrodollarsPerMillion',0,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',10)));
create function pg_temp.chat_call(action text,id uuid,payload jsonb default '{}') returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,'00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000002',payload) $$;
create function pg_temp.chat_denied(action text,id uuid,payload jsonb,label text) returns void language plpgsql as $$
begin
 begin perform pg_temp.chat_call(action,id,payload); raise exception 'Unexpected conversation success';
 exception when others then if sqlerrm='Unexpected conversation success' then raise; end if; end;
 perform pg_temp.chat_check(true,label);
end $$;
select pg_temp.chat_check(not has_function_privilege('anon','public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)','execute')
 and not has_function_privilege('authenticated','public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)','execute')
 and has_function_privilege('service_role','public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)','execute'),'service-only mapping RPC');
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000001',true);
insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values('00000000-0000-0000-0000-000000000001','m1b-conversation-native','included',100);
update public.ai_credit_policy set enabled=true,org_daily_provider_microdollars=1000000;
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
set local role service_role;
select pg_temp.chat_check(current_user='service_role','actual non-owner service role');
select pg_temp.chat_check(pg_temp.chat_call('reserve','fb100000-0000-4000-8000-000000000001',(select value from chat_payload))->>'state'='reserved','new private conversation reserved');
select pg_temp.chat_check(pg_temp.chat_call('reserve','fb100000-0000-4000-8000-000000000001',(select value from chat_payload))->>'state'='existing','duplicate reserve cannot dispatch');
select pg_temp.chat_check(pg_temp.chat_call('claim','fb100000-0000-4000-8000-000000000001',
 (select value||'{"kind":"start","providerSessionId":null}' from chat_payload))->>'state'='claimed','one durable start claim');
select pg_temp.chat_check(pg_temp.chat_call('claim','fb100000-0000-4000-8000-000000000001',
 (select value||'{"kind":"start","providerSessionId":null}' from chat_payload))->>'state'='existing','duplicate claim never redispatches');
select pg_temp.chat_call('bind','fb100000-0000-4000-8000-000000000001',
 (select value||'{"providerSessionId":"chat-session","rootTurnId":null,"providerRequestId":"req_create","transport":"accepted"}' from chat_payload));
select pg_temp.chat_call('bind','fb100000-0000-4000-8000-000000000001',
 (select value||'{"providerSessionId":"chat-session","rootTurnId":"chat-root-one","providerRequestId":"req_events","transport":"accepted"}' from chat_payload));
select pg_temp.chat_denied('bind','fb100000-0000-4000-8000-000000000001',
 (select value||'{"providerSessionId":"foreign-session","rootTurnId":"foreign-root","providerRequestId":null,"transport":"accepted"}' from chat_payload),'foreign session cannot replace binding');
select pg_temp.chat_check(pg_temp.chat_call('result','fb100000-0000-4000-8000-000000000001',
 (select value||'{"outcome":"succeeded","replyKind":"answer","replyText":"A synthetic answer","providerSessionId":"chat-session","rootTurnId":"chat-root-one","usage":null,"observationSequence":1}' from chat_payload))->>'state'='recorded',
 'answer and nullable financial receipt publish atomically');
select pg_temp.chat_check(pg_temp.chat_call('snapshot','fb100000-0000-4000-8000-000000000001')->'result'->>'summary'='A synthetic answer','saved answer survives readback');
select pg_temp.chat_check(jsonb_array_length(public.page_workspace_research_conversation('00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002',null,'fb100000-0000-4000-8000-000000000001',null,false))=1,'existing history API sees managed answer');
select pg_temp.chat_denied('result','fb100000-0000-4000-8000-000000000001',
 (select value||'{"outcome":"succeeded","replyKind":"answer","replyText":"Changed after receipt","providerSessionId":"chat-session","rootTurnId":"chat-root-one","usage":null,"observationSequence":1}' from chat_payload),'changed replay cannot overwrite answer');
select pg_temp.chat_check(pg_temp.chat_call('snapshot','fb100000-0000-4000-8000-000000000001')->'result'->>'summary'='A synthetic answer','failed replay leaves original answer intact');
reset role;
select pg_temp.chat_check((select task='plan' and target->>'runtime'='managed_chat' and target->>'kind'='particle_research'
 and conversation_messages->0->>'id'=id::text||':user' and conversation_messages->1->>'id'=id::text||':assistant'
 and conversation_messages->1->'parts'->1->>'type'='data-reply' and charged_credits=0 and settled_at is not null
 and provider_cost_state='unconfirmed' and max_provider_microdollars=1000
 and usage->'managed'->'binding'->'receipts'->'input'->>'providerRequestId'='req_create'
 from public.workspace_ai_runs where id='fb100000-0000-4000-8000-000000000001'),'existing message IDs, receipt and conservative provider bound retained');
savepoint canvas_audience_case;
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private)
 values('00000000-0000-0000-0000-000000000001','default',true);
set local role service_role;
select pg_temp.chat_denied('read','fb100000-0000-4000-8000-000000000001','{}','private default canvas blocks excluded reader');
reset role;
insert into public.workspace_source_audience_members(org_id,canvas_id,member_id,membership_created_at,capability)
 select org_id,'default',member_id,created_at,'view' from public.organization_memberships
 where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.chat_check(pg_temp.chat_call('read','fb100000-0000-4000-8000-000000000001')->>'state'='authorized','current audience membership restores owned disclosure');
rollback to savepoint canvas_audience_case;
savepoint deleted_chat_case;
insert into public.workspace_research_chats(root_id,deleted_at) values('fb100000-0000-4000-8000-000000000001',now());
set local role service_role;
select pg_temp.chat_denied('read','fb100000-0000-4000-8000-000000000001','{}','deleted chat cannot disclose cached answer');
rollback to savepoint deleted_chat_case;
update chat_payload set value=value||jsonb_build_object('parentRunId','fb100000-0000-4000-8000-000000000001','turn',2,'inputHash',repeat('d',64));
set local role service_role;
select pg_temp.chat_check(pg_temp.chat_call('reserve','fb200000-0000-4000-8000-000000000002',(select value from chat_payload))->>'state'='reserved','follow-up reserved under parent CAS');
select pg_temp.chat_denied('reserve','fb300000-0000-4000-8000-000000000003',(select value from chat_payload),'stale sibling cannot fork conversation');
select pg_temp.chat_check(pg_temp.chat_call('read','fb200000-0000-4000-8000-000000000002')->>'providerSessionId'='chat-session'
 and pg_temp.chat_call('read','fb200000-0000-4000-8000-000000000002')->>'previousRootTurnId'='chat-root-one','follow-up restores private session and previous-root fence');
select pg_temp.chat_check(pg_temp.chat_call('claim','fb200000-0000-4000-8000-000000000002',
 (select value||'{"kind":"continue","providerSessionId":"chat-session"}' from chat_payload))->>'state'='claimed','one same-session continuation claim');
select pg_temp.chat_denied('bind','fb200000-0000-4000-8000-000000000002',
 (select value||'{"providerSessionId":"chat-session","rootTurnId":"chat-root-one","providerRequestId":null,"transport":"accepted"}' from chat_payload),'late previous-root event cannot bind new turn');
select pg_temp.chat_call('bind','fb200000-0000-4000-8000-000000000002',
 (select value||'{"providerSessionId":"chat-session","rootTurnId":"chat-root-two","providerRequestId":"req_continue","transport":"accepted"}' from chat_payload));
reset role;
delete from public.organization_memberships where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
update public.ai_credit_policy set enabled=false;
set local role service_role;
select pg_temp.chat_denied('read','fb200000-0000-4000-8000-000000000002','{}','membership revocation blocks current content');
select pg_temp.chat_check(pg_temp.chat_call('read_stop','fb200000-0000-4000-8000-000000000002')->>'state'='managed','reload stop classification survives membership revocation');
select pg_temp.chat_check(pg_temp.chat_call('cancel','fb200000-0000-4000-8000-000000000002',
 '{"operationId":"fc000000-0000-4000-8000-000000000001"}')->>'state'='claimed','policy OFF and revoked content do not block owned expense stop');
select pg_temp.chat_call('bind_stop','fb200000-0000-4000-8000-000000000002',
 '{"operationId":"fc000000-0000-4000-8000-000000000001","providerSessionId":"chat-session","providerRequestId":"req_stop","transport":"accepted"}');
select pg_temp.chat_check(pg_temp.chat_call('cancel','fb200000-0000-4000-8000-000000000002',
 '{"operationId":"fc000000-0000-4000-8000-000000000002"}')->>'state'='existing','stop claim remains at most once');
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000003"}';
select pg_temp.chat_denied('read_stop','fb200000-0000-4000-8000-000000000002','{}','forged actor header cannot obtain stop capability');
do $$ begin
 begin
   perform public.manage_workspace_ai_conversation('read_stop','fb200000-0000-4000-8000-000000000002',
     '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','{}');
   raise exception 'Unexpected other-owner stop';
 exception when insufficient_privilege then perform pg_temp.chat_check(true,'matching other actor header still cannot stop another owner run'); end;
end $$;
set local request.headers='{"x-coach-house-actor-id":"00000000-0000-0000-0000-000000000002"}';
reset role;
insert into public.organization_memberships(org_id,member_id,role) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','staff');
insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
 values('00000000-0000-0000-0000-000000000001','closing',1,'fd000000-0000-4000-8000-000000000001',now(),now()+interval '720 hours');
set local role service_role;
select pg_temp.chat_denied('read','fb200000-0000-4000-8000-000000000002','{}','organization closure blocks content disclosure');
select pg_temp.chat_check(pg_temp.chat_call('read_stop','fb200000-0000-4000-8000-000000000002')->>'state'='managed','organization closure retains content-free stop capability');
select pg_temp.chat_check(pg_temp.chat_call('result','fb200000-0000-4000-8000-000000000002',
 (select value||'{"outcome":"canceled","replyKind":null,"replyText":null,"providerSessionId":"chat-session","rootTurnId":"chat-root-two","usage":null,"observationSequence":1}' from chat_payload))->>'state'='recorded',
 'owned canceled terminal accounting survives closure without assistant text');
reset role;
select pg_temp.chat_check((select jsonb_array_length(conversation_messages)=1 and charged_credits=0 and provider_cost_state='unconfirmed'
 from public.workspace_ai_runs where id='fb200000-0000-4000-8000-000000000002'),'canceled turn publishes no assistant content or member charge');
select pg_temp.chat_check(not exists(select 1 from public.ai_credit_entries),'disabled billing produces no member spend entries');
select jsonb_build_object('assertions',(select jsonb_agg(label) from chat_assertions),'actualServiceRole',true,'providerCalls',0);
rollback;
