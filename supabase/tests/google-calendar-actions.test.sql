\set ON_ERROR_STOP on
-- Run only against a new native disposable workspace_sharing_fixture_* DB.
set coach_house.workspace_sharing_fixture='isolated-test-only';
\ir organization-closure-fixture.sql
\ir ../migrations/20261103230000_organization_closure_read_only.sql
-- This existing closure fixture has real membership and lifecycle writers;
-- profiles is the omitted credential-table FK prerequisite, not an auth stub.
create table public.profiles(id uuid primary key references auth.users(id) on delete cascade);
insert into public.profiles select id from auth.users;
\ir ../migrations/20260908160000_add_google_calendar_sync.sql
\ir ../migrations/20261113030000_google_calendar_actions.sql

create function public.fixture_gc_assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: %',label; end if;
 raise notice 'PASS: %',label; end $$;
create function public.fixture_gc_error(statement text,wanted text) returns void language plpgsql as $$
begin
 begin execute statement;
 exception when others then
  if sqlstate=wanted then return; end if;
  raise exception 'Expected SQLSTATE %, received %: %',wanted,sqlstate,sqlerrm;
 end;
 raise exception 'Expected SQLSTATE %, command succeeded',wanted;
end $$;
create function public.fixture_gc_payload(actor integer default 3,org integer default 1) returns jsonb language sql as $$
 select jsonb_build_object('actorId',public.fixture_form_id(actor),'orgId',public.fixture_form_id(org),
  'googleSubject','account-'||actor,'connectionRevision',public.fixture_form_id(400),
  'calendarId','selected','eventId','choperation','kind','create','scope','single',
  'expectedEtag',null,'patch',jsonb_build_object('summary','Reviewed title'),
  'baseline',null,'sendUpdates','all','payloadHash',repeat('a',64));
$$;
create function public.fixture_gc(command text,op integer,payload jsonb default null,result jsonb default null,actor integer default 3,org integer default 1)
 returns jsonb language sql as $$
 select public.google_calendar_reviewed_action(public.fixture_form_id(actor),public.fixture_form_id(org),
  case when op is null then null else public.fixture_form_id(op) end,command,
  case when command='prepare' then payload||jsonb_build_object('operationId',public.fixture_form_id(op)) else payload end,
  case when command in ('claim','cancel','settle') then repeat('a',64) else null end,result);
$$;
create function public.fixture_gc_binding() returns jsonb language sql as $$
 select jsonb_build_object('googleSubject','account-3','connectionRevision',public.fixture_form_id(400),
  'calendarId','selected','requireRevision',true,'requireWrite',true);
$$;
insert into public.google_calendar_oauth_intents(user_id,state_sha256,verifier,expires_at)
 values(public.fixture_form_id(3),repeat('c',64),'{}',clock_timestamp()+interval '10 minutes');
select public.fixture_gc_assert((select requested_capabilities='{}' and expected_google_subject is null and expected_connection_revision is null
 from public.google_calendar_oauth_intents where user_id=public.fixture_form_id(3)),'ordinary OAuth intent retains empty capability defaults');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities=array['mail']$q$,'23514');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities=array['events']$q$,'23514');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set expected_google_subject='account-3',expected_connection_revision=public.fixture_form_id(400)$q$,'23514');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities=array['events'],expected_google_subject='account-3'$q$,'23514');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities=array['events'],expected_connection_revision=public.fixture_form_id(400)$q$,'23514');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities=array['events',null],expected_google_subject='account-3',expected_connection_revision=public.fixture_form_id(400)$q$,'23514');
update public.google_calendar_oauth_intents set requested_capabilities=array['availability','events'],
 expected_google_subject='account-3',expected_connection_revision=public.fixture_form_id(400);
select public.fixture_gc_assert((select requested_capabilities=array['availability','events'] and expected_google_subject='account-3'
 and expected_connection_revision=public.fixture_form_id(400) and state_sha256=repeat('c',64) and verifier='{}'
 from public.google_calendar_oauth_intents where user_id=public.fixture_form_id(3)),'upgrade intent binds capabilities/account/revision without replacing OAuth proof');
select public.fixture_gc_error($q$update public.google_calendar_oauth_intents set requested_capabilities='{}'$q$,'23514');
update public.google_calendar_oauth_intents set requested_capabilities='{}',expected_google_subject=null,expected_connection_revision=null;
insert into public.google_calendar_connections(user_id,google_subject,google_email,refresh_secret,granted_scopes,enabled,state,revision)
 select public.fixture_form_id(actor),'account-'||actor,'person'||actor||'@example.org','{}',
  array['https://www.googleapis.com/auth/calendar.events'],true,
  '{"selected":[{"id":"selected","name":"Selected","timeZone":"UTC"}],"caches":{},"destinations":{}}',
  public.fixture_form_id(400) from unnest(array[1,2,3,4]) actor;

