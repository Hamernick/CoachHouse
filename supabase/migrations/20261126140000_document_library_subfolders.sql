begin;
-- Existing folders stay at the root. A folder's parent is immutable.
alter table public.document_library_folders
  add column parent_id uuid,
  add unique (org_id,canvas_id,id),
  add foreign key (org_id,canvas_id,parent_id)
    references public.document_library_folders(org_id,canvas_id,id),
  add check (parent_id is distinct from id);
drop index public.document_library_folder_names;
create unique index document_library_folder_names
  on public.document_library_folders(org_id,canvas_id,lower(name)) where parent_id is null;
create unique index document_library_subfolder_names
  on public.document_library_folders(org_id,canvas_id,parent_id,lower(name)) where parent_id is not null;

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
   return jsonb_build_object('canEdit',editable,'canManage',manageable,'folders',coalesce((select jsonb_agg(
     jsonb_build_object('id',f.id,'name',f.name,'parentId',f.parent_id,'revision',f.revision,'items',coalesce((select jsonb_agg(item_key order by item_key)
       from public.document_library_folder_items where folder_id=f.id),'[]'::jsonb)) order by lower(f.name),f.id)
     from public.document_library_folders f where f.org_id=p_org and f.canvas_id=p_canvas),'[]'::jsonb));
 end if;
 if not editable then raise exception 'Folder editing access required' using errcode='42501'; end if;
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
   if action='delete' then delete from public.document_library_folders where id=target;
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
