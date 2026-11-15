\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_table_directory_20261115'
   or current_setting('coach_house.fixture',true) is distinct from 'p01-table-directory-20261115'
   or inet_server_addr() is not null then raise exception 'Wrong native table directory fixture'; end if;
end $$;
create temporary table directory_assertions(label text,actual_role text);
create temporary table directory_pages(n integer,value jsonb);
grant all on directory_assertions,directory_pages to authenticated,anon,service_role;
create function pg_temp.check_directory(ok boolean,label text) returns void language plpgsql as $$
begin
 if ok is distinct from true then raise exception 'Directory assertion: %',label; end if;
 raise notice 'Directory proof [%]: %',current_user,label;
 insert into directory_assertions values(label,current_user);
end $$;
create function pg_temp.directory_call(after_id uuid default null,org_id integer default 1)
 returns jsonb language sql as $$
 select public.list_native_table_views(public.fixture_table_export_id(org_id),after_id);
$$;
create function pg_temp.directory_denied(statement text,expected text,label text) returns void language plpgsql as $$
begin
 begin execute statement; raise exception 'Unexpected directory success';
 exception when others then if sqlstate<>expected then raise; end if;end;
 perform pg_temp.check_directory(true,label);
end $$;
-- Existing table-export fixture supplies canonical tables, rows, users and helpers.
-- More than 100 saved views proves complete traversal without silently sampling.
insert into public.organization_data_views(id,org_id,name,source,table_id,config)
 select public.fixture_table_export_id(n),public.fixture_table_export_id(1),'Saved '||n,'table',
 public.fixture_table_export_id(10),'{"columns":["label"],"filter":{"column":"label","value":"alpha"},"sort":{"column":"label","direction":"desc"}}'
 from generate_series(100,200)n;
select pg_temp.check_directory(has_function_privilege('authenticated','public.list_native_table_views(uuid,uuid)','EXECUTE')
 and not has_function_privilege('anon','public.list_native_table_views(uuid,uuid)','EXECUTE')
 and not has_function_privilege('service_role','public.list_native_table_views(uuid,uuid)','EXECUTE'),'authenticated-only directory RPC ACL');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
set local role authenticated;
insert into directory_pages values(1,pg_temp.directory_call());
select pg_temp.check_directory(current_user='authenticated' and (select value->>'organizationId'='e0100000-0000-4000-8000-000000000001'
 and value->>'actorId'='e0100000-0000-4000-8000-000000000001' and jsonb_array_length(value->'views')=50 from directory_pages where n=1),'actual owner gets trusted scope and first bounded page');
