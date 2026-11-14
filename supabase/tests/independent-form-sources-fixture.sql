\set ON_ERROR_STOP on
-- Native disposable PostgreSQL only. Reuses the established synthetic sharing
-- parents, then installs the actual latest form, closure and canvas functions.
\ir organization-closure-fixture.sql
\ir ../migrations/20261103070000_unpublished_form_collaboration.sql
\ir ../migrations/20261103080000_organization_closure_restore_replay.sql
\ir ../migrations/20261103090000_organization_suppression_capture.sql
\ir ../migrations/20261103100000_organization_suppression_history_replay.sql
\ir ../migrations/20261103110000_organization_form_invitation_suppression.sql
\ir ../migrations/20261103120000_organization_form_reviewer_suppression.sql
\ir ../migrations/20261103130000_organization_form_reviewer_history_replay.sql
\ir ../migrations/20261103140000_organization_form_manager_invalidation.sql
\ir ../migrations/20261103150000_organization_form_primary_manager_suppression.sql
\ir ../migrations/20261103160000_organization_form_primary_authority_fence.sql
\ir ../migrations/20261103230000_organization_closure_read_only.sql
\ir ../migrations/20261103240000_organization_form_business_conflicts.sql
\ir ../migrations/20261113010000_organization_form_response_export.sql

create function auth.role() returns text language sql stable as $$
 select nullif(current_setting('request.jwt.claim.role',true),'');
$$;
alter table public.organization_memberships add column created_at timestamptz not null default now();
create table public.profiles(id uuid primary key references auth.users(id));
insert into public.profiles select id from auth.users;
create table public.platform_staff_members(user_id uuid primary key,access_level text);
-- Actual board CAS timestamp columns/trigger, absent from the small base fixture.
alter table public.organization_workspace_boards
 add column created_at timestamptz not null default timezone('utc',now()),
 add column updated_at timestamptz not null default timezone('utc',now());
create or replace function public.handle_updated_at() returns trigger language plpgsql set search_path=public as $$
begin new.updated_at=timezone('utc',now()); return new; end $$;
create trigger set_updated_at_organization_workspace_boards before update on public.organization_workspace_boards
 for each row execute function public.handle_updated_at();
