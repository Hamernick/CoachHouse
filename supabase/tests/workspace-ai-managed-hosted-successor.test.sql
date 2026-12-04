-- Continues the rollback-safe M1b service-role fixture after its first
-- successful private turn. The outer runner asserts the marked local database.
do $$ begin
  if current_database()<>'workspace_sharing_fixture_m1c_native_20261116'
     or current_setting('coach_house.fixture',true) is distinct from 'm1c-native-20261116'
     or to_regprocedure('pg_temp.chat_call(text,uuid,jsonb)') is null then
    raise exception 'Expected disposable managed-conversation fixture and first-turn seed';
  end if;
end $$;
\set successor 'fb100000-0000-4000-8000-000000000021'
\set predecessor 'fb100000-0000-4000-8000-000000000001'
create function pg_temp.handoff_denied(action text, id uuid, payload jsonb, label text) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.chat_call(action,id,payload);
  exception when insufficient_privilege or serialization_failure then
    perform pg_temp.chat_check(true,label);
    return;
  end;
  raise exception 'Expected scoped access or revision denial: %',label;
end $$;
create temporary table handoff(body jsonb);
grant select on handoff to service_role;
insert into handoff select jsonb_build_object('conversationId',id,'predecessorId',id,'canvasId',null,
  'fromConfigurationHash',repeat('c',64),'toConfigurationHash',repeat('e',64))
  from public.workspace_ai_runs where id=:'predecessor';
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'no grant leaves the predecessor untouched');
reset role;
select pg_temp.chat_check(not has_table_privilege('service_role','public.workspace_ai_hosted_successor_grants','insert')
  and not has_table_privilege('authenticated','public.workspace_ai_hosted_successor_grants','select'),'members and service cannot mint their own grant');
insert into public.workspace_ai_hosted_successor_grants
  (successor_id,conversation_id,predecessor_id,org_id,actor_id,membership_created_at,target_revision,from_configuration_hash,to_configuration_hash,prompt_sha256,expires_at)
select :'successor',r.id,r.id,r.org_id,r.actor_id,m.created_at,0,repeat('c',64),repeat('e',64),encode(sha256(convert_to(prompt,'UTF8')),'hex'),now()+interval '1 hour'
  from public.workspace_ai_runs r join public.organization_memberships m on m.org_id=r.org_id and m.member_id=r.actor_id where r.id=:'predecessor';
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body||jsonb_build_object('toConfigurationHash',repeat('f',64)) from handoff),'destination hash change denied');
select pg_temp.chat_check(pg_temp.chat_call('prepare_hosted',:'successor',(select body from handoff))=
 jsonb_build_object('state','prepared','dispatch',false,'conversationId',:'predecessor','predecessorId',:'predecessor','successorId',:'successor','priorMemberText','A synthetic plain question'),
 'exact approved prior member text is prepared without provider or financial admission');
select pg_temp.chat_check(pg_temp.chat_call('prepare_hosted',:'successor',(select body from handoff))->>'state'='prepared','replayed preparation leaves state unchanged');
select pg_temp.chat_check(jsonb_array_length(public.page_workspace_research_conversation('00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002',null,:'predecessor',null,false))=1,'history remains visible');
reset role;
savepoint advance_chat;
set local role service_role;
select pg_temp.chat_check(pg_temp.chat_call('reserve','fb100000-0000-4000-8000-000000000002',
  (select value||jsonb_build_object('parentRunId',:'predecessor','turn',2,'inputHash',repeat('d',64)) from chat_payload))->>'state'='reserved',
 'ordinary lightweight continuation remains available after preparation');
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'advanced predecessor invalidates preparation');
rollback to savepoint advance_chat;
\echo PASS ordinary lightweight reservation wins after preparation
savepoint lost_access;
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values('00000000-0000-0000-0000-000000000001','default',true);
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'lost canvas access suppresses preparation');
rollback to savepoint lost_access;
savepoint membership_changed;
update public.organization_memberships set created_at=created_at+interval '1 minute' where org_id='00000000-0000-0000-0000-000000000001' and member_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'re-created membership cannot use stale grant');
rollback to savepoint membership_changed;
savepoint revoked;
update public.workspace_ai_hosted_successor_grants set revoked_at=clock_timestamp();
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'withdrawn grant cannot disclose');
rollback to savepoint revoked;
savepoint expired;
update public.workspace_ai_hosted_successor_grants set expires_at=clock_timestamp()-interval '1 second';
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'expired grant cannot disclose');
rollback to savepoint expired;
\echo PASS re-grant, access revocation and expired authorization
savepoint source_changed;
update public.workspace_ai_runs set prompt='{"message":"question","attachedText":{"content":"private"}}' where id=:'predecessor';
select pg_temp.chat_check((select count(*)=0 from public.workspace_ai_hosted_successor_grants),'prompt change/retirement drops grant and its fingerprint atomically');
insert into public.workspace_ai_hosted_successor_grants
  (successor_id,conversation_id,predecessor_id,org_id,actor_id,membership_created_at,target_revision,from_configuration_hash,to_configuration_hash,prompt_sha256,expires_at)
