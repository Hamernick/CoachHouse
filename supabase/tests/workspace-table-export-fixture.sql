\set ON_ERROR_STOP on
-- Never point this fixture at an existing data/AI preservation database.
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_table_export_20261114'
   or current_setting('coach_house.fixture',true) is distinct from 'p01-table-export-20261114'
   or inet_server_addr() is not null or to_regclass('public.organizations') is not null
   or (select count(*) from pg_roles where rolname in('anon','authenticated','service_role'))<>3 then
   raise exception 'Fresh marked native table-export database and existing roles required'; end if;
end $$;
\ir workspace-sheet-data-views-fixture.sql
\ir ../migrations/20261111150000_workspace_table_analysis_snapshot.sql
\ir ../migrations/20261114220000_workspace_table_export.sql
set check_function_bodies=on;
begin;
create function public.fixture_table_export_id(n integer) returns uuid language sql immutable as $$
 select ('e0100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(id,email,email_confirmed_at)
 select public.fixture_table_export_id(n),'table-export-'||n||'@fixture.invalid',now() from generate_series(1,9)n;
insert into public.profiles(id,role)
 select public.fixture_table_export_id(n),case when n=6 then 'admin' else 'member' end from generate_series(1,9)n;
insert into public.organizations(user_id,profile) values
 (public.fixture_table_export_id(1),'{"name":"Synthetic export organization"}'),
 (public.fixture_table_export_id(2),'{"name":"Other synthetic organization"}');
insert into public.organization_memberships(org_id,member_id,role) values
 (public.fixture_table_export_id(1),public.fixture_table_export_id(3),'admin'),
 (public.fixture_table_export_id(1),public.fixture_table_export_id(4),'staff'),
 (public.fixture_table_export_id(1),public.fixture_table_export_id(5),'member'),
 (public.fixture_table_export_id(2),public.fixture_table_export_id(7),'admin'),
 (public.fixture_table_export_id(1),public.fixture_table_export_id(8),'admin'),
 (public.fixture_table_export_id(1),public.fixture_table_export_id(9),'owner');
insert into public.subscriptions(user_id,status,stripe_subscription_id,metadata)
 values(public.fixture_table_export_id(1),'active','local-synthetic-export-team','{}');
insert into public.organization_data_tables(id,org_id,name,columns,provenance)
 select public.fixture_table_export_id(9+n),public.fixture_table_export_id(n),'Synthetic table',
 '[{"key":"label","label":"Label","type":"text","options":[],"writable":true},{"key":"amount","label":"Amount","type":"number","options":[],"writable":true}]',
 '{"kind":"synthetic_fixture"}' from generate_series(1,2)n;
insert into public.organization_data_views(id,org_id,name,source,table_id,config)
 select public.fixture_table_export_id(19+n),public.fixture_table_export_id(n),'Synthetic native view','table',public.fixture_table_export_id(9+n),
 '{"columns":["label","amount"],"filter":null,"sort":{"column":"label","direction":"asc"}}' from generate_series(1,2)n;
insert into public.organization_data_views(id,org_id,name,source,config)
 values(public.fixture_table_export_id(22),public.fixture_table_export_id(1),'Non-native projects','projects',
 '{"columns":["title"],"filter":null,"sort":{"column":"title","direction":"asc"}}');
insert into public.organization_data_views(id,org_id,name,source,config,sheet_source,sheet_header_hash)
 values(public.fixture_table_export_id(23),public.fixture_table_export_id(1),'Non-native linked sheet','sheets',
 '{"columns":["column_1"],"filter":null,"sort":{"column":"column_1","direction":"asc"}}',
 '{"spreadsheetId":"synthetic_no_provider","sheetId":0,"startRow":1,"rowCount":2,"startColumn":1,"columnCount":1}',repeat('a',64));
insert into public.organization_data_rows(id,org_id,table_id,values)
 select public.fixture_table_export_id(n),public.fixture_table_export_id(1),public.fixture_table_export_id(10),
 jsonb_build_object('label',case when n<32 then 'alpha' else 'beta' end,'amount',n) from generate_series(30,64)n;
commit;
