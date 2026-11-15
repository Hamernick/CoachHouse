\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_note_sources_20261114'
   or current_setting('coach_house.fixture',true) is distinct from 'p01-note-sources-20261114'
   or inet_server_addr() is not null then raise exception 'Wrong note fixture'; end if;
end $$;
create function public.fixture_note_assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED %',label; end if;
 raise notice 'Note proof [%]: %',current_user,label; end $$;
create function public.fixture_note_error(command text,expected text,label text) returns void language plpgsql as $$
declare caught text; detail text;
begin
 begin execute command; exception when others then caught:=sqlstate; get stacked diagnostics detail=pg_exception_detail; end;
 if expected='42501' and coalesce(detail,'') like '%created_note%' then raise exception 'Denied recovery leaked source identity'; end if;
 perform public.fixture_note_assert(caught=expected,label||' SQLSTATE '||coalesce(caught,'none'));
end $$;
create temporary table note_results(key text primary key,value jsonb);
grant all on note_results to service_role;
select public.fixture_note_assert(not exists(select 1 from public.organization_workspace_boards where org_id=public.fixture_note_id(1)),'no canvas prerequisite');
select public.fixture_note_assert(not exists(select 1 from public.subscriptions where user_id=public.fixture_note_id(1)),'free organization prerequisite');
select public.fixture_note_assert((select bool_and(relrowsecurity) from pg_class where oid in('public.organization_notes'::regclass,'public.organization_note_operations'::regclass)),'RLS enabled on source and receipts');
set local role authenticated;
select public.fixture_note_error('select public.organization_note_source_command(null,''{}'')','42501','authenticated direct RPC denied');
select public.fixture_note_error('select * from public.organization_notes','42501','authenticated table read denied');
select public.fixture_note_error('delete from public.organization_notes','42501','authenticated table delete denied');
reset role;
set local role anon;
select public.fixture_note_error('select public.organization_note_source_command(null,''{}'')','42501','anonymous RPC denied');
reset role;
set local role service_role;
select public.fixture_note_assert(current_user='service_role' and not (select rolsuper from pg_roles where rolname=current_user),'actual non-owner service role');
select public.fixture_note_error('select * from public.organization_notes','42501','service direct table denied');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(1),'{"action":"list","organizationId":"e0200000-0000-4000-8000-000000000001"}'),'42501','unbound service actor denied');
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(1))::text,true);
insert into note_results values('created',public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object(
 'action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(100),
 'body',jsonb_build_object('content','Independent note','html','<p><strong>Independent</strong> note</p>'))));
select public.fixture_note_assert(value#>>'{source,body,html}'='<p><strong>Independent</strong> note</p>' and value#>>'{source,canEdit}'='true' and value#>>'{replayed}'='false','free owner creates rich source') from note_results where key='created';
insert into note_results values('replay',public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object(
 'action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(100),
 'body',jsonb_build_object('content','Independent note','html','<p><strong>Independent</strong> note</p>'))));
select public.fixture_note_assert((select value->'source' from note_results where key='replay')=(select value->'source' from note_results where key='created') and (select value->>'replayed'='true' from note_results where key='replay'),'create replay same ID/revision');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(2),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1))),'42501','actor/header mismatch denied');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(1),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(100),'body',jsonb_build_object('content','Changed'))),'23505','operation payload substitution denied');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(1),jsonb_build_object('action','read','organizationId',public.fixture_note_id(2),'noteId',(select value#>>'{source,noteId}' from note_results where key='created'))),'42501','cross-org source denied');
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(4))::text,true);
insert into note_results select 'saved',public.organization_note_source_command(public.fixture_note_id(4),jsonb_build_object(
 'action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}',
 'operationId',public.fixture_note_id(101),'body',jsonb_build_object('content','Staff saved','html','<p>Staff saved</p>'))) from note_results where key='created';
select public.fixture_note_assert((select value#>>'{source,revision}' from note_results where key='saved')<>(select value#>>'{source,revision}' from note_results where key='created'),'staff edit changes own source revision');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(4),jsonb_build_object('action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}','operationId',public.fixture_note_id(102),'body',jsonb_build_object('content','stale'))),'40001','stale save denied') from note_results where key='created';
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(1))::text,true);
do $$ declare detail text; caught text; begin
 begin perform public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(100),'body',jsonb_build_object('content','Independent note','html','<p><strong>Independent</strong> note</p>')));
 exception when others then caught:=sqlstate; get stacked diagnostics detail=pg_exception_detail; end;
 perform public.fixture_note_assert(caught='40001','changed create returns conflict');
 insert into note_results values('create-recovery',detail::jsonb);
end $$;
select public.fixture_note_assert(value=jsonb_build_object('kind','created_note','organizationId',public.fixture_note_id(1),'noteId',(select value#>>'{source,noteId}' from note_results where key='created'),'operationId',public.fixture_note_id(100),'originalRevision',(select value#>>'{source,revision}' from note_results where key='created')),'create conflict confirms only original identity and revision') from note_results where key='create-recovery';
insert into note_results select 'create-recovered-current',public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','read','organizationId',value->>'organizationId','noteId',value->>'noteId')) from note_results where key='create-recovery';
select public.fixture_note_assert(value=(select value->'source' from note_results where key='saved'),'fresh recovery read preserves later saved body and revision') from note_results where key='create-recovered-current';
do $$ declare actor integer; result jsonb; begin
 foreach actor in array array[3,5,6,8,10] loop
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(actor))::text,true);
  result:=public.organization_note_source_command(public.fixture_note_id(actor),jsonb_build_object('action','read','organizationId',public.fixture_note_id(1),'noteId',(select value#>>'{source,noteId}' from note_results where key='saved')));
  perform public.fixture_note_assert(result#>>'{body,content}'='Staff saved' and (result->>'canEdit')::boolean=(actor in(3,8,10)),'current read/edit capability actor '||actor);
  if actor not in(3,8,10) then
   perform public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(actor),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(200+actor),'body',jsonb_build_object('content','Denied'))),'42501','read-only actor write denied '||actor);
  end if;
 end loop;
 foreach actor in array array[7,9] loop
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(actor))::text,true);
  perform public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(actor),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1))),'42501','other-org or profile-admin shortcut denied '||actor);
 end loop;
