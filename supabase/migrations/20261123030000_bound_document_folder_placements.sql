-- A placement may return to its existing canonical folder without changing any
-- source grant. New bindings and legacy storage activation retain their gates.
begin;
create or replace function public.guard_restricted_folder_contents() returns trigger
language plpgsql security definer set search_path='' as $$
declare organization_id uuid;
begin
  select org_id into organization_id from public.organization_projects
    where id=new.project_id for update;
  if tg_table_name='project_asset_folders' then
    if new.audience='restricted' and (tg_op='INSERT' or old.audience is distinct from 'restricted')
      and exists(select 1 from public.project_asset_folder_placements
      where project_id=new.project_id and folder_id=new.id) then
      raise exception 'Source permissions must be connected before restricting a folder with files.' using errcode='42501';
    end if;
    return new;
  end if;
  if not exists(select 1 from public.project_asset_folders
    where project_id=new.project_id and id=new.folder_id and audience='restricted') then return new; end if;

  if new.file_key like 'organization:%' then
    perform 1 from public.document_file_folder_authorities a
      join public.organization_document_files f on f.id=a.file_id
      where a.project_id=new.project_id and a.folder_id=new.folder_id
        and new.file_key='organization:'||f.id::text and f.org_id=organization_id
        and f.document_kind is null and f.deleted_at is null
      for share of a,f nowait;
    if found then return new; end if;
  elsif new.file_key like 'core:%' then
    perform 1 from public.core_document_folder_authorities a
      where a.org_id=organization_id and a.project_id=new.project_id
        and a.folder_id=new.folder_id and new.file_key='core:'||a.section_id
      for share nowait;
    if found then return new; end if;
  end if;
  raise exception 'Source permissions are not enabled for restricted folders.' using errcode='42501';
exception when lock_not_available then
  raise exception 'Document access is changing. Retry.' using errcode='40001';
end $$;
revoke all on function public.guard_restricted_folder_contents() from public,anon,authenticated,service_role;
commit;
