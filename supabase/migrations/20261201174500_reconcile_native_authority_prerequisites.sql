-- Forward capability reconciliation for delivery and worker history.
-- Install only the missing restricted-folder capability and form lock ordering.
-- Existing functions must match their recorded staging definitions and grants.
begin;
do $bridge$
declare existing regprocedure := to_regprocedure('public.review_empty_project_folder_restriction(uuid,uuid,uuid,bigint)');
begin
 if existing is null then
  execute $install$create function public.review_empty_project_folder_restriction(
  p_project_id uuid, p_folder_id uuid, p_actor_id uuid, p_expected_revision bigint default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  review jsonb;
  eligible boolean;
begin
  select org_id into org from public.organization_projects where id=p_project_id;
  if auth.role() is distinct from 'service_role' or p_actor_id is null or org is null
    or p_actor_id is distinct from public.organization_activity_actor_id()
    or not public.can_read_workspace_particle_origins(org,p_actor_id) then
    raise exception 'Folder access required.' using errcode='42501';
  end if;
  if p_expected_revision is not null then
    perform public.guard_organization_closure(org);
    perform public.lock_workspace_source_projects(org);
    perform 1 from public.organization_projects where id=p_project_id and org_id=org for update nowait;
    -- All child references use this FK. Block concurrent placements and bindings
    -- until this transaction has checked both source tables and committed.
    perform 1 from public.project_asset_folders where project_id=p_project_id and id=p_folder_id for update nowait;
  end if;
  review:=public.project_folder_access_review(p_project_id,p_folder_id,p_actor_id);
  if p_expected_revision is not null and to_jsonb(p_expected_revision)<>review->'revision' then
    raise exception 'Folder access changed.' using errcode='40001';
  end if;
  select exists(
    select 1 from public.project_asset_folders f
    where f.project_id=p_project_id and f.id=p_folder_id and f.audience='inherited'
      and (org=p_actor_id or (f.created_by=p_actor_id and exists(
        select 1 from public.organization_memberships m where m.org_id=org and m.member_id=p_actor_id
          and m.created_at=f.creator_membership_created_at and m.role in ('owner','admin','staff'))))
      and not exists(select 1 from public.project_asset_folder_placements where project_id=p_project_id and folder_id=p_folder_id)
      and not exists(select 1 from public.document_file_folder_authorities where project_id=p_project_id and folder_id=p_folder_id)
      and not exists(select 1 from public.core_document_folder_authorities where project_id=p_project_id and folder_id=p_folder_id)
      and not exists(select 1 from public.project_folder_workspace_grants where project_id=p_project_id and folder_id=p_folder_id)
      and not exists(select 1 from public.project_asset_folder_grants where project_id=p_project_id and folder_id=p_folder_id)
  ) into eligible;
  if p_expected_revision is null then return review||jsonb_build_object('canRestrict',eligible); end if;
  if not eligible then raise exception 'Folder restriction unavailable.' using errcode='42501'; end if;
  perform public.set_project_asset_folder_access(p_project_id,p_folder_id,p_actor_id,p_expected_revision,'restricted','[]'::jsonb);
  return public.project_folder_access_review(p_project_id,p_folder_id,p_actor_id);
exception when lock_not_available then raise exception 'Folder access changed.' using errcode='40001';
end $$;
revoke all on function public.review_empty_project_folder_restriction(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.review_empty_project_folder_restriction(uuid,uuid,uuid,bigint) to service_role;$install$;
 end if;
 existing:=to_regprocedure('public.review_empty_project_folder_restriction(uuid,uuid,uuid,bigint)');
 if md5(pg_get_functiondef(existing)) is distinct from '42c98395bd6fc3cb2d69468186d83d99'
   or not has_function_privilege('service_role',existing,'EXECUTE')
   or has_function_privilege('anon',existing,'EXECUTE') or has_function_privilege('authenticated',existing,'EXECUTE') then
  raise exception 'Unexpected restricted-folder reviewer';
 end if;
end $bridge$;
-- The source dispatcher already takes FOR UPDATE on the organization. Take it
-- before the closure guard takes FOR SHARE so concurrent readers cannot deadlock
-- trying to upgrade shared locks on the same row.
do $migration$
declare
  target regprocedure := 'public.organization_form_source_command(uuid,jsonb)'::regprocedure;
  definition text := pg_get_functiondef(target);
  prior_hash constant text := '947e70f996f1ba0c30f397dcca27e7b1';
  fixed_hash constant text := '18b81bc8de1f88e2ba942363b5af059d';
  guard_call constant text := ' perform public.guard_organization_closure(org);';
begin
  if md5(definition) = fixed_hash then return; end if;
  if md5(definition) <> prior_hash then
    raise exception 'Unexpected organization form source dispatcher';
  end if;
  execute replace(definition, guard_call,
    E' perform 1 from public.organizations where user_id=org for update;\n' || guard_call);
  if md5(pg_get_functiondef(target)) <> fixed_hash then
    raise exception 'Unexpected organization form source lock order';
  end if;
end $migration$;

commit;