select public.fixture_gc_assert((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.google_calendar_reviewed_actions'::regclass),'private table forces RLS');
select public.fixture_gc_assert(not has_table_privilege('service_role','public.google_calendar_reviewed_actions','SELECT,INSERT,UPDATE,DELETE'),'service role cannot bypass command via table grants');
select public.fixture_gc_assert(not has_function_privilege('anon','public.google_calendar_reviewed_action(uuid,uuid,uuid,text,jsonb,text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.google_calendar_reviewed_action(uuid,uuid,uuid,text,jsonb,text,jsonb)','EXECUTE'),'browser roles cannot execute command');
set role authenticated;
select public.fixture_gc_error($q$select public.fixture_gc('read',1000)$q$,'42501');
select public.fixture_gc_error($q$select * from public.google_calendar_reviewed_actions$q$,'42501');
reset role;

set role service_role;
select public.fixture_gc_assert((public.fixture_gc('authorize',null)->>'authorized')::boolean,'fresh actor admission');
select public.fixture_gc_assert((public.fixture_gc('authorize',null,public.fixture_gc_binding())->>'authorized')::boolean,'fresh bound write admission');
select public.fixture_gc_assert((public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{calendarId}','null'))->>'authorized')::boolean,'actor-only write admission still checks scopes');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{googleSubject}','"other"'))$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{calendarId}','"other"'))$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{requireWrite}','"true"'))$q$,'22023');
select public.fixture_gc_assert(public.fixture_gc('prepare',1000,public.fixture_gc_payload())->>'state'='reviewed','prepare records reviewed intent');
select public.fixture_gc_assert(public.fixture_gc('prepare',1000,public.fixture_gc_payload())->>'operationId'=public.fixture_form_id(1000)::text,'exact prepare retry preserves operation identity');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1000,jsonb_set(public.fixture_gc_payload(),'{patch,summary}','"Changed"'))$q$,'23505');
select public.fixture_gc_error($q$select public.fixture_gc('read',1000,null,null,4)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('read',1000,null,null,3,2)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1001,jsonb_set(public.fixture_gc_payload(),'{actorId}',to_jsonb(public.fixture_form_id(4)::text)))$q$,'22023');
select public.fixture_gc_error($q$select public.google_calendar_reviewed_action(public.fixture_form_id(3),public.fixture_form_id(1),public.fixture_form_id(1001),'prepare',public.fixture_gc_payload()||jsonb_build_object('operationId',public.fixture_form_id(1999)))$q$,'22023');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1001,jsonb_set(public.fixture_gc_payload(),'{calendarId}','"unselected"'))$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1001,jsonb_set(public.fixture_gc_payload(),'{patch}',jsonb_build_object('summary',repeat('x',131072))))$q$,'22023');
select public.fixture_gc_error($q$select public.google_calendar_reviewed_action(public.fixture_form_id(3),public.fixture_form_id(1),public.fixture_form_id(1000),'claim',null,repeat('b',64))$q$,'40001');
select public.fixture_gc('prepare',1003,public.fixture_gc_payload());
select public.fixture_gc_assert((public.fixture_gc('claim',1000)->>'claimed')::boolean,'claim wins once');
select public.fixture_gc_assert(not (public.fixture_gc('claim',1000)->>'claimed')::boolean,'replayed claim never redispatches');
select public.fixture_gc_assert(public.fixture_gc('cancel',1000)->>'state'='dispatching','cancel does not undo dispatch');
select public.fixture_gc_assert(public.fixture_gc('settle',1000,null,'{"state":"unknown","code":"lost_reply"}')->>'state'='unknown','uncertain provider result persists');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1099,public.fixture_gc_payload())$q$,'40001');
select public.fixture_gc_error($q$select public.fixture_gc('claim',1003)$q$,'40001');
select public.fixture_gc_assert(public.fixture_gc('prepare',1000,public.fixture_gc_payload())->>'state'='unknown','exact uncertain prepare replay preserves evidence');
select public.fixture_gc_assert(public.fixture_gc('read',1000)->>'state'='unknown','uncertain action remains readable');
select public.fixture_gc_assert(not (public.fixture_gc('claim',1000)->>'claimed')::boolean,'unknown never rearms dispatch');
select public.fixture_gc_assert(public.fixture_gc('cancel',1000)->>'state'='unknown','cancel preserves uncertain outcome');
select public.fixture_gc_assert(public.fixture_gc('settle',1000,null,'{"state":"confirmed","receipt":{"eventId":"choperation","etag":"v2"}}')->>'state'='confirmed','exact provider reconciliation confirms');
select public.fixture_gc_assert(public.fixture_gc('settle',1000,null,'{"state":"confirmed","receipt":{"eventId":"choperation","etag":"v2"}}')->>'state'='confirmed','identical confirmation replay returns receipt');
select public.fixture_gc_error($q$select public.fixture_gc('settle',1000,null,'{"state":"unknown"}')$q$,'40001');
select public.fixture_gc('prepare',1001,public.fixture_gc_payload());
select public.fixture_gc_assert(public.fixture_gc('cancel',1001)->>'state'='canceled','undispatched cancellation is terminal');
select public.fixture_gc_assert(not (public.fixture_gc('claim',1001)->>'claimed')::boolean,'canceled action cannot dispatch');
select public.fixture_gc_error($q$select public.fixture_gc('settle',1001,null,'{"state":"confirmed"}')$q$,'40001');
select public.fixture_gc('prepare',1002,public.fixture_gc_payload());
select public.fixture_gc_error($q$select public.fixture_gc('settle',1002,null,'{"state":"confirmed"}')$q$,'40001');
select public.fixture_gc('claim',1002);
select public.fixture_gc_error($q$select public.fixture_gc('settle',1002,null,jsonb_build_object('state','unknown','code',repeat('x',131072)))$q$,'22023');
select public.fixture_gc_assert(public.fixture_gc('settle',1002,null,'{"state":"rejected","code":"conflict"}')->>'state'='rejected','definite provider rejection is terminal');
select public.fixture_gc_assert(not (public.fixture_gc('claim',1002)->>'claimed')::boolean,'rejected action cannot dispatch');
select public.fixture_gc('prepare',1003,public.fixture_gc_payload());
reset role;