end $$;
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(10))::text,true);
insert into note_results values('membership-owner-created',public.organization_note_source_command(public.fixture_note_id(10),jsonb_build_object(
 'action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(401),
 'body',jsonb_build_object('content','Membership owner note'))));
select public.fixture_note_assert(value#>>'{source,body,content}'='Membership owner note' and value#>>'{source,canEdit}'='true','membership-owner creates independent note') from note_results where key='membership-owner-created';
insert into note_results select 'membership-owner-saved',public.organization_note_source_command(public.fixture_note_id(10),jsonb_build_object(
 'action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}',
 'operationId',public.fixture_note_id(402),'body',jsonb_build_object('content','Membership owner saved'))) from note_results where key='membership-owner-created';
select public.fixture_note_assert(value#>>'{source,body,content}'='Membership owner saved' and value#>>'{source,revision}'<>(select value#>>'{source,revision}' from note_results where key='membership-owner-created'),'membership-owner saves with source CAS') from note_results where key='membership-owner-saved';
insert into note_results select 'membership-owner-later',public.organization_note_source_command(public.fixture_note_id(10),jsonb_build_object(
 'action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}',
 'operationId',public.fixture_note_id(404),'body',jsonb_build_object('content','Later owner edit'))) from note_results where key='membership-owner-saved';
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(10),jsonb_build_object('action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}','operationId',public.fixture_note_id(402),'body',jsonb_build_object('content','Membership owner saved'))),'40001','save replay after later edit still conflicts') from note_results where key='membership-owner-created';
reset role;
delete from public.organization_memberships where org_id=public.fixture_note_id(1) and member_id=public.fixture_note_id(10);
set local role service_role;
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(10),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(401),'body',jsonb_build_object('content','Membership owner note'))),'42501','revoked membership-owner create reconciliation denied');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(10),jsonb_build_object('action','read','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}')),'42501','revoked membership-owner read denied') from note_results where key='membership-owner-saved';
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(10),jsonb_build_object('action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}','operationId',public.fixture_note_id(403),'body',jsonb_build_object('content','Revoked owner edit'))),'42501','revoked membership-owner save denied') from note_results where key='membership-owner-saved';
reset role;
delete from public.organization_memberships where org_id=public.fixture_note_id(1) and member_id=public.fixture_note_id(4);
set local role service_role;
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(4))::text,true);
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(4),jsonb_build_object('action','save','organizationId',public.fixture_note_id(1),'noteId',value#>>'{source,noteId}','expectedRevision',value#>>'{source,revision}','operationId',public.fixture_note_id(101),'body',jsonb_build_object('content','Staff saved','html','<p>Staff saved</p>'))),'42501','revoked actor replay denied') from note_results where key='created';
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_note_id(1))::text,true);
do $$ declare i integer; first jsonb; second jsonb; begin
 for i in 1..55 loop
  perform public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(1000+i),'body',jsonb_build_object('content','Directory item '||i)));
 end loop;
 first:=public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1),'query','Directory item '));
 second:=public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1),'query','Directory item ','after',first->>'next'));
 perform public.fixture_note_assert(jsonb_array_length(first->'notes')=50 and jsonb_array_length(second->'notes')=5 and second->'next'='null'::jsonb,'directory 55 matching sources complete across pages');
 perform public.fixture_note_assert(not exists(select 1 from jsonb_array_elements(first->'notes') a join jsonb_array_elements(second->'notes') b on a->>'noteId'=b->>'noteId'),'directory no duplicate sources');
 perform public.fixture_note_assert(jsonb_array_length(public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1),'query','Staff saved'))->'notes')=1,'directory query searches canonical content');
end $$;
reset role;
-- Existing closure policy: read during grace, no writes/replays, then no reads.
insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
 values(public.fixture_note_id(1),'closing',1,public.fixture_note_id(3000),now(),now()+interval '720 hours');
set local role service_role;
select public.fixture_note_assert(jsonb_array_length(public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1)))->'notes')=50,'closure grace permits reads');
select public.fixture_note_assert(not exists(select 1 from jsonb_array_elements(public.organization_note_source_command(public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1)))->'notes') n where n->>'canEdit'<>'false'),'closure grace read is not editable');
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(1),jsonb_build_object('action','create','organizationId',public.fixture_note_id(1),'operationId',public.fixture_note_id(2000),'body',jsonb_build_object('content','Closing'))),'42501','closure denies writes');
reset role;
update public.organization_closures set requested_at=now()-interval '721 hours',export_until=now()-interval '1 hour' where org_id=public.fixture_note_id(1);
set local role service_role;
select public.fixture_note_error(format('select public.organization_note_source_command(%L,%L)',public.fixture_note_id(1),jsonb_build_object('action','list','organizationId',public.fixture_note_id(1))),'42501','expired closure denies reads');
reset role;
select public.fixture_note_assert((select body->>'content' from public.organization_notes where id=(select (value#>>'{source,noteId}')::uuid from note_results where key='saved'))='Staff saved','independent canonical readback preserves accepted save');
rollback;