select :'successor',r.id,r.id,r.org_id,r.actor_id,m.created_at,0,repeat('c',64),repeat('e',64),encode(sha256(convert_to(prompt,'UTF8')),'hex'),now()+interval '1 hour'
  from public.workspace_ai_runs r join public.organization_memberships m on m.org_id=r.org_id and m.member_id=r.actor_id where r.id=:'predecessor';
set local role service_role;
select pg_temp.handoff_denied('prepare_hosted',:'successor',(select body from handoff),'attachment bytes refused even with matching hash');
rollback to savepoint source_changed;
\echo PASS source fingerprint erased and fresh attachment read denied
savepoint deleted;
insert into public.workspace_research_chats(root_id,deleted_at) values(:'predecessor',clock_timestamp());
select pg_temp.chat_check((select count(*)=0 from public.workspace_ai_hosted_successor_grants),'chat deletion erases grant and prompt fingerprint');
rollback to savepoint deleted;
savepoint physical_chat_purge;
insert into public.workspace_research_chats(root_id) values(:'predecessor');
delete from public.workspace_research_chats where root_id=:'predecessor';
select pg_temp.chat_check((select count(*)=0 from public.workspace_ai_hosted_successor_grants),'hard chat deletion erases the grant');
rollback to savepoint physical_chat_purge;
-- Use separately purgable fixture rows without ledger/receipt dependencies.
-- Never remove the original billed turn or disable its accounting guards.
savepoint hard_purge;
delete from public.workspace_ai_hosted_successor_grants;
insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,status)
select new_id,org_id,actor_id,repeat('a',64),'plan','{}'::jsonb,'test purge',tariff,1,100,'reserved' from public.workspace_ai_runs
cross join (values ('fb100000-0000-4000-8000-000000000011'::uuid),('fb100000-0000-4000-8000-000000000012'::uuid)) ids(new_id)
where id=:'predecessor';
insert into public.workspace_ai_hosted_successor_grants
 (successor_id,conversation_id,predecessor_id,org_id,actor_id,membership_created_at,target_revision,from_configuration_hash,to_configuration_hash,prompt_sha256,expires_at)
select :'successor','fb100000-0000-4000-8000-000000000011','fb100000-0000-4000-8000-000000000012',r.org_id,r.actor_id,m.created_at,
 0,repeat('c',64),repeat('e',64),repeat('a',64),now()+interval '1 hour'
 from public.workspace_ai_runs r join public.organization_memberships m on m.org_id=r.org_id and m.member_id=r.actor_id where r.id=:'predecessor';
savepoint physical_root;
delete from public.workspace_ai_runs where id='fb100000-0000-4000-8000-000000000011';
select pg_temp.chat_check((select count(*)=0 from public.workspace_ai_hosted_successor_grants),'physical purge of conversation root cascades');
rollback to savepoint physical_root;
delete from public.workspace_ai_runs where id='fb100000-0000-4000-8000-000000000012';
select pg_temp.chat_check((select count(*)=0 from public.workspace_ai_hosted_successor_grants),'physical purge of predecessor cascades');
rollback to savepoint hard_purge;
\echo PASS soft deletion, hard chat deletion and physical purge of either distinct run
select pg_temp.chat_check((select count(*)=1 from public.workspace_ai_runs) and
 (select count(*)=0 from public.workspace_ai_runs where id=:'successor'),'preparation made zero additional runs');
select label from chat_assertions;
rollback;