select pg_temp.check_directory((select (value->>'nextCursor')=(value#>>'{views,49,viewId}') from directory_pages where n=1),'continuation binds last returned view');
insert into directory_pages values(2,pg_temp.directory_call((select (value->>'nextCursor')::uuid from directory_pages where n=1)));
insert into directory_pages values(3,pg_temp.directory_call((select (value->>'nextCursor')::uuid from directory_pages where n=2)));
select pg_temp.check_directory((select jsonb_array_length(value->'views')=50 from directory_pages where n=2)
 and (select jsonb_array_length(value->'views')=2 and value->'nextCursor'='null'::jsonb from directory_pages where n=3),'all 102 views traverse three pages');
select pg_temp.check_directory((select count(*)=102 and count(distinct v->>'viewId')=102 from directory_pages,jsonb_array_elements(value->'views')v),'no duplicate or omitted saved views');
select pg_temp.check_directory((select bool_and(v->>'source'='table' and v->>'tableId'='e0100000-0000-4000-8000-000000000010'
 and (v-array['viewId','tableId','name','tableName','viewRevision','source'])='{}'::jsonb) from directory_pages,jsonb_array_elements(value->'views')v),'native-only same-organization metadata; no rows, config or other sources');
select pg_temp.check_directory(pg_temp.directory_call(public.fixture_table_export_id(200))->'views'='[]'::jsonb
 and pg_temp.directory_call(public.fixture_table_export_id(200))->'nextCursor'='null'::jsonb,'terminal cursor returns explicit empty page');
select pg_temp.directory_denied('select pg_temp.directory_call(null,2)','42501','foreign organization denied');
select pg_temp.directory_denied('select public.list_native_table_views(null,null)','22023','missing organization rejected');
select pg_temp.directory_denied('select * from public.organization_data_views','42501','directory does not grant direct view-table access');
select pg_temp.check_directory(public.workspace_data_view_command(jsonb_build_object('action','read','organizationId',public.fixture_table_export_id(1),'viewId',public.fixture_table_export_id(100),'page',0))#>>'{view,id}'=public.fixture_table_export_id(100)::text,'saved view opens through canonical reader without a canvas');
select pg_temp.check_directory(public.workspace_data_view_command(jsonb_build_object('action','read','organizationId',public.fixture_table_export_id(1),'viewId',public.fixture_table_export_id(100),'page',0))#>'{view,config}'=
 '{"columns":["label"],"filter":{"column":"label","value":"alpha"},"sort":{"column":"label","direction":"desc"}}'::jsonb,'saved filter, sort and columns remain canonical');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000003';
select pg_temp.check_directory(pg_temp.directory_call()->>'actorId'=public.fixture_table_export_id(3)::text,'current organization admin can discover views');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000004';
select pg_temp.check_directory(jsonb_array_length(pg_temp.directory_call()->'views')=50,'staff existing source-read authority retained');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000005';
select pg_temp.check_directory(jsonb_array_length(pg_temp.directory_call()->'views')=50,'read-only member can discover current sources');
select pg_temp.check_directory(public.workspace_data_view_command(jsonb_build_object('action','read','organizationId',public.fixture_table_export_id(1),'viewId',public.fixture_table_export_id(100),'page',0))->'canEdit'='false'::jsonb,'directory does not expand member edit authority');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000006';
select pg_temp.check_directory(public.is_admin() and jsonb_array_length(pg_temp.directory_call()->'views')=50,'existing platform-admin ordinary source-read policy retained');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000007';
select pg_temp.directory_denied('select pg_temp.directory_call()','42501','unrelated organization admin denied');
set local request.jwt.claim.sub='';
select pg_temp.directory_denied('select pg_temp.directory_call()','42501','missing authenticated identity denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
reset role;
set local role anon;
select pg_temp.directory_denied('select pg_temp.directory_call()','42501','actual anon denied despite owner JWT');
reset role;
set local role service_role;
select pg_temp.directory_denied('select pg_temp.directory_call()','42501','actual service role denied despite owner JWT');
reset role;
savepoint revoked;
delete from public.organization_memberships where org_id=public.fixture_table_export_id(1) and member_id=public.fixture_table_export_id(3);
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000003';
set local role authenticated;
select pg_temp.directory_denied('select pg_temp.directory_call(public.fixture_table_export_id(148))','42501','revoked actor cannot continue previously authorized pagination');
rollback to revoked;
savepoint rename;
update public.organization_data_views set name='ZZZ renamed',revision=revision+1 where id=public.fixture_table_export_id(100);
update public.organization_data_tables set name='Current source name' where id=public.fixture_table_export_id(10);
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.check_directory(pg_temp.directory_call()#>>'{views,1,name}'='ZZZ renamed'
 and pg_temp.directory_call()#>>'{views,1,viewRevision}'='2'
 and pg_temp.directory_call()#>>'{views,1,tableName}'='Current source name','fresh names and revisions without moving immutable cursor order');
rollback to rename;
savepoint source_removed;
delete from public.organization_data_tables where id=public.fixture_table_export_id(10);
set local role authenticated;
select pg_temp.check_directory(pg_temp.directory_call()->'views'='[]'::jsonb,'deleted canonical source leaves no stale directory entry');
rollback to source_removed;
savepoint closing;
insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
 values(public.fixture_table_export_id(1),'closing',1,gen_random_uuid(),now()-interval '24 hours',now()+interval '696 hours');
set local role authenticated;
select pg_temp.check_directory(jsonb_array_length(pg_temp.directory_call()->'views')=50,'existing closure read window allows discovery');
select pg_temp.check_directory(public.workspace_data_view_command(jsonb_build_object('action','read','organizationId',public.fixture_table_export_id(1),'viewId',public.fixture_table_export_id(100),'page',0))->'canEdit'='false'::jsonb,'closure still disables canonical editing');
reset role;
update public.organization_closures set requested_at=now()-interval '744 hours',export_until=now()-interval '24 hours' where org_id=public.fixture_table_export_id(1);
set local role authenticated;
select pg_temp.directory_denied('select pg_temp.directory_call()','42501','expired closure hides directory metadata');
rollback to closing;
select pg_temp.check_directory((select count(*)=0 from public.organization_data_view_receipts where org_id=public.fixture_table_export_id(1)),'discovery creates no mutation receipts');
select actual_role,count(*) from directory_assertions group by actual_role order by actual_role;
rollback;
