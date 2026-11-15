\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'workspace_sharing_fixture_p01_note_placements_20261115'
 or current_setting('coach_house.fixture',true) is distinct from 'p01-note-placements-20261115'
 or inet_server_addr() is not null or to_regclass('public.organizations') is not null
 or (select count(*) from pg_roles where rolname in('anon','authenticated','service_role') and not rolsuper)<>3 then
 raise exception 'Fresh owned note-placement database and existing real roles required';end if;
end $$;
\ir independent-form-sources-fixture.sql
\ir ../migrations/20261114230000_independent_note_sources.sql
\ir ../migrations/20261115100000_workspace_note_owner_access.sql
\ir ../migrations/20261115103000_workspace_note_create_replay.sql
\ir ../migrations/20261115120000_independent_note_placements.sql
\ir ../migrations/20261115120100_note_placement_canvas_guards.sql
-- Actual SET ROLE, not owner execution decorated with a JWT claim.
create or replace function auth.role() returns text language sql stable as $$
 select nullif(current_setting('role',true),'none');
$$;
grant usage on schema public,auth to anon,authenticated,service_role;
grant execute on function auth.role(),auth.uid() to anon,authenticated,service_role;
revoke all on function public.organization_activity_actor_id() from public,anon,authenticated,service_role;
set check_function_bodies=on;
create function public.fixture_np_id(n integer) returns uuid language sql immutable as $$
 select ('e0300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(id,email,email_confirmed_at) select public.fixture_np_id(n),'note-placement-'||n||'@fixture.invalid',now() from generate_series(1,6)n;
insert into public.profiles(id) select public.fixture_np_id(n) from generate_series(1,6)n;
insert into public.organizations(user_id,profile) values(public.fixture_np_id(1),'{"name":"Synthetic note placements"}');
insert into public.organization_memberships(org_id,member_id,role) values
 (public.fixture_np_id(1),public.fixture_np_id(2),'admin'),(public.fixture_np_id(1),public.fixture_np_id(3),'member'),
 (public.fixture_np_id(1),public.fixture_np_id(4),'staff'),(public.fixture_np_id(1),public.fixture_np_id(5),'board');
insert into public.organization_workspace_boards(org_id,state,updated_by) values(public.fixture_np_id(1),jsonb_build_object(
 'particleGraph',jsonb_build_object('schemaVersion',1,'workspaceId',public.fixture_np_id(1),'revision',0,'minimumBaseRevision',0,'rootId',null,'particles','[]'::jsonb,'connections','[]'::jsonb,'receipts','[]'::jsonb),
 'privateNeighbor','preserve','workspaceCatalog',jsonb_build_object('version',1,'defaultName','Home','entries',jsonb_build_array(jsonb_build_object('id',public.fixture_np_id(9),'name','Private','state','{}'::jsonb)))),public.fixture_np_id(1));
