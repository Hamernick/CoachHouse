-- Intersect folder placement metadata and moves with each document's current authority.
begin;

-- Resolve legacy display keys against their registered upload path. A policy
-- without an attachment and an empty standard upload slot remain ordinary items.
create function public.project_placement_legacy_file(p_org uuid,p_key text)
returns table(file_id uuid,valid boolean) language plpgsql stable security definer set search_path='' as $$
declare kind text; entry jsonb; path text; prefix text;
begin
  if p_key like 'policy:%' then
    if p_key !~ '^policy:[a-zA-Z0-9_-]+$' then return query select null::uuid,false; return; end if;
    kind:=p_key;
    prefix:=p_org::text||'/policies/'||substr(p_key,8)||'/';
    select jsonb_agg(policy) into entry from public.organizations o,
      lateral jsonb_array_elements(case when jsonb_typeof(o.profile->'policies')='array'
        then o.profile->'policies' else '[]'::jsonb end) policy
      where o.user_id=p_org and policy->>'id'=substr(p_key,8);
    if coalesce(jsonb_array_length(entry),0)<>1 then return query select null::uuid,false; return; end if;
    entry:=entry->0->'document';
  else
    select string_agg(case when n=1 then part else upper(left(part,1))||substr(part,2) end,'' order by n)
      into kind from unnest(string_to_array(substr(p_key,8),'-')) with ordinality as parts(part,n);
    if kind<>all(array['verificationLetter','articlesOfIncorporation','bylaws','stateRegistration','goodStandingCertificate',
       'w9','taxExemptCertificate','ueiConfirmation','samActiveStatus','grantsGovRegistration','gataPreQualification',
       'einConfirmationLetter','irs990s','auditedFinancials']) then return query select null::uuid,false; return; end if;
    prefix:=p_org::text||'/'||kind||'/';
    select profile#>array['documents',kind] into entry from public.organizations where user_id=p_org;
  end if;
  if entry is null or entry='null'::jsonb then return query select null::uuid,true; return; end if;
  path:=entry->>'path';
  if path is null or not starts_with(path,prefix) or length(path)<=length(prefix)
    or strpos(path,chr(92))>0 or path ~ '[[:cntrl:]]' or string_to_array(path,'/') && array['','.','..'] then
    return query select null::uuid,false; return;
  end if;
  select f.id into file_id from public.organization_document_files f where f.org_id=p_org
    and f.document_kind=kind and f.deleted_at is null and f.storage_path=path;
  return query select file_id,file_id is not null;
end $$;
revoke all on function public.project_placement_legacy_file(uuid,text) from public,anon,authenticated,service_role;

