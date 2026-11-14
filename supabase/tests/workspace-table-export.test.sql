\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_table_export_20261114'
   or current_setting('coach_house.fixture',true) is distinct from 'p01-table-export-20261114'
   or inet_server_addr() is not null then raise exception 'Wrong table export fixture'; end if;
end $$;
create temporary table export_assertions(label text,actual_role text);
create temporary table export_snapshot(value jsonb);
grant all on export_assertions,export_snapshot to authenticated,anon,service_role;
create function pg_temp.check_export(ok boolean,label text) returns void language plpgsql as $$
begin
 if ok is distinct from true then raise exception 'Export assertion: %',label; end if;
 raise notice 'Export proof [%]: %',current_user,label;
 insert into export_assertions values(label,current_user);
end $$;
create function pg_temp.export_call(view_id integer default 20,table_id integer default 10,revision integer default 1,org_id integer default 1)
 returns jsonb language sql as $$
 select public.export_workspace_table_snapshot(public.fixture_table_export_id(org_id),public.fixture_table_export_id(view_id),public.fixture_table_export_id(table_id),revision);
$$;
create function pg_temp.export_denied(statement text,expected text,label text) returns void language plpgsql as $$
begin
 begin execute statement; raise exception 'Unexpected export success';
 exception when others then if sqlstate<>expected then raise; end if; end;
 perform pg_temp.check_export(true,label);
end $$;
select pg_temp.check_export(has_function_privilege('authenticated','public.export_workspace_table_snapshot(uuid,uuid,uuid,integer)','EXECUTE')
 and not has_function_privilege('anon','public.export_workspace_table_snapshot(uuid,uuid,uuid,integer)','EXECUTE')
 and not has_function_privilege('service_role','public.export_workspace_table_snapshot(uuid,uuid,uuid,integer)','EXECUTE'),'narrow RPC ACL');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
set local role authenticated;
insert into export_snapshot values(pg_temp.export_call());
select pg_temp.check_export(current_user='authenticated' and (select value->'complete'='true'::jsonb
 and value->>'total'='35' and jsonb_array_length(value->'rows')=35 from export_snapshot),'actual owner gets complete selection beyond one page');
select pg_temp.check_export((select sum((r->'values'->>'amount')::integer)=1645
 from export_snapshot,jsonb_array_elements(value->'rows')r),'snapshot contains every selected row exactly once');
select pg_temp.export_denied('select pg_temp.export_call(20,11)','40001','expected table binding');
select pg_temp.export_denied('select pg_temp.export_call(20,10,2)','40001','expected view revision');
select pg_temp.export_denied('select pg_temp.export_call(20,10,0)','22023','invalid revision');
select pg_temp.export_denied('select pg_temp.export_call(21,11,1,2)','42501','wrong organization');
select pg_temp.export_denied('select pg_temp.export_call(21,11)','42501','foreign view');
select pg_temp.export_denied('select pg_temp.export_call(22)','42501','projects are not native export');
select pg_temp.export_denied('select pg_temp.export_call(23)','42501','linked Sheets never fall back');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000003';
select pg_temp.check_export(pg_temp.export_call()=(select value from export_snapshot),'current organization admin allowed');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000004';
select pg_temp.check_export(public.read_workspace_table_analysis(public.fixture_table_export_id(1),public.fixture_table_export_id(20))->>'total'='35','staff ordinary read unchanged');
select pg_temp.export_denied('select pg_temp.export_call()','42501','staff export denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000005';
select pg_temp.export_denied('select pg_temp.export_call()','42501','read-only member export denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000006';
select pg_temp.check_export(public.is_admin(),'unrelated platform admin fixture');
select pg_temp.export_denied('select pg_temp.export_call()','42501','platform admin shortcut denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000007';
select pg_temp.export_denied('select pg_temp.export_call()','42501','other organization admin denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000009';
select pg_temp.export_denied('select pg_temp.export_call()','42501','membership label is not canonical ownership');
set local request.jwt.claim.sub='';
select pg_temp.export_denied('select pg_temp.export_call()','42501','missing authenticated actor denied');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
reset role;
set local role anon;
select pg_temp.export_denied('select pg_temp.export_call()','42501','actual anon denied despite owner JWT subject');
reset role;
set local role service_role;
select pg_temp.export_denied('select pg_temp.export_call()','42501','actual service role denied despite owner JWT subject');
reset role;
savepoint revoke_admin;
delete from public.organization_memberships where org_id=public.fixture_table_export_id(1) and member_id=public.fixture_table_export_id(3);
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000003';
set local role authenticated;
select pg_temp.export_denied('select pg_temp.export_call()','42501','revoked admin cannot reuse earlier snapshot authority');
rollback to revoke_admin;
savepoint changed_view;
update public.organization_data_views set config=jsonb_set(config,'{filter}','{"column":"label","value":"alpha"}'),revision=2 where id=public.fixture_table_export_id(20);
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.export_denied('select pg_temp.export_call()','40001','saved filter revision drift');
select pg_temp.check_export(pg_temp.export_call(20,10,2)->>'total'='2','complete filtered native selection');
rollback to changed_view;
savepoint bounded_rows;
delete from public.organization_data_rows where org_id=public.fixture_table_export_id(1);
insert into public.organization_data_rows(id,org_id,table_id,values)
 select public.fixture_table_export_id(n),public.fixture_table_export_id(1),public.fixture_table_export_id(10),jsonb_build_object('label','row','amount',n) from generate_series(1000,1499)n;
set local role authenticated;
select pg_temp.check_export(pg_temp.export_call()->>'total'='500','500-row complete boundary accepted');
reset role;
insert into public.organization_data_rows(id,org_id,table_id,values)
 values(public.fixture_table_export_id(1500),public.fixture_table_export_id(1),public.fixture_table_export_id(10),'{"label":"extra","amount":1500}');
set local role authenticated;
select pg_temp.export_denied('select pg_temp.export_call()','22023','501 rows never truncated');
reset role;
delete from public.organization_data_rows where id=public.fixture_table_export_id(1500);
update public.organization_data_rows set values=jsonb_build_object('label',repeat('x',2000),'amount',1) where org_id=public.fixture_table_export_id(1);
set local role authenticated;
select pg_temp.export_denied('select pg_temp.export_call()','22023','one-megabyte complete snapshot limit');
rollback to bounded_rows;
savepoint closing;
insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
 values(public.fixture_table_export_id(1),'closing',1,gen_random_uuid(),now()-interval '24 hours',now()+interval '696 hours');
set local role authenticated;
select pg_temp.check_export(pg_temp.export_call()->>'total'='35','owner within existing closure export window');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000003';
select pg_temp.check_export(pg_temp.export_call()->>'total'='35','admin within existing closure export window');
reset role;
update public.organization_closures set requested_at=now()-interval '744 hours',export_until=now()-interval '24 hours' where org_id=public.fixture_table_export_id(1);
set local role authenticated;
select pg_temp.export_denied('select pg_temp.export_call()','42501','admin denied after export window');
set local request.jwt.claim.sub='e0100000-0000-4000-8000-000000000001';
select pg_temp.export_denied('select pg_temp.export_call()','42501','owner denied after export window');
rollback to closing;
select pg_temp.check_export((select count(*)=0 from public.organization_data_view_receipts where org_id=public.fixture_table_export_id(1)),'export never creates mutation receipts');
select actual_role,count(*) from export_assertions group by actual_role order by actual_role;
rollback;