create table public.workspace_source_audiences (
  org_id uuid not null references public.organizations(user_id) on delete cascade,
  canvas_id text not null check (canvas_id='default' or canvas_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  revision bigint not null default 0 check (revision>=0),
  primary key(org_id,canvas_id)
);
create table public.workspace_source_audience_members (
  org_id uuid not null,
  canvas_id text not null,
  member_id uuid not null references public.profiles(id) on delete cascade,
  membership_created_at timestamptz not null,
  capability text not null check (capability in ('view','edit','manage')),
  primary key(org_id,canvas_id,member_id),
  foreign key(org_id,canvas_id) references public.workspace_source_audiences on delete cascade
);
alter table public.workspace_source_audiences add column canvas_private boolean not null default false;

-- Exact definition from 20260921002000_preserve_document_activity_actor.sql
create or replace function public.organization_activity_actor_id()
returns uuid language sql stable set search_path = '' as $$
  select case when auth.role() = 'service_role'
    then (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-coach-house-actor-id')::uuid
    else auth.uid()
  end;
$$;

-- Exact definition from 20261106130000_workspace_particle_origin_readers.sql
create function public.can_read_workspace_particle_origins(p_org_id uuid,p_actor_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select p_actor_id is not null
  and exists(select 1 from public.organizations where user_id=p_org_id)
  and public.organization_closure_read_window(p_org_id)
  and (p_org_id=p_actor_id
    or exists(select 1 from public.organization_memberships where org_id=p_org_id and member_id=p_actor_id)
    or exists(select 1 from public.platform_staff_members where user_id=p_actor_id and access_level='developer'));
$$;

-- Exact definition from 20261107120000_workspace_source_audiences.sql
create function public.workspace_source_scope_exists(p_org uuid,p_canvas text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare state jsonb; catalog jsonb;
begin
  select b.state into state from public.organization_workspace_boards b where org_id=p_org;
  if not found or jsonb_typeof(state) is distinct from 'object' then return false; end if;
  catalog:=state->'workspaceCatalog';
  if catalog is null then return p_canvas='default'; end if;
  if jsonb_typeof(catalog) is distinct from 'object' or catalog->'version' is distinct from '1'::jsonb
    or jsonb_typeof(catalog->'entries') is distinct from 'array' then return false; end if;
  if p_canvas='default' then return coalesce(catalog->'defaultDeleted','false'::jsonb)='false'::jsonb; end if;
  return (select count(*)=1 from jsonb_array_elements(catalog->'entries') e where e->>'id'=p_canvas);
end $$;

-- Exact definition from 20261107180000_workspace_canvas_isolation.sql
create function public.workspace_canvas_actor_can(p_org uuid,p_canvas text,p_actor uuid,p_capability text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_actor is not null and p_capability in ('view','edit','manage')
  and public.can_read_workspace_particle_origins(p_org,p_actor)
  and (not exists(select 1 from public.workspace_source_audiences where org_id=p_org and canvas_id=p_canvas and canvas_private)
   or p_actor=p_org
   or exists(select 1 from public.workspace_source_audience_members a
    join public.organization_memberships m on m.org_id=a.org_id and m.member_id=a.member_id and m.created_at=a.membership_created_at
    where a.org_id=p_org and a.canvas_id=p_canvas and a.member_id=p_actor
     and case p_capability when 'view' then true when 'edit' then a.capability in ('edit','manage') else a.capability='manage' end));
$$;

-- Exact definition from 20261107180000_workspace_canvas_isolation.sql
create function public.project_workspace_canvas_audience(p_org uuid,p_state jsonb,p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare catalog jsonb; entries jsonb; root jsonb;
begin
 if not public.can_read_workspace_particle_origins(p_org,p_actor) then
  raise exception 'Workspace access required.' using errcode='42501'; end if;
 if not exists(select 1 from public.workspace_source_audiences a where a.org_id=p_org and a.canvas_private
  and not public.workspace_canvas_actor_can(p_org,a.canvas_id,p_actor,'view')) then return p_state; end if;
 if jsonb_typeof(p_state) is distinct from 'object' then
  raise exception 'Invalid workspace catalog.' using errcode='22023'; end if;
 catalog:=p_state->'workspaceCatalog';
 if catalog is null then catalog:='{"version":1,"defaultName":"Main workspace","entries":[]}'; end if;
 if jsonb_typeof(catalog) is distinct from 'object' or catalog->'version' is distinct from '1'::jsonb
  or jsonb_typeof(catalog->'entries') is distinct from 'array' then
  raise exception 'Invalid workspace catalog.' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(catalog->'entries') e
  where jsonb_typeof(e) is distinct from 'object' or e->>'id' is null)
  or exists(select 1 from jsonb_array_elements(catalog->'entries') e group by e->>'id' having count(*)>1) then
  raise exception 'Invalid workspace catalog.' using errcode='22023'; end if;
 select coalesce(jsonb_agg(e order by n),'[]'::jsonb) into entries
  from jsonb_array_elements(catalog->'entries') with ordinality x(e,n)
  where public.workspace_canvas_actor_can(p_org,e->>'id',p_actor,'view');
 root:=p_state-'workspaceCatalog';
 if not public.workspace_canvas_actor_can(p_org,'default',p_actor,'view') then
  -- Remove all default-canvas fields and its name; a tombstone prevents seeding.
  root:='{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}}';
  catalog:=jsonb_build_object('version',1,'defaultName','Workspace','defaultDeleted',true,'entries',entries);
 else
  -- Catalog extensions may contain cross-canvas metadata; expose only its contract.
  catalog:=jsonb_build_object('version',1,'defaultName',catalog->'defaultName','defaultDeleted',coalesce(catalog->'defaultDeleted','false'::jsonb),'entries',entries);
 end if;
 return root||jsonb_build_object('workspaceCatalog',catalog);
end $$;

-- Exact definition from 20261106150000_workspace_particle_source_reads.sql
create function public.read_workspace_particle_board_for_projection(p_org_id uuid,p_actor_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
  or p_actor_id is distinct from public.organization_activity_actor_id()
  or not public.can_read_workspace_particle_origins(p_org_id,p_actor_id) then
  raise exception 'Board projection access required.' using errcode='42501';
 end if;
 return (select jsonb_build_object('state',state) from public.organization_workspace_boards where org_id=p_org_id);
end;
$$;

-- Exact definition from 20261107180000_workspace_canvas_isolation.sql
create function public.read_workspace_canvas_projection(p_org_id uuid,p_actor_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare canonical jsonb;
begin
 -- Reuse exact verified-actor/parent admission; canonical RPC remains separate
 -- for trusted CAS compilers. This projection must never become a save snapshot.
 canonical:=public.read_workspace_particle_board_for_projection(p_org_id,p_actor_id);
 if canonical is null then return null; end if;
 return jsonb_build_object('state',public.project_workspace_canvas_audience(p_org_id,canonical->'state',p_actor_id));
end $$;

revoke all on function public.read_workspace_particle_board_for_projection(uuid,uuid),public.read_workspace_canvas_projection(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_workspace_particle_board_for_projection(uuid,uuid),public.read_workspace_canvas_projection(uuid,uuid) to service_role;

create function public.guard_workspace_canvas_write() returns trigger
language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; scope record; before_canvas jsonb; after_canvas jsonb; next_state jsonb; required text;
begin
 if tg_op='INSERT' then org:=new.org_id; else org:=old.org_id; end if;
 if not exists(select 1 from public.workspace_source_audiences where org_id=org and canvas_private) then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 -- Database administration is not an application actor. App/service writes all
 -- require verified actor headers and current parent access, including no-ops.
 if auth.role() not in ('authenticated','service_role') then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 actor:=public.organization_activity_actor_id();
 if actor is null or not public.can_read_workspace_particle_origins(org,actor) then
  raise exception 'Workspace access required.' using errcode='42501'; end if;
 if tg_op='UPDATE' and new.org_id is distinct from old.org_id then
  raise exception 'Workspace audience access required.' using errcode='42501'; end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Workspace permission changed; retry.' using errcode='40001'; end if;
 perform 1 from public.organizations where user_id=org for share nowait;
 next_state:=case when tg_op='DELETE' then null else new.state end;
 if next_state is not null and exists(select 1 from jsonb_array_elements(coalesce(next_state#>'{workspaceCatalog,entries}','[]'::jsonb)) e
  group by e->>'id' having count(*)>1 or e->>'id' is null) then
  raise exception 'Invalid workspace catalog.' using errcode='22023'; end if;
 for scope in select canvas_id from public.workspace_source_audiences where org_id=org and canvas_private loop
  if scope.canvas_id='default' then
   before_canvas:=case when tg_op='INSERT' then null else old.state-'workspaceCatalog' end;
   after_canvas:=next_state-'workspaceCatalog';
   required:=case when tg_op='DELETE' or
    old.state#>'{workspaceCatalog,defaultName}' is distinct from next_state#>'{workspaceCatalog,defaultName}' or
    old.state#>'{workspaceCatalog,defaultDeleted}' is distinct from next_state#>'{workspaceCatalog,defaultDeleted}' then 'manage' else 'edit' end;
  else
   select e into before_canvas from jsonb_array_elements(coalesce(old.state#>'{workspaceCatalog,entries}','[]'::jsonb)) e where e->>'id'=scope.canvas_id;
   select e into after_canvas from jsonb_array_elements(coalesce(next_state#>'{workspaceCatalog,entries}','[]'::jsonb)) e where e->>'id'=scope.canvas_id;
   required:=case when after_canvas is null or before_canvas is null or
    (before_canvas-array['state','updatedAt']) is distinct from (after_canvas-array['state','updatedAt']) then 'manage' else 'edit' end;
  end if;
  if (before_canvas is distinct from after_canvas or required='manage')
   and not public.workspace_canvas_actor_can(org,scope.canvas_id,actor,required) then
   raise exception 'Workspace audience access required.' using errcode='42501'; end if;
 end loop;
 if tg_op='DELETE' then return old; else return new; end if;
exception when lock_not_available then
 raise exception 'Workspace permission is changing; retry.' using errcode='40001';
end $$;
create trigger a_workspace_canvas_write after insert or update on public.organization_workspace_boards for each row execute function public.guard_workspace_canvas_write();
create trigger a_workspace_canvas_delete before delete on public.organization_workspace_boards for each row execute function public.guard_workspace_canvas_write();
create function public.workspace_page_canvas_manager(p_org uuid,p_canvas uuid,p_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.workspace_canvas_actor_can(p_org,coalesce(p_canvas::text,'default'),p_actor,'manage')
 and (p_actor=p_org or exists(select 1 from public.organization_memberships
  where org_id=p_org and member_id=p_actor and role in ('owner','admin','staff')));
$$;
do $$ declare d text; begin
 d:=pg_get_functiondef('public.commit_workspace_page(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid,jsonb,jsonb,jsonb)'::regprocedure);
 if strpos(d,'perform public.guard_organization_closure(p_org_id);')=0 then raise exception 'Expected closure publication fence'; end if;
 execute replace(d,'perform public.guard_organization_closure(p_org_id);',
 'perform public.guard_organization_closure(p_org_id); if not public.workspace_page_canvas_manager(p_org_id,p_canvas_id,p_actor_id) then raise exception ''Page management unavailable.'' using errcode=''42501'';end if;');
end $$;

create function public.filter_workspace_page_management_canvases(p_org_id uuid,p_actor_id uuid,p_canvas_ids text[])
returns text[] language plpgsql stable security definer set search_path='' as $$
declare result text[];
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
  or p_actor_id is distinct from public.organization_activity_actor_id() then
  raise exception 'Verified page actor required.' using errcode='42501';end if;
 if not public.can_read_workspace_particle_origins(p_org_id,p_actor_id) then
  raise exception 'Page management unavailable.' using errcode='42501';end if;
 if p_canvas_ids is null or cardinality(p_canvas_ids)>50 or array_position(p_canvas_ids,null) is not null then
  raise exception 'Invalid page canvases.' using errcode='22023';end if;
 select coalesce(array_agg(distinct canvas),'{}'::text[]) into result from unnest(p_canvas_ids) canvas
 where public.workspace_page_canvas_manager(p_org_id,nullif(canvas,'default')::uuid,p_actor_id);
 return result;
end $$;
revoke all on function public.filter_workspace_page_management_canvases(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.filter_workspace_page_management_canvases(uuid,uuid,text[]) to service_role;
\ir ../migrations/20261106190000_workspace_board_editor_commit.sql

-- Establish a populated legacy form/version/response before the forward migration.
select public.fixture_form_publish(0,'publish',80,4);
select public.fixture_form_command('submit');

select public.organization_form_review_access(public.fixture_form_id(4),jsonb_build_object('action','grant_reviewer','versionId',public.fixture_form_id(80),
 'email','person3@example.org','role','edit','operationId',public.fixture_form_id(700),'expectedRevision',(select access_revision from public.organization_forms where id=public.fixture_form_id(20))));
select public.organization_form_viewer_access(public.fixture_form_id(4),jsonb_build_object('action','invite_viewer','versionId',public.fixture_form_id(80),
 'email','person2@example.org','responsePermission','edit','operationId',public.fixture_form_id(701),'expectedRevision',(select access_revision from public.organization_forms where id=public.fixture_form_id(20))));
select public.organization_form_viewer_access(public.fixture_form_id(2),jsonb_build_object('action','accept_viewer','versionId',public.fixture_form_id(80),'invitationId',public.fixture_form_id(701)));
create table public.fixture_old_source_operation(command jsonb,receipt jsonb);
do $$ declare source jsonb; command jsonb; begin
 source:=public.organization_form_source_command(public.fixture_form_id(4),jsonb_build_object('action','read_form_source','versionId',public.fixture_form_id(80)));
 command:=jsonb_build_object('action','save_form_source','versionId',public.fixture_form_id(80),'operationId',public.fixture_form_id(710),
  'expectedRevision',source->'revision','content',source-array['formId','revision']);
 insert into public.fixture_old_source_operation values(command,public.organization_form_source_command(public.fixture_form_id(4),command));
end $$;

create table public.fixture_form_before as select
 (select jsonb_agg(to_jsonb(f) order by id) from public.organization_forms f) forms,
 (select jsonb_agg(to_jsonb(v) order by id) from public.organization_form_versions v) versions,
 (select jsonb_agg(to_jsonb(r) order by id) from public.organization_form_responses r) responses,
 (select jsonb_agg(to_jsonb(g) order by member_id) from public.organization_form_reviewers g) reviewers,
 (select jsonb_agg(to_jsonb(g) order by id) from public.organization_form_viewer_invitations g) invitations,
 (select jsonb_agg(to_jsonb(o) order by operation_id) from public.organization_form_source_operations o) operations;
-- Inspect the actual assembled latest bodies, including textual history patches.
select oid::regprocedure::text,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')
 from pg_proc where pronamespace='public'::regnamespace and proname in
 ('organization_form_source_command','organization_form_source_command_before_closure','guard_workspace_form_sources',
  'organization_form_viewer_access_before_closure','organization_form_recovery_before_closure','commit_workspace_page_before_closure');
\ir ../migrations/20261113040000_independent_form_sources.sql

-- Connected page-service provenance reader prerequisites. These are the exact
-- relevant production definitions from 20261022120000, 20261106100000,
-- 20261106120000 + the 20261106130000 authority amendment, 20261106140000,
-- and 20261107110000. No synthetic empty readers or source-access fallback.
begin;
create function public.ai_credit_immutable() returns trigger language plpgsql as $$
begin raise exception 'AI ledger history is immutable'; end $$;
create table public.workspace_particle_ai_origins (
 org_id uuid not null,
 record_id text not null check(length(record_id) between 45 and 125),
 run_id uuid not null,
 dependencies jsonb,
 captured_at timestamptz not null default clock_timestamp(),
 primary key(org_id,record_id,run_id),
 check(dependencies is null or (jsonb_typeof(dependencies)='object' and octet_length(dependencies::text)<=150000))
);
alter table public.workspace_particle_ai_origins enable row level security;
alter table public.workspace_particle_ai_origins force row level security;
revoke all on public.workspace_particle_ai_origins from public,anon,authenticated,service_role;
-- No cascade from mutable plan membership, chat presentation, or source rows.
create trigger workspace_particle_ai_origins_immutable before update or delete on public.workspace_particle_ai_origins
 for each row execute function public.ai_credit_immutable();
create trigger workspace_particle_ai_origins_retained before truncate on public.workspace_particle_ai_origins
 for each statement execute function public.ai_credit_immutable();

create function public.workspace_particle_array(value jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select case when jsonb_typeof(value)='array' then value else '[]'::jsonb end;
$$;
create or replace function public.read_workspace_particle_ai_files(p_org_id uuid,p_actor_id uuid,p_record_ids text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
  or p_actor_id is distinct from public.organization_activity_actor_id()
  or not public.can_read_workspace_particle_origins(p_org_id,p_actor_id) then
  raise exception 'Particle source access denied.' using errcode='42501';end if;
 if p_record_ids is null or cardinality(p_record_ids)>500 or exists(select 1 from unnest(p_record_ids) id where id is null or length(id)>125) then
  raise exception 'Invalid particle source request.' using errcode='22023';end if;
 return (with recursive reachable(root_id,record_id) as (
  select distinct record_id,record_id from public.workspace_particle_ai_origins
   where org_id=p_org_id and record_id=any(p_record_ids)
  union
  -- UNION deduplicates each root/record pair, terminating cycles and diamonds.
  -- Every hop stays in this organization. Never resolve a dependency by title.
  select r.root_id,dependency.id from reachable r
   join public.workspace_particle_ai_origins o on o.org_id=p_org_id and o.record_id=r.record_id
   cross join lateral (
    select entry->>'id' as id from jsonb_array_elements(case when jsonb_typeof(o.dependencies->'records')='array' then o.dependencies->'records' else '[]'::jsonb end) entry
    union
    select value from jsonb_array_elements_text(case when jsonb_typeof(o.dependencies->'contextParticleIds')='array' then o.dependencies->'contextParticleIds' else '[]'::jsonb end)
   ) dependency
   where dependency.id like 'particle:%'
 ), origins as (
  select r.root_id as record_id,o.dependencies from reachable r
   join public.workspace_particle_ai_origins o on o.org_id=p_org_id and o.record_id=r.record_id
 ), files as (
  select record_id,value as file_id from origins cross join lateral jsonb_array_elements_text(case when jsonb_typeof(dependencies->'nativeFileIds')='array' then dependencies->'nativeFileIds' else '[]'::jsonb end)
  union
  select record_id,substr(value->>'id',6) from origins cross join lateral jsonb_array_elements(case when jsonb_typeof(dependencies->'records')='array' then dependencies->'records' else '[]'::jsonb end)
   where value->>'id' like 'file:%'
 ), records as (
  select record_id,
   -- Recorded transitive inputs are conservative unions across retained runs.
   -- Missing historical/implicit inputs still prevent completeness claims.
   false as complete,
   coalesce((select jsonb_agg(distinct file_id order by file_id) from files where files.record_id=o.record_id
    and file_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),'[]'::jsonb) as file_ids
  from origins o group by record_id
 ) select coalesce(jsonb_agg(jsonb_build_object('id',record_id,'fileIds',file_ids,'complete',complete) order by record_id),'[]'::jsonb) from records);
end $$;
revoke all on function public.read_workspace_particle_ai_files(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.read_workspace_particle_ai_files(uuid,uuid,text[]) to service_role;
create function public.workspace_particle_document_origins(p_org uuid,p_record_ids text[])
returns table(record_id text,section_id text) language sql stable security definer set search_path='' as $$
 with recursive reachable(root_id,record_id) as (
  select distinct record_id,record_id from public.workspace_particle_ai_origins
   where org_id=p_org and record_id=any(p_record_ids)
  union
  select r.root_id,dependency.id from reachable r
   join public.workspace_particle_ai_origins o on o.org_id=p_org and o.record_id=r.record_id
   cross join lateral (
    select entry->>'id' id from jsonb_array_elements(public.workspace_particle_array(o.dependencies->'records')) entry
    union select value from jsonb_array_elements_text(public.workspace_particle_array(o.dependencies->'contextParticleIds'))
   ) dependency where dependency.id like 'particle:%'
 )
 select distinct r.root_id,regexp_replace(entry->>'id','^(document|roadmap):','')
 from reachable r join public.workspace_particle_ai_origins o on o.org_id=p_org and o.record_id=r.record_id
 cross join lateral jsonb_array_elements(public.workspace_particle_array(o.dependencies->'records')) entry
 where entry->>'id' ~ '^(document|roadmap):';
$$;
revoke all on function public.workspace_particle_document_origins(uuid,text[]) from public,anon,authenticated,service_role;

create function public.read_workspace_particle_ai_documents(p_org_id uuid,p_actor_id uuid,p_record_ids text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
  or p_actor_id is distinct from public.organization_activity_actor_id()
  or not public.can_read_workspace_particle_origins(p_org_id,p_actor_id) then
  raise exception 'Particle source access denied.' using errcode='42501';end if;
 if p_record_ids is null or cardinality(p_record_ids)>500
  or exists(select 1 from unnest(p_record_ids) id where id is null or length(id)>125 or length(id)=0) then
  raise exception 'Invalid particle source request.' using errcode='22023';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',record_id,'documentIds',ids,'complete',false) order by record_id),'[]'::jsonb)
  from (select record_id,jsonb_agg(section_id order by section_id) ids
   from public.workspace_particle_document_origins(p_org_id,p_record_ids) group by record_id) sources);
end $$;
revoke all on function public.read_workspace_particle_ai_documents(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.read_workspace_particle_ai_documents(uuid,uuid,text[]) to service_role;

commit;
