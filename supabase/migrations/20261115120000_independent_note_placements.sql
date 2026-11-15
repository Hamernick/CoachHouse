-- Existing saved notes, independent placements and durable receipts only.
-- No source deletion, access grants, publication, provider or legacy conversion.
begin;
create table public.organization_note_placements (
 org_id uuid not null, id uuid not null, note_id uuid not null, canvas_id text not null,
 revision bigint not null default 0 check(revision between 0 and 9007199254740990),
 layout jsonb not null, removed boolean not null default false,
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 primary key(org_id,id), foreign key(org_id,note_id) references public.organization_notes(org_id,id),
 check(id<>note_id), check(canvas_id='default' or canvas_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
);
create index organization_note_placements_canvas on public.organization_note_placements(org_id,canvas_id);
create index organization_note_placements_source on public.organization_note_placements(org_id,note_id);
create table public.organization_note_placement_operations (
 org_id uuid not null, operation_id uuid not null, actor_id uuid not null references public.profiles(id),
 placement_id uuid not null, operation_hash text not null, result jsonb not null,
 created_at timestamptz not null default clock_timestamp(), primary key(org_id,operation_id),
 foreign key(org_id,placement_id) references public.organization_note_placements(org_id,id)
);
alter table public.organization_note_placements enable row level security;
alter table public.organization_note_placements force row level security;
alter table public.organization_note_placement_operations enable row level security;
alter table public.organization_note_placement_operations force row level security;
revoke all on public.organization_note_placements,public.organization_note_placement_operations from public,anon,authenticated,service_role;

-- Reuse the existing absolute canvas clock, including interleaved form effects.
create function public.advance_independent_note_clock() returns trigger
language plpgsql security definer set search_path='' as $$
declare scope text;
begin
 if tg_table_name='organization_notes' then
  for scope in select distinct canvas_id from public.organization_note_placements
   where org_id=new.org_id and note_id=new.id and not removed loop
   perform public.advance_independent_form_canvas(new.org_id,scope);
  end loop;
 else perform public.advance_independent_form_canvas(new.org_id,new.canvas_id,new.revision);
 end if;
 return new;
end $$;
create trigger independent_note_source_clock after update of revision_token on public.organization_notes
 for each row execute function public.advance_independent_note_clock();
create trigger independent_note_placement_clock after insert or update on public.organization_note_placements
 for each row execute function public.advance_independent_note_clock();

-- Same read membership/closure contract as organization_note_source_command.
-- This helper is private; source writes still use the existing bound writer.
create function public.independent_note_actor_can_read(p_org uuid,p_actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select p_actor is not null and public.organization_closure_read_window(p_org)
 and exists(select 1 from public.profiles where id=p_actor)
 and (p_actor=p_org or exists(select 1 from public.organization_memberships where org_id=p_org and member_id=p_actor and role in('owner','admin','staff','board','member'))
 or exists(select 1 from public.platform_staff_members where user_id=p_actor and access_level='developer'));
$$;
create function public.organization_note_placement_command(p_actor_id uuid,p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare action text:=p_command->>'action'; org uuid; note uuid; placement uuid; scope text; op uuid;
 writing boolean; source jsonb; prior public.organization_note_placement_operations; p public.organization_note_placements;
 keys text[]; digest text; result jsonb; raw_canvas jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null or p_actor_id is distinct from public.organization_activity_actor_id() then
  raise exception 'Verified note actor required' using errcode='42501'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Fresh note authority required' using errcode='40001'; end if;
 if jsonb_typeof(p_command) is distinct from 'object' or octet_length(p_command::text)>12000
  or action is null or action not in('place_note_source','read_note_placement','save_note_placement','unplace_note_source')
  or p_command->'schemaVersion' is distinct from '1'::jsonb then raise exception 'Invalid note placement' using errcode='22023'; end if;
 keys:=array['action','schemaVersion','organizationId','canvasId','placementId','noteId'];
 writing:=action<>'read_note_placement';
 if writing then keys:=keys||array['operationId']; end if;
 if action in('place_note_source','save_note_placement') then keys:=keys||array['layout']; end if;
 if action='place_note_source' then keys:=keys||array['expectedSourceRevision'];
 elsif writing then keys:=keys||array['expectedPlacementRevision']; end if;
 if exists(select 1 from jsonb_object_keys(p_command) k where not k=any(keys))
  or not p_command ?& keys then raise exception 'Invalid placement fields' using errcode='22023'; end if;
 org:=(p_command->>'organizationId')::uuid; note:=(p_command->>'noteId')::uuid; placement:=(p_command->>'placementId')::uuid;
 scope:=coalesce(p_command->>'canvasId','default');
 if org is null or note is null or placement is null or note=placement or
  (scope<>'default' and scope !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'Invalid placement identity' using errcode='22023'; end if;
 perform 1 from public.organizations where user_id=org for update nowait;
 if not found then raise exception 'Note access unavailable' using errcode='42501'; end if;
 source:=public.organization_note_source_command(p_actor_id,jsonb_build_object('action','read','organizationId',org,'noteId',note));
 if writing then
  perform public.guard_organization_closure(org,false);
  if source->'canEdit' is distinct from 'true'::jsonb then raise exception 'Note editing unavailable' using errcode='42501'; end if;
 end if;
 perform 1 from public.workspace_source_audiences where org_id=org and canvas_id=scope for share nowait;
 perform 1 from public.workspace_source_audience_members where org_id=org and canvas_id=scope for share nowait;
 if not public.workspace_source_scope_exists(org,scope) or not public.workspace_canvas_actor_can(org,scope,p_actor_id,case when writing then 'edit' else 'view' end) then
  raise exception 'Canvas access required' using errcode='42501'; end if;
 if action in('place_note_source','save_note_placement') then perform public.validate_independent_form_layout(p_command->'layout'); end if;
 if action='place_note_source' and coalesce(p_command->>'expectedSourceRevision','') !~ '^[a-f0-9]{64}$' then raise exception 'Invalid source revision' using errcode='22023'; end if;
 if writing and action<>'place_note_source' and (jsonb_typeof(p_command->'expectedPlacementRevision')<>'number'
  or coalesce(p_command->>'expectedPlacementRevision','') !~ '^[0-9]+$'
  or (p_command->>'expectedPlacementRevision')::numeric>9007199254740990) then raise exception 'Invalid placement revision' using errcode='22023'; end if;
 if writing then
  op:=(p_command->>'operationId')::uuid; if op is null then raise exception 'Operation required' using errcode='22023'; end if;
  digest:=encode(sha256(convert_to(p_command::text,'UTF8')),'hex');
  select * into prior from public.organization_note_placement_operations where org_id=org and operation_id=op;
  if found then
   if prior.actor_id<>p_actor_id or prior.operation_hash<>digest then raise exception 'Placement operation reused' using errcode='23505'; end if;
   return prior.result;
  end if;
 end if;
 select * into p from public.organization_note_placements where org_id=org and id=placement for update nowait;
 if action='place_note_source' then
  if p.id is not null then raise exception 'Placement identity already used' using errcode='23505'; end if;
  if source->>'revision'<>p_command->>'expectedSourceRevision' then raise exception 'Note changed; reload source' using errcode='40001'; end if;
  select case when scope='default' then state else (select e->'state' from jsonb_array_elements(coalesce(state#>'{workspaceCatalog,entries}','[]'))e where e->>'id'=scope) end
   into raw_canvas from public.organization_workspace_boards where org_id=org;
  if exists(select 1 from jsonb_array_elements(coalesce(raw_canvas#>'{particleGraph,particles}','[]')) n where n->>'id'=placement::text)
   or exists(select 1 from public.organization_workspace_placements where org_id=org and id=placement)
   then raise exception 'Placement identity already used' using errcode='23505'; end if;
  if jsonb_array_length(coalesce(raw_canvas#>'{particleGraph,particles}','[]'))+
   (select count(*) from public.organization_workspace_placements where org_id=org and canvas_id=scope)+
   (select count(*) from public.organization_note_placements where org_id=org and canvas_id=scope and not removed)>=500 then raise exception 'Canvas is full' using errcode='22023'; end if;
  insert into public.organization_note_placements(org_id,id,note_id,canvas_id,layout) values(org,placement,note,scope,p_command->'layout') returning * into p;
 else
  if p.id is null or p.removed or p.note_id<>note or p.canvas_id<>scope then raise exception 'Placement unavailable' using errcode='42501'; end if;
  if writing then
   if p.revision<>(p_command->>'expectedPlacementRevision')::bigint then raise exception 'Placement changed; reload canvas' using errcode='40001'; end if;
   update public.organization_note_placements set layout=case when action='save_note_placement' then p_command->'layout' else layout end,
    removed=action='unplace_note_source',revision=revision+1,updated_at=clock_timestamp() where org_id=org and id=placement returning * into p;
  end if;
 end if;
 result:=jsonb_build_object('schemaVersion',1,'organizationId',org,'canvasId',case when scope='default' then null else scope end,'noteId',note,'placementId',placement,'revision',p.revision);
 if not writing then return result||jsonb_build_object('layout',p.layout,'sourceRevision',source->'revision'); end if;
 result:=result||jsonb_build_object('operationId',op);
 if action='unplace_note_source' then result:=result||jsonb_build_object('removed',true); end if;
 insert into public.organization_note_placement_operations(org_id,operation_id,actor_id,placement_id,operation_hash,result) values(org,op,p_actor_id,placement,digest,result);
 return result;
exception when lock_not_available then raise exception 'Note source or canvas authority is changing' using errcode='40001';
 when invalid_text_representation or numeric_value_out_of_range then raise exception 'Invalid note placement' using errcode='22023';
end $$;
revoke all on function public.organization_note_placement_command(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.organization_note_placement_command(uuid,jsonb) to service_role;

create function public.independent_note_occurrences(p_state jsonb) returns table(canvas_id text,particle jsonb)
language sql immutable set search_path='' as $$
 select 'default',p from jsonb_array_elements(coalesce(p_state#>'{particleGraph,particles}','[]'))p
 union all select e->>'id',p from jsonb_array_elements(coalesce(p_state#>'{workspaceCatalog,entries}','[]'))e
 cross join lateral jsonb_array_elements(coalesce(e#>'{state,particleGraph,particles}','[]'))p;
$$;
create function public.guard_independent_note_board() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'DELETE' and exists(select 1 from public.independent_note_occurrences(new.state)n where
  n.particle#>>'{data,widget,source,kind}'='organization_note'
  or exists(select 1 from public.organization_note_placements p where p.org_id=new.org_id and p.id::text=n.particle->>'id')) then
  raise exception 'Use the note placement command' using errcode='42501'; end if;
 -- Canvas removal cannot silently discard an active placement. Unlink first.
 if tg_op in('UPDATE','DELETE') and exists(select 1 from public.organization_note_placements p where p.org_id=old.org_id and not p.removed and
  (tg_op='DELETE' or (p.canvas_id<>'default' and not exists(select 1 from jsonb_array_elements(coalesce(new.state#>'{workspaceCatalog,entries}','[]'))e where e->>'id'=p.canvas_id)))) then
  raise exception 'Remove note placements before removing their canvas' using errcode='42501'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger guard_independent_note_board before insert or update or delete on public.organization_workspace_boards
 for each row execute function public.guard_independent_note_board();

create function public.project_independent_note_canvas(p_org uuid,p_canvas text,p_state jsonb,p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare graph jsonb; additions jsonb; nodes jsonb; links jsonb; clock bigint; raw_links jsonb;
begin
 if not public.workspace_source_scope_exists(p_org,p_canvas) or not public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'view') then return p_state; end if;
 if not exists(select 1 from public.organization_note_placements where org_id=p_org and canvas_id=p_canvas) then return p_state; end if;
 select coalesce(jsonb_agg(p.layout||jsonb_build_object('id',p.id,'workspaceId',p_org,'type','activity',
  'title',coalesce(nullif(left((regexp_split_to_array(trim(n.body->>'content'),E'\\n'))[1],240),''),'New note'),'description','',
  'status','backlog','revision',p.revision,'createdAt',to_char(p.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'updatedAt',to_char(p.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'data',jsonb_build_object('template','task','steps','[]'::jsonb,'widget',jsonb_build_object('kind','notes','sourceRevision',n.revision_token,
   'source',jsonb_build_object('schemaVersion',1,'kind','organization_note','organizationId',p_org,'noteId',n.id)))) order by p.created_at,p.id),'[]') into additions
 from public.organization_note_placements p join public.organization_notes n on n.org_id=p.org_id and n.id=p.note_id
 where p.org_id=p_org and p.canvas_id=p_canvas and not p.removed and public.independent_note_actor_can_read(p_org,p_actor);
 graph:=coalesce(p_state->'particleGraph',jsonb_build_object('schemaVersion',1,'workspaceId',p_org,'revision',0,'minimumBaseRevision',0,'rootId',null,'particles','[]'::jsonb,'connections','[]'::jsonb,'receipts','[]'::jsonb));
 nodes:=coalesce(graph->'particles','[]')||additions;
 select greatest(coalesce((graph->>'revision')::bigint,0),coalesce((select revision from public.organization_form_canvas_clocks where org_id=p_org and canvas_id=p_canvas),0)) into clock;
 select case when p_canvas='default' then state#>'{particleGraph,connections}' else (select e#>'{state,particleGraph,connections}' from jsonb_array_elements(coalesce(state#>'{workspaceCatalog,entries}','[]'))e where e->>'id'=p_canvas) end into raw_links from public.organization_workspace_boards where org_id=p_org;
 select coalesce(jsonb_agg(e order by n),'[]') into links from jsonb_array_elements(coalesce(raw_links,graph->'connections','[]')) with ordinality x(e,n)
 where exists(select 1 from jsonb_array_elements(nodes)p where p->>'id'=e->>'source') and exists(select 1 from jsonb_array_elements(nodes)p where p->>'id'=e->>'target');
 return coalesce(p_state,'{}')||jsonb_build_object('particleGraph',graph||jsonb_build_object('revision',clock,'particles',nodes,'connections',links));
end $$;
create function public.project_independent_notes(p_org uuid,p_state jsonb,p_actor uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare result jsonb; entries jsonb;
begin
 result:=public.project_independent_note_canvas(p_org,'default',p_state,p_actor);
 if p_state#>'{workspaceCatalog,entries}' is not null then
  select coalesce(jsonb_agg(jsonb_set(e,'{state}',public.project_independent_note_canvas(p_org,e->>'id',e->'state',p_actor)) order by n),'[]') into entries
   from jsonb_array_elements(p_state#>'{workspaceCatalog,entries}') with ordinality x(e,n);
  result:=jsonb_set(result,'{workspaceCatalog,entries}',entries);
 end if;
 return result;
end $$;
alter function public.read_workspace_canvas_projection(uuid,uuid) rename to read_workspace_canvas_projection_before_notes;
revoke all on function public.read_workspace_canvas_projection_before_notes(uuid,uuid) from public,anon,authenticated,service_role;
create function public.read_workspace_canvas_projection(p_org_id uuid,p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;begin result:=public.read_workspace_canvas_projection_before_notes(p_org_id,p_actor_id);if result is null then return null;end if;return jsonb_build_object('state',public.project_independent_notes(p_org_id,result->'state',p_actor_id));end $$;
revoke all on function public.read_workspace_canvas_projection(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_workspace_canvas_projection(uuid,uuid) to service_role;
create function public.merge_independent_note_canvas(p_org uuid,p_canvas text,p_before jsonb,p_visible jsonb,p_next jsonb,p_bound boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare graph jsonb; nodes jsonb; links jsonb; hidden jsonb; expected jsonb; candidate jsonb; placement record;
begin
 if p_before->'particleGraph' is not distinct from p_next->'particleGraph' then return p_next; end if;
 if not exists(select 1 from public.organization_form_canvas_clocks where org_id=p_org and canvas_id=p_canvas)
  and not exists(select 1 from public.organization_note_placements where org_id=p_org and canvas_id=p_canvas) then return p_next; end if;
 if not p_bound then raise exception 'Reload note projection before saving.' using errcode='PT409'; end if;
 graph:=p_next->'particleGraph'; nodes:=coalesce(graph->'particles','[]'); links:=coalesce(graph->'connections','[]');
 for placement in select id from public.organization_note_placements where org_id=p_org and canvas_id=p_canvas loop
  select p into expected from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,particles}','[]')) p where p->>'id'=placement.id::text;
  select p into candidate from jsonb_array_elements(nodes) p where p->>'id'=placement.id::text;
  if expected is distinct from candidate then raise exception 'Use the note placement command.' using errcode='42501'; end if;
 end loop;
 select coalesce(jsonb_agg(p order by n),'[]') into nodes from jsonb_array_elements(nodes) with ordinality x(p,n)
  where not exists(select 1 from public.organization_note_placements where org_id=p_org and canvas_id=p_canvas and id=(p->>'id')::uuid);
 select coalesce(jsonb_agg(e order by n),'[]') into hidden from jsonb_array_elements(coalesce(p_before#>'{particleGraph,connections}','[]')) with ordinality x(e,n)
  where not exists(select 1 from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,connections}','[]')) v where v->>'id'=e->>'id');
 if exists(select 1 from jsonb_array_elements(links) e
  where exists(select 1 from public.organization_note_placements p where p.org_id=p_org and p.canvas_id=p_canvas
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
alter function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) rename to commit_workspace_board_before_notes;
revoke all on function public.commit_workspace_board_before_notes(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.commit_workspace_board(p_org_id uuid,p_actor_id uuid,p_expected_revision timestamptz,p_expected_state jsonb,p_state jsonb,p_expected_projection jsonb default null)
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
 next_state:=public.merge_independent_note_canvas(p_org_id,'default',stored,visible,p_state,p_expected_projection is not null);
 if p_state#>'{workspaceCatalog,entries}' is not null then
  select coalesce(jsonb_agg(jsonb_set(e,'{state}',public.merge_independent_note_canvas(p_org_id,e->>'id',
   (select b->'state' from jsonb_array_elements(coalesce(stored#>'{workspaceCatalog,entries}','[]')) b where b->>'id'=e->>'id'),
   (select v->'state' from jsonb_array_elements(coalesce(visible#>'{workspaceCatalog,entries}','[]')) v where v->>'id'=e->>'id'),
   e->'state',p_expected_projection is not null)) order by n),'[]') into entries
   from jsonb_array_elements(p_state#>'{workspaceCatalog,entries}') with ordinality x(e,n);
  next_state:=jsonb_set(next_state,'{workspaceCatalog,entries}',entries);
 end if;
 return public.commit_workspace_board_before_notes(p_org_id,p_actor_id,p_expected_revision,p_expected_state,next_state,p_expected_projection);
exception when lock_not_available then raise exception 'Workspace permission or content is changing; retry.' using errcode='40001';
end $$;
revoke all on function public.advance_independent_note_clock(),public.independent_note_actor_can_read(uuid,uuid),public.independent_note_occurrences(jsonb),public.guard_independent_note_board(),public.project_independent_note_canvas(uuid,text,jsonb,uuid),public.project_independent_notes(uuid,jsonb,uuid),public.merge_independent_note_canvas(uuid,text,jsonb,jsonb,jsonb,boolean) from public,anon,authenticated,service_role;
revoke all on function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;

-- Form and note placements share the existing graph identity/capacity boundary.
create function public.guard_form_note_placement_collision() returns trigger
language plpgsql security definer set search_path='' as $$
declare raw_canvas jsonb;
begin
 if exists(select 1 from public.organization_note_placements where org_id=new.org_id and id=new.id) then
  raise exception 'Placement identity already used' using errcode='23505'; end if;
 if tg_op='INSERT' then
  select case when new.canvas_id='default' then state else (select e->'state' from jsonb_array_elements(coalesce(state#>'{workspaceCatalog,entries}','[]'))e where e->>'id'=new.canvas_id) end
   into raw_canvas from public.organization_workspace_boards where org_id=new.org_id;
  if jsonb_array_length(coalesce(raw_canvas#>'{particleGraph,particles}','[]'))+
   (select count(*) from public.organization_workspace_placements where org_id=new.org_id and canvas_id=new.canvas_id)+
   (select count(*) from public.organization_note_placements where org_id=new.org_id and canvas_id=new.canvas_id and not removed)>=500 then
   raise exception 'Canvas is full' using errcode='22023'; end if;
 end if;
 return new;
end $$;
create trigger guard_form_note_placement_collision before insert or update on public.organization_workspace_placements
 for each row execute function public.guard_form_note_placement_collision();
revoke all on function public.guard_form_note_placement_collision() from public,anon,authenticated,service_role;
commit;
