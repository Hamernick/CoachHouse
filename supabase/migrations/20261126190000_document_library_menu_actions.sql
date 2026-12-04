begin;
create table public.document_library_names (
 org_id uuid not null references public.organizations(user_id) on delete cascade, canvas_id text not null,
 item_key text not null check(length(item_key) between 1 and 300), personal_actor text not null,
 name text not null check(name=btrim(name) and length(name) between 1 and 255),
 primary key(org_id,canvas_id,item_key,personal_actor)
);
create table public.document_library_favorites (
 org_id uuid not null references public.organizations(user_id) on delete cascade, canvas_id text not null,
 actor_id uuid not null references public.profiles(id) on delete cascade, item_key text not null check(length(item_key) between 1 and 300),
 primary key(org_id,canvas_id,actor_id,item_key)
);
alter table public.document_library_names enable row level security;
alter table public.document_library_favorites enable row level security;
revoke all on public.document_library_names,public.document_library_favorites from public,anon,authenticated,service_role;
create or replace function public.prune_document_library_folders() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    delete from public.document_library_favorites where org_id=old.org_id;
    delete from public.document_library_names where org_id=old.org_id;
    delete from public.document_library_roadmap_defaults where org_id=old.org_id;
    delete from public.document_library_folders where org_id=old.org_id;
  elsif old.state->'workspaceCatalog' is distinct from new.state->'workspaceCatalog' then
    delete from public.document_library_favorites where org_id=new.org_id and not public.workspace_source_scope_exists(org_id,canvas_id);
    delete from public.document_library_names where org_id=new.org_id and not public.workspace_source_scope_exists(org_id,canvas_id);
    delete from public.document_library_roadmap_defaults where org_id=new.org_id and not public.workspace_source_scope_exists(org_id,canvas_id);
    delete from public.document_library_folders where org_id=new.org_id and not public.workspace_source_scope_exists(org_id,canvas_id);
  end if;
  return null;
end $$;

