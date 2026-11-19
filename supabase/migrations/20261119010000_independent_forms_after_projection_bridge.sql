-- Install the immutable independent-form contract after the temporary staging
-- projection bridge. No backfill, policy activation, grants to users or row writes.
-- Source SHA256: 173353bcd6fa6be452262622ba8fceda1d337adf00c4a5476dda9d9c31b3950a
-- Sole source transformation: CREATE OR REPLACE for the already-present six-arg
-- board RPC. Its OID/dependencies/owner survive; the original migration is intact.
begin;
do $qualification$
declare pin record;
begin
 if to_regclass('public.organization_workspace_placements') is not null then
  if to_regclass('public.organization_form_canvas_clocks') is null
   or to_regclass('public.organization_form_source_cutovers') is null
   or to_regprocedure('public.organization_form_source_command_legacy(uuid,jsonb)') is null
   or to_regprocedure('public.merge_independent_form_canvas(uuid,text,jsonb,jsonb,jsonb,boolean)') is null then
   raise exception 'Incomplete independent-form installation';
  end if;
  return; -- Normal ordered installations already have the canonical contract.
 end if;
 if to_regclass('public.organization_notes') is not null
  or to_regprocedure('public.commit_workspace_board_before_forms(uuid,uuid,timestamptz,jsonb,jsonb)') is not null
  or exists(select 1 from pg_attribute where attrelid='public.organization_forms'::regclass and attname='draft_content' and not attisdropped) then
  raise exception 'Unsupported independent-source predecessor';
 end if;
 for pin in select * from (values
  ('can_edit_invited_form(uuid,uuid,uuid)','f6c8f4879c00665ffe68d02123b84123','postgres','{postgres=X/postgres}'),
  ('can_edit_organization_form(uuid,uuid,uuid)','c883e51ee1bcc55febeb746814e8675a','postgres','{postgres=X/postgres}'),
  ('can_manage_invited_form(uuid,uuid,uuid)','3becb00a3414ba644472efc20b43507f','postgres','{postgres=X/postgres}'),
  ('commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb,jsonb)','dbf88d2be25a5bc352c46df4d2afb57f','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb)','677fb4a7f75f82d8f2f4ba696e5f6d40','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('commit_workspace_page_before_closure(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamp with time zone,jsonb,jsonb,uuid,jsonb,jsonb,jsonb)','a547ff4764796e2f1c84e204b3a24b89','postgres','{postgres=X/postgres}'),
  ('commit_workspace_page_with_assets(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamp with time zone,jsonb,jsonb,uuid,jsonb,jsonb)','b114ac7ebf615f48e046db019ddb5ecf','postgres','{postgres=X/postgres}'),
  ('commit_workspace_page_without_images(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamp with time zone,jsonb,jsonb,uuid)','c18f946222b83347b93c70b41af0d877','postgres','{postgres=X/postgres}'),
  ('guard_organization_closure(uuid,boolean)','05ca76a9e7e9afba0d450c257bdf4ca3','postgres','{postgres=X/postgres}'),
  ('guard_workspace_form_sources()','546f8f738ce9adf57697b7abe9e23b73','postgres','{postgres=X/postgres}'),
  ('is_active_organization_form_primary(uuid,uuid,uuid)','b31b5a78b11232adca1132a5b9eca5e4','postgres','{postgres=X/postgres}'),
  ('organization_activity_actor_id()','02dea7887dc45d91e5197720b8b1c530','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('organization_form_intake_before_closure(uuid,jsonb)','8ab71aee056a2bd095c3e5efe29e999b','postgres','{postgres=X/postgres}'),
  ('organization_form_recovery_before_closure(uuid,jsonb)','4edc74b6d0f1b6cdd457cbb028d7123c','postgres','{postgres=X/postgres}'),
  ('organization_form_source_command_before_closure(uuid,jsonb)','bba3eb79959287155bc9f9f8b0a6e3bc','postgres','{postgres=X/postgres}'),
  ('organization_form_source_command(uuid,jsonb)','be0f18c501105dfe7c39134e73b1d9ce','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('organization_form_viewer_access_before_closure(uuid,jsonb)','390295ce488f9eed937330c90927bdb5','postgres','{postgres=X/postgres}'),
  ('project_workspace_canvas_audience(uuid,jsonb,uuid)','0ed743614e4c65437f064339fae2e1e8','postgres','{postgres=X/postgres}'),
  ('read_workspace_canvas_projection(uuid,uuid)','8eff94771462ad62661a2443702014c6','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('read_workspace_particle_board_for_projection(uuid,uuid)','cd23ec45aa38de0107b7e37683983b10','postgres','{postgres=X/postgres,service_role=X/postgres}'),
  ('workspace_canvas_actor_can(uuid,text,uuid,text)','485cd16644cd47ba63b1e3ad7d657c30','postgres','{postgres=X/postgres}'),
  ('workspace_form_sources(jsonb)','28924001aa86607ac2dd0cb932195f59','postgres','{postgres=X/postgres}'),
  ('workspace_source_scope_exists(uuid,text)','33ec0c52c8c67cf8ca175a4e7b227329','postgres','{postgres=X/postgres}')
 ) as expected(signature,body_hash,owner_name,acl) loop
  if to_regprocedure(pin.signature) is null or md5(pg_get_functiondef(to_regprocedure(pin.signature)))<>pin.body_hash
   or (select pg_get_userbyid(proowner) from pg_proc where oid=to_regprocedure(pin.signature)) is distinct from pin.owner_name
   or (select proacl::text from pg_proc where oid=to_regprocedure(pin.signature)) is distinct from pin.acl then
   raise exception 'Independent-form predecessor changed: %',pin.signature;
  end if;
 end loop;
 execute $source$

alter table public.organization_forms
 add column draft_content jsonb,
 add column draft_schema_version integer,
 add column draft_revision bigint not null default 0 check(draft_revision>=0),
 add column draft_origin_canvas_id text,
 add column draft_legacy jsonb,
 add column draft_quarantine jsonb,
 add column retired_placement_ids uuid[] not null default '{}',
 add constraint organization_forms_draft_shape check (
  (draft_content is null and draft_schema_version is null) or
  (draft_schema_version=1 and jsonb_typeof(draft_content)='object' and draft_revision>0));

create table public.organization_workspace_placements (
 org_id uuid not null, id uuid not null, canvas_id text not null,
 source_kind text not null default 'workspace_form' check(source_kind='workspace_form'),
 form_id uuid not null, schema_version integer not null default 1 check(schema_version=1),
 revision bigint not null default 0 check(revision between 0 and 9007199254740990),
 layout jsonb not null check(jsonb_typeof(layout)='object'),
 legacy_particle jsonb, created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(org_id,id),
 foreign key(org_id,form_id) references public.organization_forms(org_id,id) on delete cascade,
 check(canvas_id='default' or canvas_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
);
create index organization_workspace_placements_canvas on public.organization_workspace_placements(org_id,canvas_id);
create index organization_workspace_placements_source on public.organization_workspace_placements(org_id,form_id);
-- Absolute canvas freshness for independent forms. Raw graph receipts and node
-- revisions stay on the same timeline; there is no offset or revision rebasing.
create table public.organization_form_canvas_clocks (
 org_id uuid not null references public.organizations(user_id) on delete cascade,
 canvas_id text not null, revision bigint not null check(revision between 0 and 9007199254740990),
 primary key(org_id,canvas_id)
);
alter table public.organization_form_canvas_clocks enable row level security;
alter table public.organization_form_canvas_clocks force row level security;
revoke all on public.organization_form_canvas_clocks from public,anon,authenticated,service_role;
create function public.advance_independent_form_canvas(p_org uuid,p_canvas text,p_placement_revision bigint default 0) returns void
 language plpgsql security definer set search_path='' as $$
declare raw_revision bigint;
begin
 if not exists(select 1 from public.organizations where user_id=p_org) then return; end if;
 select coalesce((case when p_canvas='default' then b.state#>>'{particleGraph,revision}' else
  (select e#>>'{state,particleGraph,revision}' from jsonb_array_elements(coalesce(b.state#>'{workspaceCatalog,entries}','[]')) e where e->>'id'=p_canvas) end)::bigint,0)
  into raw_revision from public.organization_workspace_boards b where b.org_id=p_org;
 insert into public.organization_form_canvas_clocks(org_id,canvas_id,revision)
  values(p_org,p_canvas,greatest(coalesce(raw_revision,0),p_placement_revision)+1)
 on conflict(org_id,canvas_id) do update set revision=greatest(public.organization_form_canvas_clocks.revision,excluded.revision-1)+1;
end $$;
create function public.advance_independent_form_clock() returns trigger
 language plpgsql security definer set search_path='' as $$
declare scope text;
begin
 if tg_table_name='organization_forms' then
  if new.draft_content is distinct from old.draft_content or new.draft_revision is distinct from old.draft_revision then
   for scope in select distinct canvas_id from public.organization_workspace_placements where org_id=new.org_id and form_id=new.id loop
    perform public.advance_independent_form_canvas(new.org_id,scope);
   end loop;
  end if;
 elsif tg_op='DELETE' then
  update public.organization_forms set retired_placement_ids=array_append(retired_placement_ids,old.id)
   where org_id=old.org_id and id=old.form_id and not old.id=any(retired_placement_ids);
  perform public.advance_independent_form_canvas(old.org_id,old.canvas_id,old.revision);
 else perform public.advance_independent_form_canvas(new.org_id,new.canvas_id,new.revision);
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger independent_form_source_clock after update of draft_content,draft_revision on public.organization_forms
 for each row execute function public.advance_independent_form_clock();
create trigger independent_form_placement_clock after insert or update or delete on public.organization_workspace_placements
 for each row execute function public.advance_independent_form_clock();
revoke all on function public.advance_independent_form_canvas(uuid,text,bigint),public.advance_independent_form_clock() from public,anon,authenticated,service_role;
-- Private receipt of organization/form-kind cutover, not a generic migration engine.
create table public.organization_form_source_cutovers (
 org_id uuid primary key references public.organizations(user_id) on delete cascade,
 schema_version integer not null default 1 check(schema_version=1),
 state text not null check(state in ('mixed','active')),
 receipt jsonb not null, updated_at timestamptz not null default clock_timestamp()
);
alter table public.organization_workspace_placements enable row level security;
alter table public.organization_workspace_placements force row level security;
alter table public.organization_form_source_cutovers enable row level security;
alter table public.organization_form_source_cutovers force row level security;
revoke all on public.organization_workspace_placements,public.organization_form_source_cutovers from public,anon,authenticated,service_role;
alter table public.organization_form_source_operations add column action text not null default 'save_form_source', add column result jsonb;

create function public.independent_form_revision(p_form public.organization_forms) returns text
 language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(p_form.org_id,p_form.id,p_form.draft_schema_version,
   p_form.draft_revision,p_form.draft_content)::text,'UTF8')),'hex');
$$;
create function public.independent_form_actor_can(p_org uuid,p_form uuid,p_actor uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select p_actor is not null and (
  ((p_actor=p_org or exists(select 1 from public.organization_memberships m where m.org_id=p_org and m.member_id=p_actor
    and m.role in ('owner','admin','staff'))) and public.can_edit_organization_form(p_org,p_form,p_actor))
  or public.can_edit_invited_form(p_org,p_form,p_actor));
$$;
create function public.independent_form_content(p_org uuid,p_form uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare f public.organization_forms; b jsonb; content jsonb; n integer;
begin
 select * into f from public.organization_forms where org_id=p_org and id=p_form;
 if f.draft_content is not null then return f.draft_content; end if;
 if f.draft_quarantine is not null then return null; end if;
 select state into b from public.organization_workspace_boards where org_id=p_org;
 select count(*),jsonb_agg(s.content)->0 into n,content from public.workspace_form_sources(b) s where s.id=p_form;
 if n<>1 then return null; end if;
 return jsonb_build_object('title',content->'title','description',content->'description','definition',content#>'{widget,definition}');
end $$;

create function public.validate_independent_form_content(p_content jsonb) returns void
 language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p_content) is distinct from 'object' or p_content-array['title','description','definition']<>'{}'::jsonb
  or jsonb_typeof(p_content->'title') is distinct from 'string' or length(trim(p_content->>'title')) not between 1 and 240
  or jsonb_typeof(p_content->'description') is distinct from 'string' or length(p_content->>'description')>10000
  or jsonb_typeof(p_content#>'{definition,questions}') is distinct from 'array'
  or jsonb_array_length(p_content#>'{definition,questions}')>50 or octet_length(p_content::text)>262144 then
  raise exception 'Invalid source content' using errcode='22023';
 end if;
 -- Complete question validation remains the existing strict domain schema.
 -- Reject duplicate identities here as well; downstream immutable versions rely on them.
 if exists(select 1 from jsonb_array_elements(p_content#>'{definition,questions}') q
    where jsonb_typeof(q) is distinct from 'object' or q->>'id' is null)
   or (select count(*)<>count(distinct q->>'id') from jsonb_array_elements(p_content#>'{definition,questions}') q) then
   raise exception 'Invalid question identity' using errcode='22023';
 end if;
end $$;
create function public.validate_independent_form_layout(p_layout jsonb) returns void
 language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p_layout) is distinct from 'object' or p_layout-array['position','positionMode','locked','width','size']<>'{}'::jsonb
  or jsonb_typeof(p_layout->'position') is distinct from 'object' or (p_layout->'position')-array['x','y']<>'{}'::jsonb
  or jsonb_typeof(p_layout#>'{position,x}') is distinct from 'number' or jsonb_typeof(p_layout#>'{position,y}') is distinct from 'number'
  or abs((p_layout#>>'{position,x}')::numeric)>1000000 or abs((p_layout#>>'{position,y}')::numeric)>1000000
  or coalesce(p_layout->>'positionMode','') not in ('managed','manual') or jsonb_typeof(p_layout->'locked') is distinct from 'boolean'
  or (p_layout ? 'width' and (jsonb_typeof(p_layout->'width') is distinct from 'number' or (p_layout->>'width')::numeric not between 240 and 960))
  or (p_layout ? 'size' and coalesce(p_layout->>'size','') not in ('small','medium','large','extra_large')) then
  raise exception 'Invalid placement layout' using errcode='22023';
 end if;
end $$;

-- Preserve every legacy wrapper/receipt until that particular source is migrated.
alter function public.organization_form_source_command_before_closure(uuid,jsonb) rename to organization_form_source_command_legacy;
create function public.organization_form_source_command_before_closure(p_actor_id uuid,p_command jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare
 action text:=p_command->>'action'; org uuid; form uuid; actor_role text; scope text;
 f public.organization_forms; p public.organization_workspace_placements;
 prior public.organization_form_source_operations; op uuid; digest text; result jsonb; content jsonb; token text;
 rows jsonb; next_id uuid; directory_count integer; raw_canvas jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
  or p_actor_id is distinct from public.organization_activity_actor_id()
  or current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Form access required' using errcode='42501';
 end if;
 if p_command ? 'versionId' then
  select org_id,form_id into org,form from public.organization_form_versions where id=(p_command->>'versionId')::uuid;
 else org:=(p_command->>'organizationId')::uuid; form:=(p_command->>'formId')::uuid; end if;
 -- One org fence serializes source/grant/placement/cutover changes with closure.
 perform 1 from public.organizations where user_id=org for update;
 if not found then raise exception 'Form access required' using errcode='42501'; end if;
 select role into actor_role from public.organization_memberships where org_id=org and member_id=p_actor_id for share;
 select * into f from public.organization_forms where org_id=org and id=form for update;
 if action='create_form_source' then
  if p_actor_id<>org and coalesce(actor_role,'') not in ('owner','admin','staff') then
   raise exception 'Form creation access required' using errcode='42501'; end if;
  if p_command ? 'originCanvasId' then
   scope:=coalesce(p_command->>'originCanvasId','default');
   if not public.workspace_source_scope_exists(org,scope) or not public.workspace_canvas_actor_can(org,scope,p_actor_id,'edit') then
    raise exception 'Canvas access required' using errcode='42501'; end if;
  end if;
  if f.id is not null and not public.independent_form_actor_can(org,form,p_actor_id) then
   raise exception 'Form editing access required' using errcode='42501'; end if;
 elsif action='form_source_directory' and form is null then
  null; -- An unanchored library discloses only individually authorized rows below.
 elsif f.id is null or not public.independent_form_actor_can(org,form,p_actor_id) then
  raise exception 'Form editing access required' using errcode='42501';
 end if;
 if action in ('read_form_placement','place_form_source','save_form_placement','unplace_form_source') then
  scope:=coalesce(p_command->>'canvasId','default');
  if not (p_command ? 'canvasId') or not public.workspace_source_scope_exists(org,scope)
   or not public.workspace_canvas_actor_can(org,scope,p_actor_id,case when action='read_form_placement' then 'view' else 'edit' end) then
   raise exception 'Canvas access required' using errcode='42501'; end if;
  if f.draft_content is null then raise exception 'Form source migration required' using errcode='PT409'; end if;
 end if;
 if action in ('create_form_source','read_form_placement','place_form_source','save_form_placement','unplace_form_source')
   and p_command->'schemaVersion' is distinct from '1'::jsonb then raise exception 'Invalid form schema' using errcode='22023'; end if;
 if action in ('create_form_source','save_form_source','place_form_source','save_form_placement','unplace_form_source') then
  op:=(p_command->>'operationId')::uuid;
  if op is null or octet_length(p_command::text)>262144 then raise exception 'Invalid source command' using errcode='22023'; end if;
  digest:=encode(sha256(convert_to(p_command::text,'UTF8')),'hex');
  select * into prior from public.organization_form_source_operations where org_id=org and operation_id=op;
  if found then
   if prior.actor_id<>p_actor_id or prior.form_id<>form or prior.action<>action or prior.operation_hash<>digest then
    raise exception 'Source operation reused' using errcode='23505'; end if;
   -- Preserved old receipts need no rewrite when the source changes storage.
   return coalesce(prior.result,jsonb_build_object('formId',form,'operationId',op,'revision',prior.revision));
  end if;
 end if;
 if action='create_form_source' then
  if f.id is not null then raise exception 'Form identity already exists' using errcode='23505'; end if;
  perform public.validate_independent_form_content(p_command->'content');
  insert into public.organization_forms(org_id,id,intake_manager,creator_id,draft_content,draft_schema_version,draft_revision,draft_origin_canvas_id)
   values(org,form,p_actor_id,p_actor_id,p_command->'content',1,1,scope) returning * into f;
 elsif f.draft_content is null and action not in ('form_source_directory','form_source_entry') then
  if f.draft_quarantine is not null then raise exception 'Form requires recovery' using errcode='PT409'; end if;
  return public.organization_form_source_command_legacy(p_actor_id,p_command);
 elsif action='save_form_source' then
  perform public.validate_independent_form_content(p_command->'content');
  if public.independent_form_revision(f) is distinct from p_command->>'expectedRevision' then raise exception 'Form changed' using errcode='PT409'; end if;
  update public.organization_forms set draft_content=p_command->'content',draft_revision=draft_revision+1 where org_id=org and id=form returning * into f;
 elsif action='form_source_directory' then
  with visible as (
   select s.id,public.independent_form_content(org,s.id)->>'title' as title from public.organization_forms s
   where s.org_id=org and public.independent_form_actor_can(org,s.id,p_actor_id)
    and public.independent_form_content(org,s.id) is not null
    and (p_command->>'after' is null or s.id>(p_command->>'after')::uuid) order by s.id limit 51
  ), numbered as (select *,row_number() over(order by id) as n from visible)
  select coalesce(jsonb_agg(jsonb_build_object('formId',id,'title',title) order by id) filter(where n<=50),'[]'),count(*),
   case when count(*)>50 then (array_agg(id order by id))[50] end into rows,directory_count,next_id from numbered;
  return jsonb_build_object('forms',rows,'next',next_id);
 elsif action='form_source_entry' then
  content:=public.independent_form_content(org,form);
  if content is null then raise exception 'Saved form unavailable' using errcode='42501'; end if;
  return jsonb_build_object('formId',form,'title',content->'title','canManageInvitations',
   public.is_active_organization_form_primary(org,form,p_actor_id) or public.can_manage_invited_form(org,form,p_actor_id));
 elsif action='read_form_source' then
  return f.draft_content||jsonb_build_object('formId',form,'revision',public.independent_form_revision(f));
 elsif action in ('read_form_placement','place_form_source','save_form_placement','unplace_form_source') then
  select * into p from public.organization_workspace_placements where org_id=org and id=(p_command->>'placementId')::uuid for update;
  if action='place_form_source' then
   if p.id is not null then raise exception 'Placement identity already exists' using errcode='23505'; end if;
   if (p_command->>'placementId')::uuid=any(f.retired_placement_ids) then
    raise exception 'Placement identity retired; use a new identity.' using errcode='23505'; end if;
   select case when scope='default' then b.state else
    (select e->'state' from jsonb_array_elements(coalesce(b.state#>'{workspaceCatalog,entries}','[]')) e where e->>'id'=scope) end
    into raw_canvas from public.organization_workspace_boards b where b.org_id=org for share;
   if exists(select 1 from jsonb_array_elements(coalesce(raw_canvas#>'{particleGraph,particles}','[]')) node where node->>'id'=p_command->>'placementId') then
    raise exception 'Placement identity already exists' using errcode='23505'; end if;
   if (select count(*) from public.organization_workspace_placements where org_id=org and canvas_id=scope)
     +jsonb_array_length(coalesce(raw_canvas#>'{particleGraph,particles}','[]'))>=250 then
    raise exception 'Canvas form limit reached' using errcode='22023'; end if;
   if public.independent_form_revision(f) is distinct from p_command->>'expectedSourceRevision' then raise exception 'Form changed' using errcode='PT409'; end if;
   perform public.validate_independent_form_layout(p_command->'layout');
   insert into public.organization_workspace_placements(org_id,id,canvas_id,form_id,layout)
    values(org,(p_command->>'placementId')::uuid,scope,form,p_command->'layout') returning * into p;
  else
   if p.id is null or p.form_id<>form or p.canvas_id<>scope then raise exception 'Placement unavailable' using errcode='42501'; end if;
   if action<>'read_form_placement' then
    if p.revision is distinct from (p_command->>'expectedPlacementRevision')::bigint then raise exception 'Placement changed' using errcode='PT409'; end if;
    if action='save_form_placement' then
     perform public.validate_independent_form_layout(p_command->'layout');
     update public.organization_workspace_placements set layout=p_command->'layout',revision=revision+1,updated_at=clock_timestamp()
      where org_id=org and id=p.id returning * into p;
    else
     delete from public.organization_workspace_placements where org_id=org and id=p.id;
     p.revision:=p.revision+1;
    end if;
   end if;
  end if;
  result:=jsonb_build_object('schemaVersion',1,'organizationId',org,'formId',form,'placementId',p.id,
   'canvasId',case when scope='default' then null else scope end,'revision',p.revision);
  if action='read_form_placement' then return result||jsonb_build_object('layout',p.layout); end if;
  result:=result||jsonb_build_object('operationId',op);
  if action='unplace_form_source' then result:=result||'{"removed":true}'::jsonb; end if;
 else raise exception 'Invalid source command' using errcode='22023';
 end if;
 token:=public.independent_form_revision(f);
 result:=coalesce(result,jsonb_build_object('formId',form,'operationId',op,'revision',token));
 insert into public.organization_form_source_operations(org_id,form_id,operation_id,actor_id,operation_hash,revision,action,result)
  values(org,form,op,p_actor_id,digest,token,action,result);
 return result;
end $$;

create or replace function public.organization_form_source_command(p_actor_id uuid,p_command jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 if p_command ? 'versionId' and (p_command ? 'organizationId' or p_command ? 'formId') then
  raise exception 'Choose one form target' using errcode='22023'; end if;
 if p_command ? 'versionId' then select org_id into org from public.organization_form_versions where id=(p_command->>'versionId')::uuid;
 else org:=(p_command->>'organizationId')::uuid; end if;
 if org is null then raise exception 'Form access required' using errcode='42501'; end if;
 perform public.guard_organization_closure(org);
 return public.organization_form_source_command_before_closure(p_actor_id,p_command);
end $$;

-- All new helpers are internal. Only the existing actor-bound RPC remains exposed.
revoke all on function public.independent_form_revision(public.organization_forms),public.independent_form_actor_can(uuid,uuid,uuid),
 public.independent_form_content(uuid,uuid),public.validate_independent_form_content(jsonb),public.validate_independent_form_layout(jsonb),
 public.organization_form_source_command_legacy(uuid,jsonb),public.organization_form_source_command_before_closure(uuid,jsonb)
 from public,anon,authenticated,service_role;
revoke all on function public.organization_form_source_command(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.organization_form_source_command(uuid,jsonb) to service_role;

create function public.independent_form_occurrences(p_state jsonb)
 returns table(canvas_id text,ordinal bigint,particle jsonb) language sql immutable set search_path='' as $$
 select c.canvas_id,p.n,p.value from (
  select 'default'::text as canvas_id,p_state as state union all
  select e->>'id',e->'state' from jsonb_array_elements(coalesce(p_state#>'{workspaceCatalog,entries}','[]')) e
 ) c cross join lateral jsonb_array_elements(coalesce(c.state#>'{particleGraph,particles}','[]')) with ordinality p(value,n)
 where p.value->>'type'='activity' and p.value#>>'{data,widget,kind}'='form'
  and (p.value#>'{data,source}' is null or p.value#>'{data,source}'='null'::jsonb);
$$;

-- The legacy guard still owns unmigrated forms. Its canonical-content scan must
-- ignore migrated IDs on both sides; a separate guard rejects stale raw bodies.
do $$ declare definition text; before_text text; after_text text;
begin
 definition:=pg_get_functiondef('public.guard_workspace_form_sources()'::regprocedure);
 foreach before_text in array array['from public.workspace_form_sources(old.state) f;', 'from public.workspace_form_sources(new.state) f;'] loop
  if (length(definition)-length(replace(definition,before_text,'')))/length(before_text)<>1 then
   raise exception 'Unexpected legacy form guard definition'; end if;
  after_text:=replace(before_text,' f;',' f where not exists(select 1 from public.organization_forms canonical where canonical.org_id=target_org and canonical.id=f.id and canonical.draft_content is not null);');
  definition:=replace(definition,before_text,after_text);
 end loop;
 execute definition;
end $$;
create function public.guard_independent_form_board() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'DELETE' and exists(select 1 from public.independent_form_occurrences(new.state) s
  where s.particle#>'{data,widget,source}' is not null
    or exists(select 1 from public.organization_workspace_placements p where p.org_id=new.org_id and p.id=(s.particle->>'id')::uuid)
    or exists(select 1 from public.organization_forms f where f.org_id=new.org_id and f.id=(s.particle->>'id')::uuid and f.draft_content is not null)
    or exists(select 1 from public.organization_form_source_cutovers c where c.org_id=new.org_id and c.state='active')) then
  raise exception 'Form source moved. Reload before saving.' using errcode='PT409'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger independent_form_board_guard before insert or update on public.organization_workspace_boards
 for each row execute function public.guard_independent_form_board();

create function public.remove_independent_form_bodies(p_org uuid,p_canvas text,p_state jsonb) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare particles jsonb; edges jsonb;
begin
 if p_state#>'{particleGraph,particles}' is null then return p_state; end if;
 select coalesce(jsonb_agg(p order by n),'[]') into particles
  from jsonb_array_elements(p_state#>'{particleGraph,particles}') with ordinality x(p,n)
  where not (p->>'type'='activity' and p#>>'{data,widget,kind}'='form'
   and (p#>'{data,source}' is null or p#>'{data,source}'='null'::jsonb) and exists(
   select 1 from public.organization_forms f where f.org_id=p_org and f.id=(p->>'id')::uuid and f.draft_content is not null));
 p_state:=jsonb_set(p_state,'{particleGraph,particles}',particles);
 if p_state#>'{particleGraph,connections}' is not null then
  select coalesce(jsonb_agg(e ||
   case when a.id is null then '{}'::jsonb else jsonb_build_object('source',a.id) end ||
   case when b.id is null then '{}'::jsonb else jsonb_build_object('target',b.id) end order by n),'[]') into edges
  from jsonb_array_elements(p_state#>'{particleGraph,connections}') with ordinality x(e,n)
  left join public.organization_workspace_placements a on a.org_id=p_org and a.canvas_id=p_canvas and a.legacy_particle->>'id'=e->>'source'
  left join public.organization_workspace_placements b on b.org_id=p_org and b.canvas_id=p_canvas and b.legacy_particle->>'id'=e->>'target';
  p_state:=jsonb_set(p_state,'{particleGraph,connections}',edges);
 end if;
 return p_state;
end $$;

-- Explicit database-owner maintenance only, no application RPC grant. Safe to
-- rerun after a rollback; canonical rows and their later writes are never reset.
create function public.backfill_independent_form_sources(p_org uuid) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare b jsonb; next_state jsonb; entries jsonb; f public.organization_forms; occurrence record;
 content jsonb; legacy jsonb; n integer; placement uuid; hash text; layout jsonb; moved integer:=0; quarantined integer:=0; mappings jsonb:='[]'; receipt jsonb;
begin
 if session_user<>current_user or not exists(select 1 from pg_roles where rolname=current_user and rolsuper)
  or current_setting('transaction_isolation')<>'read committed' then raise exception 'Offline form maintenance required' using errcode='42501'; end if;
 perform 1 from public.organizations where user_id=p_org for update;
 if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
 select state into b from public.organization_workspace_boards where org_id=p_org for update;
 for f in select * from public.organization_forms where org_id=p_org and draft_content is null order by id for update loop
  select count(*),jsonb_agg(s.content)->0 into n,content from public.workspace_form_sources(b) s where s.id=f.id;
  select jsonb_agg(jsonb_build_object('canvasId',s.canvas_id,'ordinal',s.ordinal,'particle',s.particle) order by s.canvas_id,s.ordinal)
   into legacy from public.independent_form_occurrences(b) s where s.particle->>'id'=f.id::text;
  if legacy is null then continue; end if;
  if n<>1 or exists(select 1 from public.independent_form_occurrences(b) s where s.particle->>'id'=f.id::text group by s.canvas_id having count(*)>1) then
   update public.organization_forms set draft_quarantine=jsonb_build_object('reason','ambiguous_identity','occurrences',legacy) where org_id=p_org and id=f.id;
   quarantined:=quarantined+1; continue;
  end if;
  content:=jsonb_build_object('title',content->'title','description',content->'description','definition',content#>'{widget,definition}');
  begin
   perform public.validate_independent_form_content(content);
   for occurrence in select * from public.independent_form_occurrences(b) s where s.particle->>'id'=f.id::text loop
    layout:=jsonb_build_object('position',coalesce(occurrence.particle->'position','{"x":0,"y":0}'),
     'positionMode',coalesce(occurrence.particle->'positionMode','"managed"'), 'locked',coalesce(occurrence.particle->'locked','false'))
      ||case when occurrence.particle ? 'width' then jsonb_build_object('width',occurrence.particle->'width') else '{}'::jsonb end
      ||case when occurrence.particle ? 'size' then jsonb_build_object('size',occurrence.particle->'size') else '{}'::jsonb end;
    perform public.validate_independent_form_layout(layout);
   end loop;
  exception when invalid_parameter_value then
   update public.organization_forms set draft_quarantine=jsonb_build_object('reason','invalid_content_or_layout','occurrences',legacy) where org_id=p_org and id=f.id;
   quarantined:=quarantined+1; continue;
  end;
  update public.organization_forms set draft_content=content,draft_schema_version=1,draft_revision=1,
   draft_legacy=coalesce(f.draft_quarantine->'occurrences','[]'::jsonb)||legacy,draft_quarantine=null
   where org_id=p_org and id=f.id;
  for occurrence in select * from public.independent_form_occurrences(b) s where s.particle->>'id'=f.id::text order by (s.canvas_id='default') desc,s.canvas_id,s.ordinal loop
   placement:=f.id;
   if exists(select 1 from public.organization_workspace_placements where org_id=p_org and id=placement) then
    hash:=md5(p_org::text||':'||occurrence.canvas_id||':'||f.id::text);
    placement:=(substr(hash,1,8)||'-'||substr(hash,9,4)||'-5'||substr(hash,14,3)||'-8'||substr(hash,18,3)||'-'||substr(hash,21,12))::uuid;
   end if;
   layout:=jsonb_build_object('position',coalesce(occurrence.particle->'position','{"x":0,"y":0}'),
    'positionMode',coalesce(occurrence.particle->'positionMode','"managed"'),'locked',coalesce(occurrence.particle->'locked','false'))
    ||case when occurrence.particle ? 'width' then jsonb_build_object('width',occurrence.particle->'width') else '{}'::jsonb end
    ||case when occurrence.particle ? 'size' then jsonb_build_object('size',occurrence.particle->'size') else '{}'::jsonb end;
   insert into public.organization_workspace_placements(org_id,id,canvas_id,form_id,layout,legacy_particle,revision,created_at,updated_at)
    values(p_org,placement,occurrence.canvas_id,f.id,layout,occurrence.particle,coalesce((occurrence.particle->>'revision')::bigint,0),
     coalesce((occurrence.particle->>'createdAt')::timestamptz,f.created_at),coalesce((occurrence.particle->>'updatedAt')::timestamptz,f.created_at));
   mappings:=mappings||jsonb_build_array(jsonb_build_object('formId',f.id,'oldParticleId',f.id,'canvasId',occurrence.canvas_id,'placementId',placement,
    'sha256',encode(sha256(convert_to(occurrence.particle::text,'UTF8')),'hex')));
  end loop;
  moved:=moved+1;
 end loop;
 -- Unknown ownership is never inferred from a placement or publisher.
 select count(distinct s.particle->>'id') into n from public.independent_form_occurrences(b) s
  where not exists(select 1 from public.organization_forms existing where existing.org_id=p_org and existing.id=(s.particle->>'id')::uuid);
 quarantined:=quarantined+n;
 next_state:=public.remove_independent_form_bodies(p_org,'default',b);
 if b#>'{workspaceCatalog,entries}' is not null then
  select coalesce(jsonb_agg(jsonb_set(e,'{state}',public.remove_independent_form_bodies(p_org,e->>'id',e->'state')) order by x.n),'[]') into entries
   from jsonb_array_elements(b#>'{workspaceCatalog,entries}') with ordinality x(e,n);
  next_state:=jsonb_set(next_state,'{workspaceCatalog,entries}',entries);
 end if;
 if next_state is distinct from b then update public.organization_workspace_boards set state=next_state where org_id=p_org; end if;
 receipt:=jsonb_build_object('organizationId',p_org,'schemaVersion',1,'migrated',moved,'quarantined',quarantined,'mappings',mappings);
 insert into public.organization_form_source_cutovers(org_id,state,receipt) values(p_org,case when quarantined=0 then 'active' else 'mixed' end,receipt)
 on conflict(org_id) do update set state=excluded.state,receipt=case when moved=0 then public.organization_form_source_cutovers.receipt else excluded.receipt end,updated_at=clock_timestamp();
 return receipt;
end $$;
revoke all on function public.independent_form_occurrences(jsonb),public.guard_independent_form_board(),
 public.remove_independent_form_bodies(uuid,text,jsonb),public.backfill_independent_form_sources(uuid)
 from public,anon,authenticated,service_role;

create function public.project_independent_form_canvas(p_org uuid,p_canvas text,p_state jsonb,p_actor uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare graph jsonb; additions jsonb; nodes jsonb; links jsonb; projected_revision bigint;
begin
 if not public.workspace_source_scope_exists(p_org,p_canvas) or not public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'view') then return p_state; end if;
 select coalesce(jsonb_agg(
  coalesce(p.legacy_particle,jsonb_build_object('workspaceId',p_org,'status','backlog','createdAt',to_char(p.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'data',jsonb_build_object('template','task','steps','[]'::jsonb)))
  ||p.layout||jsonb_build_object('id',p.id,'workspaceId',p_org,'type','activity','title',f.draft_content->'title',
   'description',f.draft_content->'description','revision',p.revision,'updatedAt',to_char(p.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'data',coalesce(p.legacy_particle->'data',jsonb_build_object('template','task','steps','[]'::jsonb))||jsonb_build_object('widget',jsonb_build_object(
    'kind','form','definition',f.draft_content->'definition','source',jsonb_build_object('schemaVersion',1,'kind','workspace_form','organizationId',p_org,'id',f.id),
    'sourceRevision',public.independent_form_revision(f)))) order by p.created_at,p.id),'[]') into additions
 from public.organization_workspace_placements p join public.organization_forms f on f.org_id=p.org_id and f.id=p.form_id
 where p.org_id=p_org and p.canvas_id=p_canvas and f.draft_content is not null and public.independent_form_actor_can(p_org,f.id,p_actor);
 if additions='[]'::jsonb and not exists(select 1 from public.organization_forms where org_id=p_org and draft_content is not null)
   then return p_state; end if;
 graph:=coalesce(p_state->'particleGraph',jsonb_build_object('schemaVersion',1,'workspaceId',p_org,'revision',0,'minimumBaseRevision',0,'rootId',null,'particles','[]'::jsonb,'connections','[]'::jsonb,'receipts','[]'::jsonb));
 nodes:=coalesce(graph->'particles','[]')||additions;
 -- The absolute clock advances on every canonical effect, including removing
 -- the last placement. Ordinary graph commits persist this same timeline.
 select greatest(coalesce((graph->>'revision')::bigint,0),coalesce((select revision
  from public.organization_form_canvas_clocks where org_id=p_org and canvas_id=p_canvas),0)) into projected_revision;
 select coalesce(jsonb_agg(e order by n),'[]') into links from jsonb_array_elements(coalesce(graph->'connections','[]')) with ordinality x(e,n)
 where exists(select 1 from jsonb_array_elements(nodes) p where p->>'id'=e->>'source')
   and exists(select 1 from jsonb_array_elements(nodes) p where p->>'id'=e->>'target');
 return coalesce(p_state,'{}')||jsonb_build_object('particleGraph',graph||jsonb_build_object('revision',projected_revision,'particles',nodes,'connections',links));
end $$;
create function public.project_independent_forms(p_org uuid,p_state jsonb,p_actor uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare result jsonb; entries jsonb;
begin
 result:=public.project_independent_form_canvas(p_org,'default',p_state,p_actor);
 if p_state#>'{workspaceCatalog,entries}' is not null then
  select coalesce(jsonb_agg(jsonb_set(e,'{state}',public.project_independent_form_canvas(p_org,e->>'id',e->'state',p_actor)) order by n),'[]') into entries
   from jsonb_array_elements(p_state#>'{workspaceCatalog,entries}') with ordinality x(e,n);
  result:=jsonb_set(result,'{workspaceCatalog,entries}',entries);
 end if;
 return result;
end $$;
create or replace function public.read_workspace_canvas_projection(p_org_id uuid,p_actor_id uuid)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
declare canonical jsonb; visible jsonb;
begin
 canonical:=public.read_workspace_particle_board_for_projection(p_org_id,p_actor_id);
 if canonical is null then return null; end if;
 visible:=public.project_workspace_canvas_audience(p_org_id,canonical->'state',p_actor_id);
 return jsonb_build_object('state',public.project_independent_forms(p_org_id,visible,p_actor_id));
end $$;
revoke all on function public.project_independent_form_canvas(uuid,text,jsonb,uuid),public.project_independent_forms(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
revoke all on function public.read_workspace_canvas_projection(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_workspace_canvas_projection(uuid,uuid) to service_role;

-- Merge only a changed canvas graph. Hidden form connections remain private and
-- durable; the ordinary graph writer may not edit or remove canonical form nodes.
create function public.merge_independent_form_canvas(p_org uuid,p_canvas text,p_before jsonb,p_visible jsonb,p_next jsonb,p_bound boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare graph jsonb; nodes jsonb; links jsonb; hidden jsonb; expected jsonb; candidate jsonb; placement record;
begin
 if p_before->'particleGraph' is not distinct from p_next->'particleGraph' then return p_next; end if;
 if not exists(select 1 from public.organization_form_canvas_clocks where org_id=p_org and canvas_id=p_canvas)
  and not exists(select 1 from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas) then return p_next; end if;
 if not p_bound then raise exception 'Reload form projection before saving.' using errcode='PT409'; end if;
 graph:=p_next->'particleGraph'; nodes:=coalesce(graph->'particles','[]'); links:=coalesce(graph->'connections','[]');
 for placement in select id from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas loop
  select p into expected from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,particles}','[]')) p where p->>'id'=placement.id::text;
  select p into candidate from jsonb_array_elements(nodes) p where p->>'id'=placement.id::text;
  if expected is distinct from candidate then raise exception 'Use the form source or placement command.' using errcode='42501'; end if;
 end loop;
 select coalesce(jsonb_agg(p order by n),'[]') into nodes from jsonb_array_elements(nodes) with ordinality x(p,n)
  where not exists(select 1 from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas and id=(p->>'id')::uuid);
 select coalesce(jsonb_agg(e order by n),'[]') into hidden from jsonb_array_elements(coalesce(p_before#>'{particleGraph,connections}','[]')) with ordinality x(e,n)
  where not exists(select 1 from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,connections}','[]')) v where v->>'id'=e->>'id');
 if exists(select 1 from jsonb_array_elements(links) e
  where exists(select 1 from public.organization_workspace_placements p where p.org_id=p_org and p.canvas_id=p_canvas
   and p.id::text in (e->>'source',e->>'target') and not exists(
    select 1 from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,particles}','[]')) v where v->>'id'=p.id::text))
   and not exists(select 1 from jsonb_array_elements(hidden) h where h=e)) then
  raise exception 'Connection access required.' using errcode='42501'; end if;
 if exists(select 1 from jsonb_array_elements(hidden) h join jsonb_array_elements(links) n on n->>'id'=h->>'id' where n is distinct from h) then
  raise exception 'Connection access required.' using errcode='42501'; end if;
 select links||coalesce(jsonb_agg(h),'[]') into links from jsonb_array_elements(hidden) h
  where not exists(select 1 from jsonb_array_elements(links) n where n->>'id'=h->>'id');
 return jsonb_set(p_next,'{particleGraph}',graph||jsonb_build_object('particles',nodes,'connections',links));
end $$;
alter function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb) rename to commit_workspace_board_before_forms;
revoke all on function public.commit_workspace_board_before_forms(uuid,uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
create or replace function public.commit_workspace_board(p_org_id uuid,p_actor_id uuid,p_expected_revision timestamptz,p_expected_state jsonb,p_state jsonb,p_expected_projection jsonb default null)
 returns boolean language plpgsql security definer set search_path='' as $$
declare stored jsonb; visible jsonb; next_state jsonb; entries jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null or p_actor_id is distinct from public.organization_activity_actor_id()
  then raise exception 'Verified workspace actor required.' using errcode='42501'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Workspace permission changed; retry.' using errcode='40001'; end if;
 perform 1 from public.organizations where user_id=p_org_id for update nowait;
 -- The existing writer repeats current membership/closure admission and raw
 -- state/time CAS before persisting. No source privilege becomes canvas access.
 visible:=public.read_workspace_canvas_projection(p_org_id,p_actor_id)->'state';
 if p_expected_projection is not null and visible is distinct from p_expected_projection then return false; end if;
 select state into stored from public.organization_workspace_boards where org_id=p_org_id for update nowait;
 next_state:=public.merge_independent_form_canvas(p_org_id,'default',stored,visible,p_state,p_expected_projection is not null);
 if p_state#>'{workspaceCatalog,entries}' is not null then
  select coalesce(jsonb_agg(jsonb_set(e,'{state}',public.merge_independent_form_canvas(p_org_id,e->>'id',
   (select b->'state' from jsonb_array_elements(coalesce(stored#>'{workspaceCatalog,entries}','[]')) b where b->>'id'=e->>'id'),
   (select v->'state' from jsonb_array_elements(coalesce(visible#>'{workspaceCatalog,entries}','[]')) v where v->>'id'=e->>'id'),
   e->'state',p_expected_projection is not null)) order by n),'[]') into entries
   from jsonb_array_elements(p_state#>'{workspaceCatalog,entries}') with ordinality x(e,n);
  next_state:=jsonb_set(next_state,'{workspaceCatalog,entries}',entries);
 end if;
 return public.commit_workspace_board_before_forms(p_org_id,p_actor_id,p_expected_revision,p_expected_state,next_state);
exception when lock_not_available then raise exception 'Workspace permission or content is changing; retry.' using errcode='40001';
end $$;
revoke all on function public.merge_independent_form_canvas(uuid,text,jsonb,jsonb,jsonb,boolean),public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;

-- Canvas lifecycle owns only layout rows. Accepted sources, source grants,
-- operation receipts, versions and responses have no placement lifecycle FK.
create function public.prune_independent_form_placements() returns trigger
 language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 org:=case when tg_op='DELETE' then old.org_id else new.org_id end;
 delete from public.organization_workspace_placements p where p.org_id=org
  and not public.workspace_source_scope_exists(org,p.canvas_id);
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function public.prune_independent_form_placements() from public,anon,authenticated,service_role;
create trigger z_independent_form_placement_cleanup after update or delete on public.organization_workspace_boards
 for each row execute function public.prune_independent_form_placements();


-- Native source titles/existence no longer depend on a surviving board.
do $$ declare definition text; old_text text; new_text text;
begin
 definition:=pg_get_functiondef('public.organization_form_viewer_access_before_closure(uuid,jsonb)'::regprocedure);
 old_text:='select count(*),min(s.content->>''title'') into n,draft_title from public.workspace_form_sources(draft_board) s where s.id=v.form_id;';
 new_text:='draft_title:=public.independent_form_content(v.org_id,v.form_id)->>''title''; n:=case when draft_title is null then 0 else 1 end;';
 if strpos(definition,old_text)=0 then raise exception 'Unexpected form viewer source lookup'; end if;
 execute replace(definition,old_text,new_text);
 definition:=pg_get_functiondef('public.organization_form_recovery_before_closure(uuid,jsonb)'::regprocedure);
 old_text:=$old$else (select s.content->>'title' from public.organization_workspace_boards b
         cross join lateral public.workspace_form_sources(b.state) s
         where b.org_id=f.org_id and s.id=f.id limit 1) end as title$old$;
 new_text:='else public.independent_form_content(f.org_id,f.id)->>''title'' end as title';
 if strpos(definition,old_text)=0 then raise exception 'Unexpected form recovery title'; end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$(recovery.page_id is null and f.id=recovery.form_id and exists(
           select 1 from public.organization_workspace_boards b cross join lateral public.workspace_form_sources(b.state) s
           where b.org_id=f.org_id and s.id=f.id))$old$;
 new_text:='(recovery.page_id is null and f.id=recovery.form_id and public.independent_form_content(f.org_id,f.id) is not null)';
 if strpos(definition,old_text)=0 then raise exception 'Unexpected form recovery directory'; end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$if not exists(select 1 from public.organization_workspace_boards b cross join lateral public.workspace_form_sources(b.state) s
     where b.org_id=target_org and s.id=recovery.form_id) then$old$;
 new_text:='if public.independent_form_content(target_org,recovery.form_id) is null then';
 if strpos(definition,old_text)=0 then raise exception 'Unexpected form recovery existence'; end if;
 execute replace(definition,old_text,new_text);
end $$;

-- Relational private binding survives placement/canvas deletion; version JSON,
-- historical IDs and public/guest URL contracts remain unchanged.
alter table public.organization_form_versions
 add column source_placement_id uuid,
 add column source_revision text,
 add constraint organization_form_versions_source_binding check(
  (source_placement_id is null and source_revision is null) or
  (source_placement_id is not null and source_revision ~ '^[a-f0-9]{64}$'));

-- Hydrate only after the base publication writer locks the canonical board.
-- Keep its page, asset, membership, closure, canvas and provider fences intact.
do $$ declare definition text; old_text text;
begin
 definition:=pg_get_functiondef('public.commit_workspace_page_without_images(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid)'::regprocedure);
 old_text:='    if board_graph is null or board_graph is distinct from p_expected_graph';
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then
  raise exception 'Unexpected publication graph fence'; end if;
 execute replace(definition,old_text,
  '    board_graph:=public.project_independent_form_canvas(p_org_id,coalesce(p_canvas_id::text,''default''),jsonb_build_object(''particleGraph'',board_graph),p_actor_id)->''particleGraph'';
'||old_text);
end $$;

create or replace function public.commit_workspace_page_before_closure(
 p_actor_id uuid,p_org_id uuid,p_page_id uuid,p_operation_id uuid,p_operation_hash text,
 p_expected_revision integer,p_intent text,p_draft jsonb,p_snapshot jsonb,p_expected_graph jsonb,
 p_expected_org_updated_at timestamptz,p_expected_drive_sources jsonb default '[]',
 p_expected_profile jsonb default null,p_canvas_id uuid default null,p_image_assets jsonb default '[]',
 p_document_assets jsonb default '[]',p_form_versions jsonb default '[]'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; v jsonb; item jsonb; expected_definition jsonb; manager uuid; form_count integer; canonical public.organization_forms; placement public.organization_workspace_placements; binding jsonb;
begin
 -- Current source authority precedes replay; changed source revisions do not
 -- invalidate an already confirmed identical publication operation.
 if p_intent in ('publish','share_with_guests') then
  perform 1 from public.organizations where user_id=p_org_id for update;
  for v in select value from jsonb_array_elements(p_form_versions) order by value->>'formId' loop
   if not public.is_active_organization_form_primary(p_org_id,(v->>'formId')::uuid,p_actor_id) then
    raise exception 'Form manager required' using errcode='42501'; end if;
  end loop;
 end if;
 result:=public.commit_workspace_page_with_assets(p_actor_id,p_org_id,p_page_id,p_operation_id,p_operation_hash,
   p_expected_revision,p_intent,p_draft,p_snapshot,p_expected_graph,p_expected_org_updated_at,
   p_expected_drive_sources,p_expected_profile,p_canvas_id,p_image_assets,p_document_assets);
 if (result->>'replayed')::boolean then return result; end if;
 if jsonb_typeof(p_form_versions) is distinct from 'array' or jsonb_array_length(p_form_versions)>50 then
   raise exception 'Invalid form versions' using errcode='22023'; end if;
 if p_intent not in ('publish','share_with_guests') then
   if p_form_versions<>'[]'::jsonb then raise exception 'Unexpected form versions' using errcode='22023'; end if;
   return result;
 end if;
 select count(*) into form_count from jsonb_array_elements(p_snapshot->'items') i where i#>>'{content,kind}'='form';
 if form_count<>jsonb_array_length(p_form_versions) or form_count<>(select count(distinct f->>'id') from jsonb_array_elements(p_form_versions) f) then
   raise exception 'Form selection mismatch' using errcode='22023'; end if;
 for v in select value from jsonb_array_elements(p_form_versions) order by value->>'formId' loop
   select i into item from jsonb_array_elements(p_snapshot->'items') i
     where i->>'id'=coalesce(v#>>'{sourceBinding,placementId}',v->>'formId') and i#>>'{content,kind}'='form' and i#>>'{content,intakeVersionId}'=v->>'id';
   if not found or v->>'schemaVersion' is distinct from '1' or v->>'revision' is distinct from (p_expected_revision+1)::text
     or v->>'title' is distinct from item->>'title' or v->>'description' is distinct from coalesce(item->>'description','')
     or jsonb_typeof(item#>'{content,definition,questions}') is distinct from 'array'
     or jsonb_array_length(item#>'{content,definition,questions}') not between 1 and 50 then
     raise exception 'Invalid form version' using errcode='22023'; end if;
   select * into canonical from public.organization_forms where org_id=p_org_id and id=(v->>'formId')::uuid for update;
   if canonical.draft_content is not null then
    binding:=v->'sourceBinding';
    if jsonb_typeof(binding) is distinct from 'object' or binding-array['placementId','formId','sourceRevision']<>'{}'::jsonb
     or binding->>'formId' is distinct from v->>'formId' then raise exception 'Form source binding required' using errcode='22023'; end if;
    select * into placement from public.organization_workspace_placements where org_id=p_org_id and id=(binding->>'placementId')::uuid for update;
    if placement.id is null or placement.form_id<>canonical.id or placement.canvas_id<>coalesce(p_canvas_id::text,'default')
     or public.independent_form_revision(canonical) is distinct from binding->>'sourceRevision'
     or canonical.draft_content->'definition' is distinct from item#>'{content,definition}'
     or canonical.draft_content->>'title' is distinct from item->>'title'
     or canonical.draft_content->>'description' is distinct from coalesce(item->>'description','') then
     raise exception 'Form source changed' using errcode='PT409'; end if;
   else
    if v ? 'sourceBinding' then raise exception 'Unmigrated form binding' using errcode='22023'; end if;
   -- Compare to the locked canonical graph, never a client-authored definition.
   if not exists(select 1 from jsonb_array_elements(p_expected_graph->'particles') p
     where p->>'id'=v->>'formId' and p->>'type'='activity' and p#>>'{data,widget,kind}'='form'
       and (p#>'{data,source}' is null or p#>'{data,source}'='null'::jsonb)
       and p#>'{data,widget,definition}'=item#>'{content,definition}') then
     raise exception 'Form source changed' using errcode='40001'; end if;
   end if;
   select jsonb_build_object('questions',jsonb_agg(case when q ? 'options' then
     jsonb_set(q,'{options}',(select jsonb_agg(jsonb_build_object('id','option-'||n,'label',label) order by n)
       from jsonb_array_elements_text(q->'options') with ordinality o(label,n))) else q end order by ordinal))
     into expected_definition from jsonb_array_elements(item#>'{content,definition,questions}') with ordinality qs(q,ordinal);
   if v->'definition' is distinct from expected_definition then raise exception 'Form definition mismatch' using errcode='22023'; end if;
   -- Ownership is established by the authenticated canonical board write, never publication.
   select intake_manager into manager from public.organization_forms where org_id=p_org_id and id=(v->>'formId')::uuid for update;
   if not found or not public.is_active_organization_form_primary(p_org_id,(v->>'formId')::uuid,p_actor_id) then
     raise exception 'Form manager required' using errcode='42501'; end if;
   insert into public.organization_form_versions(id,org_id,form_id,page_id,version,source_placement_id,source_revision)
     values((v->>'id')::uuid,p_org_id,(v->>'formId')::uuid,p_page_id,v-'sourceBinding',(v#>>'{sourceBinding,placementId}')::uuid,v#>>'{sourceBinding,sourceRevision}');
 end loop;
 return result;
end; $$;

-- Intake remains bound to the immutable snapshot even after its live placement
-- is removed. Old versions keep source-ID matching through the NULL fallback.
do $$ declare definition text; old_text text;
begin
 definition:=pg_get_functiondef('public.organization_form_intake_before_closure(uuid,jsonb)'::regprocedure);
 old_text:='i->>''id''=v.form_id::text';
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then
  raise exception 'Unexpected intake snapshot binding'; end if;
 execute replace(definition,old_text,'i->>''id''=coalesce(v.source_placement_id,v.form_id)::text');
end $$;

$source$;
end $qualification$;
commit;