-- Private, actor-explicit check for an already-authorized placement.
create function public.project_document_placement_actor_visible(p_org uuid,p_key text,p_actor uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare file_id uuid; valid boolean; section text;
begin
  if p_actor is null then return false; end if;
  if p_key like 'organization:%' then
    begin file_id:=substr(p_key,14)::uuid;
    exception when invalid_text_representation then return false; end;
    return exists(select 1 from public.organization_document_files f where f.id=file_id and f.org_id=p_org
      and f.document_kind is null and f.deleted_at is null and public.document_file_folder_actor_can(f.id,p_actor,'view'));
  elsif p_key like 'core:%' then
    section:=substr(p_key,6);
    return section ~ '^[A-Za-z0-9_:-]{1,120}$'
      and public.core_document_folder_actor_can(p_org,section,p_actor,'view')
      and not ((public.inspect_document_copy_lineage(p_org,array[section])->'blockedSectionIds') ? section);
  elsif p_key like 'policy:%' or p_key like 'upload:%' then
    select l.file_id,l.valid into file_id,valid from public.project_placement_legacy_file(p_org,p_key) l;
    return valid and (file_id is null or public.document_file_folder_actor_can(file_id,p_actor,'view'));
  end if;
  return true;
end $$;
revoke all on function public.project_document_placement_actor_visible(uuid,text,uuid) from public,anon,authenticated,service_role;

-- This actor-bound helper answers only for an actual placement in a visible
-- project and folder. A guessed key and an inaccessible placement both fail.
create function public.can_read_project_document_alias(p_project uuid,p_key text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare org uuid; actor uuid:=auth.uid();
begin
  if p_key not like 'core:%' and p_key not like 'policy:%' and p_key not like 'upload:%' then return false; end if;
  select org_id into org from public.organization_projects where id=p_project;
  if actor is null or org is null or not public.can_read_member_workspace_org(org)
    or not public.can_read_workspace_particle_origins(org,actor) then return false; end if;
  if not exists(select 1 from public.project_asset_folder_placements x where x.project_id=p_project
    and x.file_key=p_key and public.project_folder_actor_can(p_project,x.folder_id,actor,'view')) then
    return false;
  end if;
  return public.project_document_placement_actor_visible(org,p_key,actor);
end $$;
revoke all on function public.can_read_project_document_alias(uuid,text) from public,anon;
grant execute on function public.can_read_project_document_alias(uuid,text) to authenticated,service_role;

create function public.project_document_placement_visible(p_project uuid,p_key text)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare file_id uuid;
begin
  if p_key like 'organization:%' then
    begin file_id:=substr(p_key,14)::uuid;
    exception when invalid_text_representation then return false; end;
    -- Use both existing parent and file RLS, including closure.
    return exists(select 1 from public.organization_document_files f
      join public.organization_projects p on p.org_id=f.org_id
      where p.id=p_project and f.id=file_id and f.document_kind is null and f.deleted_at is null);
  end if;
  if p_key like 'core:%' or p_key like 'upload:%' or p_key like 'policy:%' then
    return public.can_read_project_document_alias(p_project,p_key);
  end if;
  return true;
end $$;
revoke all on function public.project_document_placement_visible(uuid,text) from public,anon;
grant execute on function public.project_document_placement_visible(uuid,text) to authenticated,service_role;

create policy project_folder_placement_source on public.project_asset_folder_placements
  as restrictive for select to authenticated using (public.project_document_placement_visible(project_id,file_key));

-- Old project JSON is itself readable. Move only document-bearing legacy
-- libraries into the existing RLS tables, preserving every folder and placement.
-- Installing the ingress guard first serializes this backfill with old writers.
create function public.reject_legacy_document_placements() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Use the folder controls to place documents.' using errcode='42501';
end $$;
revoke all on function public.reject_legacy_document_placements() from public,anon,authenticated,service_role;
create trigger legacy_document_placement_write before insert or update of option_settings on public.organization_projects
for each row when (new.option_settings @? '$.assetFolders.placements[*].fileKey ? (@ like_regex "^((core|policy|upload):|organization:[{]?[0-9a-fA-F-]{32,40}[}]?$)")')
execute function public.reject_legacy_document_placements();

do $$
declare project record; state jsonb;
begin
  for project in select id,option_settings from public.organization_projects
    where option_settings @? '$.assetFolders.placements[*].fileKey ? (@ like_regex "^((core|policy|upload):|organization:[{]?[0-9a-fA-F-]{32,40}[}]?$)")'
    for update
  loop
    state:=project.option_settings->'assetFolders';
    if jsonb_typeof(state) is distinct from 'object' or state-array['folders','placements']<>'{}'::jsonb
      or jsonb_typeof(state->'folders') is distinct from 'array' or jsonb_typeof(state->'placements') is distinct from 'array'
      or jsonb_array_length(state->'folders')>100 or jsonb_array_length(state->'placements')>5000
      or exists(select 1 from jsonb_array_elements(state->'folders') f
        where jsonb_typeof(f) is distinct from 'object' or f-array['id','name']<>'{}'::jsonb
        or jsonb_typeof(f->'id') is distinct from 'string' or jsonb_typeof(f->'name') is distinct from 'string')
      or exists(select 1 from jsonb_array_elements(state->'placements') x
        where jsonb_typeof(x) is distinct from 'object' or x-array['fileKey','folderId']<>'{}'::jsonb
        or jsonb_typeof(x->'fileKey') is distinct from 'string' or jsonb_typeof(x->'folderId') is distinct from 'string') then
      raise exception 'Resolve legacy folder data for project % before migration.',project.id using errcode='22023';
    end if;
    insert into public.project_asset_folder_libraries(project_id) values(project.id);
    insert into public.project_asset_folders(project_id,id,name,position)
      select project.id,(f->>'id')::uuid,f->>'name',(n-1)::integer
      from jsonb_array_elements(state->'folders') with ordinality as folders(f,n);
    insert into public.project_asset_folder_placements(project_id,file_key,folder_id)
      select project.id,x->>'fileKey',(x->>'folderId')::uuid from jsonb_array_elements(state->'placements') x;
    update public.organization_projects set option_settings=option_settings-'assetFolders' where id=project.id;
  end loop;
end $$;

-- Copy the prior implementation privately so prepared calls retain the guarded OID.
do $$ begin
  execute replace(pg_get_functiondef('public.read_project_asset_folders_for_actor(uuid,uuid)'::regprocedure),
    'FUNCTION public.read_project_asset_folders_for_actor(', 'FUNCTION public.read_project_asset_folders_before_source_filter(');
end $$;
revoke all on function public.read_project_asset_folders_before_source_filter(uuid,uuid) from public,anon,authenticated,service_role;
create or replace function public.read_project_asset_folders_for_actor(p_project_id uuid,p_actor_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; org uuid;
begin
  result:=public.read_project_asset_folders_before_source_filter(p_project_id,p_actor_id);
  select org_id into org from public.organization_projects where id=p_project_id;
  if jsonb_typeof(result->'placements')='array' then
    result:=jsonb_set(result,'{placements}',coalesce((select jsonb_agg(item order by n)
      from jsonb_array_elements(result->'placements') with ordinality as placements(item,n)
      where public.project_document_placement_actor_visible(org,item->>'fileKey',p_actor_id)),'[]'::jsonb));
  end if;
  return result;
end $$;
revoke all on function public.read_project_asset_folders_for_actor(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_project_asset_folders_for_actor(uuid,uuid) to service_role;

do $$ begin
  execute replace(pg_get_functiondef('public.mutate_project_asset_folder(uuid,uuid,uuid,timestamptz,jsonb,uuid)'::regprocedure),
    'FUNCTION public.mutate_project_asset_folder(', 'FUNCTION public.mutate_project_asset_folder_before_source_check(');
end $$;
revoke all on function public.mutate_project_asset_folder_before_source_check(uuid,uuid,uuid,timestamptz,jsonb,uuid)
  from public,anon,authenticated,service_role;
create or replace function public.mutate_project_asset_folder(
  p_project_id uuid,p_org_id uuid,p_actor_id uuid,p_expected_updated_at timestamptz,p_change jsonb,p_new_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare file_id uuid; valid boolean; key text:=p_change->>'fileKey'; section text;
begin
  if p_change->>'type'='move' then
    if key like 'organization:%' then
      begin file_id:=substr(key,14)::uuid;
      exception when invalid_text_representation then raise exception 'Document unavailable.' using errcode='42501'; end;
      perform 1 from public.organization_document_files
        where id=file_id and org_id=p_org_id and document_kind is null and deleted_at is null for share nowait;
      if not found then raise exception 'Document unavailable.' using errcode='42501'; end if;
    elsif key like 'core:%' then
      section:=substr(key,6);
      perform public.assert_core_document_folder_access(p_org_id,section,p_actor_id,'edit');
      if not public.project_document_placement_actor_visible(p_org_id,key,p_actor_id) then
        raise exception 'Document unavailable.' using errcode='42501';
      end if;
    elsif key like 'policy:%' or key like 'upload:%' then
      perform 1 from public.organizations where user_id=p_org_id for share nowait;
      select l.file_id,l.valid into file_id,valid from public.project_placement_legacy_file(p_org_id,key) l;
      if valid is not true then raise exception 'Document unavailable.' using errcode='42501'; end if;
    end if;
    if file_id is not null then perform public.assert_document_file_folder_edit(file_id,p_actor_id); end if;
  end if;
  return public.mutate_project_asset_folder_before_source_check(
    p_project_id,p_org_id,p_actor_id,p_expected_updated_at,p_change,p_new_id);
exception when lock_not_available then raise exception 'Document access is changing. Retry.' using errcode='40001';
end $$;
revoke all on function public.mutate_project_asset_folder(uuid,uuid,uuid,timestamptz,jsonb,uuid)
  from public,anon,authenticated;
grant execute on function public.mutate_project_asset_folder(uuid,uuid,uuid,timestamptz,jsonb,uuid) to service_role;
commit;