create or replace function public.document_library_folder_command(p_org uuid,p_canvas text,p_actor uuid,p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 action text := p_command->>'action'; target uuid := (p_command->>'folderId')::uuid;
 parent uuid := (p_command->>'parentId')::uuid;
 folder public.document_library_folders%rowtype; editable boolean; manageable boolean; keys text[];
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or p_actor is distinct from public.organization_activity_actor_id()
   or current_setting('transaction_isolation') <> 'read committed' then
   raise exception 'Folder access required' using errcode='42501';
 end if;
 perform public.guard_organization_closure(p_org);
 perform 1 from public.organization_workspace_boards where org_id=p_org for share;
 if not (p_actor=p_org or exists(select 1 from public.organization_memberships where org_id=p_org and member_id=p_actor))
   or not (public.workspace_source_scope_exists(p_org,p_canvas) or (p_canvas='default' and not exists(select 1 from public.organization_workspace_boards where org_id=p_org)))
   or not public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'view') then
   raise exception 'Folder access required' using errcode='42501';
 end if;
 editable := (p_actor=p_org or exists(select 1 from public.organization_memberships where org_id=p_org and member_id=p_actor and role in ('owner','admin','staff')))
   and public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'edit');
 manageable := editable and public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'manage');
 if action='list' then
   if p_command ? 'roadmapDefaults' then
     perform public.sync_document_roadmap_folder(p_org,p_canvas,array(select jsonb_array_elements_text(p_command->'roadmapDefaults')));
   end if;
   return jsonb_build_object('canEdit',editable,'canManage',manageable,
     'aliases',coalesce((select jsonb_object_agg(item_key,name) from public.document_library_names where org_id=p_org and canvas_id=p_canvas and (personal_actor='' or personal_actor=p_actor::text)),'{}'::jsonb),
     'favorites',coalesce((select jsonb_agg(item_key order by item_key) from public.document_library_favorites where org_id=p_org and canvas_id=p_canvas and actor_id=p_actor),'[]'::jsonb),
     'roadmapFolderId',(select folder_id from public.document_library_roadmap_defaults where org_id=p_org and canvas_id=p_canvas),
     'folders',coalesce((select jsonb_agg(
     jsonb_build_object('id',f.id,'name',f.name,'parentId',f.parent_id,'revision',f.revision,'items',coalesce((select jsonb_agg(item_key order by item_key)
       from public.document_library_folder_items where folder_id=f.id),'[]'::jsonb)) order by lower(f.name),f.id)
     from public.document_library_folders f where f.org_id=p_org and f.canvas_id=p_canvas),'[]'::jsonb));
 end if;
 if action='favorite' then
   perform pg_advisory_xact_lock(hashtextextended(p_org::text || '/' || p_canvas,0));
   if p_command->>'item' like 'folder:%' and not exists(select from public.document_library_folders where org_id=p_org and canvas_id=p_canvas and id::text=substr(p_command->>'item',8)) then
     raise exception 'Folder unavailable' using errcode='23503'; end if;
   if (p_command->>'enabled')::boolean then
     insert into public.document_library_favorites values(p_org,p_canvas,p_actor,p_command->>'item') on conflict do nothing;
   else delete from public.document_library_favorites where org_id=p_org and canvas_id=p_canvas and actor_id=p_actor and item_key=p_command->>'item'; end if;
   return 'true'::jsonb;
 end if;
 if not editable then raise exception 'Folder editing access required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text || '/' || p_canvas, 0));
 if action='rename_file' then
   if (select name from public.document_library_names where org_id=p_org and canvas_id=p_canvas and item_key=p_command->>'item'
     and personal_actor=case when p_command->>'item' like 'note:%' then p_actor::text else '' end) is distinct from p_command->>'previous' then
     raise exception 'File name changed' using errcode='40001'; end if;
   insert into public.document_library_names values(p_org,p_canvas,p_command->>'item',case when p_command->>'item' like 'note:%' then p_actor::text else '' end,btrim(p_command->>'name'))
     on conflict(org_id,canvas_id,item_key,personal_actor) do update set name=excluded.name;
   return 'true'::jsonb;
 end if;
 if action='move_folder' then
   if not manageable then raise exception 'Folder management access required' using errcode='42501'; end if;
   select * into folder from public.document_library_folders where org_id=p_org and canvas_id=p_canvas and id=target for update;
   if not found or folder.revision is distinct from (p_command->>'revision')::bigint then raise exception 'Folder changed' using errcode='40001'; end if;
   if parent is not null then
     if not exists(select from public.document_library_folders where id=parent and org_id=p_org and canvas_id=p_canvas) then raise exception 'Destination unavailable' using errcode='23503'; end if;
     if exists(with recursive ancestors as (
       select id,parent_id from public.document_library_folders where id=parent
       union select f.id,f.parent_id from public.document_library_folders f join ancestors a on f.id=a.parent_id
     ) select from ancestors where id=target) then raise exception 'Folder cycle' using errcode='22023'; end if;
   end if;
   update public.document_library_folders set parent_id=parent,revision=revision+1 where id=target and parent_id is distinct from parent;
   return 'true'::jsonb;
 end if;
 if action='move' then
   if target is not null and not exists(select from public.document_library_folders where id=target and org_id=p_org and canvas_id=p_canvas) then
     raise exception 'Destination unavailable' using errcode='23503';
   end if;
   select array(select f.id::text from public.document_library_folders f join public.document_library_folder_items i on i.folder_id=f.id
     where f.org_id=p_org and f.canvas_id=p_canvas and i.item_key=p_command->>'item' order by f.id::text) into keys;
   if keys = (case when target is null then array[]::text[] else array[target::text] end) then return 'true'::jsonb; end if;
   if keys <> array(select distinct s from jsonb_array_elements_text(p_command->'fromFolderIds') s order by s) then
     raise exception 'File location changed' using errcode='40001';
   end if;
   delete from public.document_library_folder_items where folder_id::text=any(keys) and item_key=p_command->>'item';
   if target is not null then
     insert into public.document_library_folder_items values(target,p_command->>'item');
   end if;
   update public.document_library_folders set revision=revision+1 where id::text=any(keys) or id=target;
   return 'true'::jsonb;
 end if;
 if action in ('create','create_subfolder') then
   if (action='create_subfolder') <> (parent is not null) then raise exception 'Invalid parent' using errcode='23503'; end if;
   if parent = target then raise exception 'Invalid parent' using errcode='23503'; end if;
   if parent is not null then
     perform 1 from public.document_library_folders where id=parent and org_id=p_org and canvas_id=p_canvas for key share;
     if not found then raise exception 'Parent unavailable' using errcode='23503'; end if;
   end if;
   insert into public.document_library_folders(id,org_id,canvas_id,name,created_by,parent_id)
     values(target,p_org,p_canvas,btrim(p_command->>'name'),p_actor,parent) on conflict(id) do nothing;
   if not found and not exists(select 1 from public.document_library_folders where id=target and org_id=p_org and canvas_id=p_canvas and created_by=p_actor and parent_id is not distinct from parent and name=btrim(p_command->>'name')) then
     raise exception 'Folder changed' using errcode='40001'; end if;
   return 'true'::jsonb;
 end if;
 select * into folder from public.document_library_folders where id=target and org_id=p_org and canvas_id=p_canvas for update;
 if not found then raise exception 'Folder unavailable' using errcode='42501'; end if;
 if action in ('rename','delete') then
   if not manageable then raise exception 'Folder management access required' using errcode='42501'; end if;
   if folder.revision is distinct from (p_command->>'revision')::bigint then raise exception 'Folder changed' using errcode='40001'; end if;
   if action='delete' then
     delete from public.document_library_favorites where org_id=p_org and canvas_id=p_canvas and item_key='folder:'||target::text;
     delete from public.document_library_folders where id=target;
   else update public.document_library_folders set name=btrim(p_command->>'name'),revision=revision+1 where id=target; end if;
 elsif action in ('add','remove') then
   select array_agg(value) into keys from jsonb_array_elements_text(p_command->'items');
   if cardinality(keys) is null or cardinality(keys) not between 1 and 100 then raise exception 'Invalid selection' using errcode='22023'; end if;
   if action='add' then insert into public.document_library_folder_items select target,k from unnest(keys) k on conflict do nothing;
   else delete from public.document_library_folder_items where folder_id=target and item_key=any(keys); end if;
   if found then update public.document_library_folders set revision=revision+1 where id=target; end if;
 else raise exception 'Invalid folder action' using errcode='22023'; end if;
 return 'true'::jsonb;
end $$;
commit;
