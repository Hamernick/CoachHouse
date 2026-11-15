\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_note_sources_20261114'
   or current_setting('coach_house.fixture',true) is distinct from 'p01-note-sources-20261114'
   or inet_server_addr() is not null or to_regclass('public.organizations') is not null
   or (select count(*) from pg_roles where rolname in('anon','authenticated','service_role') and not rolsuper)<>3 then
   raise exception 'Fresh marked note-source database and existing non-superuser roles required'; end if;
end $$;
-- Reuse qualified synthetic organization/closure prerequisites; no provider use.
\ir workspace-sheet-data-views-fixture.sql
\ir ../migrations/20261103230000_organization_closure_read_only.sql
-- Exact actor binding from 20260921002000; fixture auth.role uses actual SET ROLE.
create or replace function public.organization_activity_actor_id()
returns uuid language sql stable set search_path='' as $$
 select case when auth.role()='service_role'
   then (nullif(current_setting('request.headers',true),'')::jsonb->>'x-coach-house-actor-id')::uuid
   else auth.uid() end;
$$;
revoke all on function public.organization_activity_actor_id() from public,anon,authenticated,service_role;
\ir ../migrations/20261114230000_independent_note_sources.sql
\ir ../migrations/20261115100000_workspace_note_owner_access.sql
\ir ../migrations/20261115103000_workspace_note_create_replay.sql
set check_function_bodies=on;
create function public.fixture_note_id(n integer) returns uuid language sql immutable as $$
 select ('e0200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(id,email,email_confirmed_at)
 select public.fixture_note_id(n),'note-source-'||n||'@fixture.invalid',now() from generate_series(1,10)n;
insert into public.profiles(id,role)
 select public.fixture_note_id(n),case when n=9 then 'admin' else 'member' end from generate_series(1,10)n;
insert into public.organizations(user_id,profile) values
 (public.fixture_note_id(1),'{"name":"Synthetic standalone notes"}'),
 (public.fixture_note_id(2),'{"name":"Other synthetic organization"}');
insert into public.organization_memberships(org_id,member_id,role) values
 (public.fixture_note_id(1),public.fixture_note_id(3),'admin'),
 (public.fixture_note_id(1),public.fixture_note_id(4),'staff'),
 (public.fixture_note_id(1),public.fixture_note_id(5),'member'),
 (public.fixture_note_id(1),public.fixture_note_id(6),'board'),
 (public.fixture_note_id(2),public.fixture_note_id(7),'admin'),
 (public.fixture_note_id(1),public.fixture_note_id(10),'owner');
insert into public.platform_staff_members(user_id,access_level) values(public.fixture_note_id(8),'developer');
-- No subscription, graph, canvas, chat, source grant or external account seeded.
