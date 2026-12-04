begin;

-- A revision is a hint to re-read current authority. No source/field identity,
-- member roster, permissions or content is published on the org channel.
create table public.workspace_access_revisions (
  org_id uuid primary key references public.organizations(user_id) on delete cascade,
  revision uuid not null default gen_random_uuid()
);
alter table public.workspace_access_revisions enable row level security;
alter table public.workspace_access_revisions force row level security;
revoke all on public.workspace_access_revisions from public, anon, authenticated, service_role;
grant select on public.workspace_access_revisions to authenticated;

create function public.can_observe_workspace_access(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and public.can_read_workspace_particle_origins(p_org,auth.uid())
    and (auth.uid()=p_org or exists(select from public.organization_memberships
      where org_id=p_org and member_id=auth.uid()));
$$;
revoke all on function public.can_observe_workspace_access(uuid) from public,anon,service_role;
grant execute on function public.can_observe_workspace_access(uuid) to authenticated;
create policy workspace_access_revision_read on public.workspace_access_revisions
  for select to authenticated using (public.can_observe_workspace_access(org_id));

create function public.read_workspace_access_revision(p_org uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.can_observe_workspace_access(p_org) then
    raise exception 'Workspace unavailable' using errcode='42501';
  end if;
  return coalesce((select revision from public.workspace_access_revisions where org_id=p_org),
    '00000000-0000-0000-0000-000000000000'::uuid);
end $$;
revoke all on function public.read_workspace_access_revision(uuid) from public,anon,service_role;
grant execute on function public.read_workspace_access_revision(uuid) to authenticated;

create function public.advance_workspace_access_revision(p_org uuid) returns void
language sql security definer set search_path='' as $$
  -- One revision per org per committed transaction. Cascaded organization
  -- deletion must not recreate its revision.
  insert into public.workspace_access_revisions(org_id)
    select user_id from public.organizations where user_id=p_org
  on conflict(org_id) do update set revision=excluded.revision
    where workspace_access_revisions.xmin<>pg_current_xact_id()::xid;
$$;
revoke all on function public.advance_workspace_access_revision(uuid) from public,anon,authenticated,service_role;

create function public.mark_workspace_access_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  org uuid;
begin
  -- Include both sides if a binding moves across projects/organizations.
  -- Sorted org locks give concurrent transfers the same acquisition order.
  if tg_argv[0]='project' then
    for org in select distinct p.org_id from public.organization_projects p
      where p.id=any(array[old.project_id,new.project_id]) order by p.org_id loop
      perform public.advance_workspace_access_revision(org);
    end loop;
  else
    for org in select distinct id from unnest(array[old.org_id,new.org_id]) id
      where id is not null order by id loop
      perform public.advance_workspace_access_revision(org);
    end loop;
  end if;
  return null;
end $$;
revoke all on function public.mark_workspace_access_change() from public,anon,authenticated,service_role;

do $$
declare relation text;
begin
  foreach relation in array array['organization_memberships','organization_closures','organization_finance_access',
    'workspace_source_audiences','workspace_source_audience_members','project_folder_workspace_grants',
    'core_document_folder_authorities','organization_form_reviewers','organization_form_viewer_invitations'] loop
    execute format('create trigger workspace_access_change after insert or update or delete on public.%I
      for each row execute function public.mark_workspace_access_change(''organization'')',relation);
  end loop;
  foreach relation in array array['project_asset_folder_grants','document_file_folder_authorities','native_table_folder_authorities'] loop
    execute format('create trigger workspace_access_change after insert or update or delete on public.%I
      for each row execute function public.mark_workspace_access_change(''project'')',relation);
  end loop;
  if exists(select from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.workspace_access_revisions;
  end if;
end $$;
create trigger workspace_access_change after update of audience,access_revision on public.project_asset_folders
  for each row when ((new.audience,new.access_revision) is distinct from (old.audience,old.access_revision))
  execute function public.mark_workspace_access_change('project');
commit;