update public.google_calendar_connections set revision=public.fixture_form_id(401) where user_id=public.fixture_form_id(3);
set role service_role;
select public.fixture_gc_assert(public.fixture_gc('read',1000)->>'state'='confirmed','receipt read survives sync revision drift');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,public.fixture_gc_binding())$q$,'40001');
select public.fixture_gc_assert((public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{requireRevision}','false'))->>'authorized')::boolean,'reconciliation admission permits revision drift');
select public.fixture_gc_error($q$select public.fixture_gc('claim',1003)$q$,'40001');
reset role;
update public.google_calendar_connections set revision=public.fixture_form_id(400),granted_scopes=array['https://www.googleapis.com/auth/calendar.app.created'] where user_id=public.fixture_form_id(3);
set role service_role;
select public.fixture_gc_error($q$select public.fixture_gc('claim',1003)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('prepare',1004,public.fixture_gc_payload())$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,public.fixture_gc_binding())$q$,'42501');
select public.fixture_gc_assert((public.fixture_gc('authorize',null,jsonb_set(public.fixture_gc_binding(),'{requireWrite}','false'))->>'authorized')::boolean,'read admission does not require write grant');
reset role;
update public.google_calendar_connections set granted_scopes=array['https://www.googleapis.com/auth/calendar.events'],enabled=false,status='disconnected',refresh_secret=null where user_id=public.fixture_form_id(3);
set role service_role;
select public.fixture_gc_error($q$select public.fixture_gc('read',1000)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('list',null)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null)$q$,'42501');
reset role;
select public.fixture_gc_assert((select count(*)=4 from public.google_calendar_reviewed_actions),'disconnect retains every operation');
update public.google_calendar_connections set enabled=true,status='connected',refresh_secret='{}',google_subject='different-account' where user_id=public.fixture_form_id(3);
set role service_role;
select public.fixture_gc_error($q$select public.fixture_gc('read',1000)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null,public.fixture_gc_binding())$q$,'42501');
select public.fixture_gc_assert(public.fixture_gc('list',null)='[]','another account cannot see prior account receipts');
reset role;
update public.google_calendar_connections set google_subject='account-3' where user_id=public.fixture_form_id(3);
delete from public.organization_memberships where org_id=public.fixture_form_id(1) and member_id=public.fixture_form_id(3);
set role service_role;
select public.fixture_gc_error($q$select public.fixture_gc('read',1000)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null)$q$,'42501');
reset role;
insert into public.organization_memberships values(public.fixture_form_id(1),public.fixture_form_id(3),'admin');
select public.fixture_closure('request',2000,0);
set role service_role;
select public.fixture_gc_error($q$select public.fixture_gc('read',1000)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('claim',1003)$q$,'42501');
select public.fixture_gc_error($q$select public.fixture_gc('authorize',null)$q$,'42501');
reset role;
select public.fixture_closure('cancel',2001,1);
set role service_role;
select public.fixture_gc_assert(public.fixture_gc('read',1000)->>'state'='confirmed','closure cancellation preserves confirmed evidence');
select public.fixture_gc('prepare',1100+n,public.fixture_gc_payload()) from generate_series(1,21) n;
select public.fixture_gc_assert(jsonb_array_length(public.fixture_gc('list',null))=20,'history is bounded to twenty operations');
select public.fixture_gc_assert(public.fixture_gc('list',null,null,null,1)='[]','history is actor scoped');
-- Prepared rows for the separate independent-session race qualification.
select public.fixture_gc('prepare',9000,public.fixture_gc_payload());
select public.fixture_gc('prepare',9001,public.fixture_gc_payload());
select public.fixture_gc('prepare',9002,public.fixture_gc_payload());
select public.fixture_gc('prepare',9003,public.fixture_gc_payload());
select public.fixture_gc('prepare',9004,public.fixture_gc_payload());
reset role;
select public.fixture_gc_assert((select count(*)=30 from public.google_calendar_reviewed_actions),'all receipts retained without duplicate prepare inserts');
