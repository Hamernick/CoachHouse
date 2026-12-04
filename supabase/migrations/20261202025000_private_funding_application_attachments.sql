begin;
-- Applications already live in native roadmap sections. An attachment is a
-- personal reference to an accepted immutable version, never another file.
create function public.assert_funding_application_destination(p_org uuid,p_actor uuid,p_match uuid,p_resource uuid,
  p_revision integer,p_canvas text,p_write boolean) returns text language plpgsql security definer set search_path='' as $$
declare
  match public.organization_resource_opportunity_matches;
  section_id text:='application-'||p_match::text;
  result jsonb; projection jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor is null or p_write is null
    or public.organization_activity_actor_id() is distinct from p_actor or p_match is null
    or not public.can_read_workspace_particle_origins(p_org,p_actor) then
    raise exception 'Funding application unavailable' using errcode='42501';
  end if;
  select * into match from public.organization_resource_opportunity_matches m where m.id=p_match and m.org_id=p_org
    and m.resource_id=p_resource and m.canvas_id is not distinct from p_canvas;
  if not found or match.status<>'saved' or match.opportunity_id is null then
    raise exception 'Funding application unavailable' using errcode='42501'; end if;
  -- The canonical Finance RPC locks the resource, its source files, membership
  -- and current finance grant. It validates the board identity and revision.
  result:=public.manage_resource_opportunity_matches('list',p_org,p_actor,p_resource,p_revision,p_canvas,
    jsonb_build_object('externalIds',jsonb_build_array(match.external_id)));
  if not exists(select from jsonb_array_elements(result->'matches') item where item->>'id'=p_match::text
       and item->>'status'='saved' and item->>'opportunity_id'=match.opportunity_id::text)
     or not exists(select from public.organization_finance_opportunities o where o.id=match.opportunity_id and o.org_id=p_org for share nowait)
     or not public.workspace_canvas_actor_can(p_org,coalesce(p_canvas,'default'),p_actor,'view') then
    raise exception 'Funding application unavailable' using errcode='42501'; end if;
  if p_write and p_actor<>p_org and not exists(select from public.organization_memberships m
      join public.organization_finance_access f on f.org_id=m.org_id and f.member_id=m.member_id
      where m.org_id=p_org and m.member_id=p_actor and m.role in ('owner','admin','staff') and f.access_level='manager'
      for share of m,f nowait) then raise exception 'Funding application editing unavailable' using errcode='42501'; end if;
  if not exists(select from public.organizations o cross join lateral jsonb_array_elements(o.profile#>'{roadmap,sections}') s
      where o.user_id=p_org and s->>'id'=section_id and s->'isPublic'='false'::jsonb
      and s->>'driveSource' is null and coalesce(s->>'documentSource','editor')='editor' for share of o nowait) then
    raise exception 'Funding application unavailable' using errcode='42501'; end if;
  perform public.assert_core_document_folder_access(p_org,section_id,p_actor,case when p_write then 'edit' else 'view' end);
  projection:=public.read_workspace_ai_document_copy_sources(p_org,p_actor,array[section_id]);
  if jsonb_typeof(projection->'blockedSectionIds') is distinct from 'array' or (projection->'blockedSectionIds') ? section_id then
    raise exception 'Funding application unavailable' using errcode='42501'; end if;
  return section_id;
end $$;
revoke all on function public.assert_funding_application_destination(uuid,uuid,uuid,uuid,integer,text,boolean)
  from public,anon,authenticated,service_role;

create table public.funding_application_pdf_attachments(
  org_id uuid not null references public.organizations(user_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  match_id uuid not null references public.organization_resource_opportunity_matches(id) on delete cascade,
  file_id uuid not null references public.organization_document_files(id) on delete cascade,
  version_id uuid not null references public.document_file_versions(id) on delete cascade,
  primary key(org_id,actor_id,match_id,version_id)
);
create index funding_application_pdf_versions on public.funding_application_pdf_attachments(version_id);
alter table public.funding_application_pdf_attachments enable row level security;
alter table public.funding_application_pdf_attachments force row level security;
revoke all on public.funding_application_pdf_attachments from public,anon,authenticated,service_role;

create function public.manage_funding_application_pdf(p_action text,p_org uuid,p_actor uuid,p_match uuid,p_resource uuid,
  p_revision integer,p_canvas text,p_file uuid default null,p_version uuid default null,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.funding_application_pdf_attachments; saved jsonb; refs jsonb:='[]'; section_id text;
begin
  if p_action is null or p_action not in ('attach','list','open','remove') then
    raise exception 'Funding attachment unavailable' using errcode='22023'; end if;
  section_id:=public.assert_funding_application_destination(p_org,p_actor,p_match,p_resource,p_revision,p_canvas,p_action in('attach','remove'));
  if p_action='list' then
    if p_file is not null or p_version is not null then raise exception 'Invalid attachment list' using errcode='22023'; end if;
    for item in select * from public.funding_application_pdf_attachments a where a.org_id=p_org and a.actor_id=p_actor and a.match_id=p_match
      and (p_after is null or a.version_id>p_after) order by a.version_id loop
      begin
        saved:=public.read_saved_generated_grant_pdf(p_org,p_actor,item.file_id,item.version_id);
      exception when insufficient_privilege then continue; end;
      refs:=refs||jsonb_build_array(jsonb_build_object('fileId',item.file_id,'versionId',item.version_id,'sha256',saved->>'sha256'));
      if jsonb_array_length(refs)=10 then exit; end if;
    end loop;
    return jsonb_build_object('sectionId',section_id,'attachments',refs);
  end if;
  if p_file is null or p_version is null or p_after is not null then
    raise exception 'Invalid attachment reference' using errcode='22023'; end if;
  if p_action='remove' then
    delete from public.funding_application_pdf_attachments where org_id=p_org and actor_id=p_actor and match_id=p_match
      and file_id=p_file and version_id=p_version;
    return jsonb_build_object('sectionId',section_id,'removed',true);
  end if;
  if p_action='open' and not exists(select from public.funding_application_pdf_attachments where org_id=p_org and actor_id=p_actor
      and match_id=p_match and file_id=p_file and version_id=p_version for share nowait) then
    raise exception 'Funding attachment unavailable' using errcode='42501'; end if;
  saved:=public.read_saved_generated_grant_pdf(p_org,p_actor,p_file,p_version);
  if saved->>'state' is distinct from 'committed' or saved->>'fileId' is distinct from p_file::text
      or saved->>'versionId' is distinct from p_version::text then raise exception 'Funding attachment unavailable' using errcode='42501'; end if;
  if p_action='attach' then
    insert into public.funding_application_pdf_attachments values(p_org,p_actor,p_match,p_file,p_version) on conflict do nothing;
  end if;
  return jsonb_build_object('sectionId',section_id,'fileId',p_file,'versionId',p_version,'sha256',saved->>'sha256');
end $$;
revoke all on function public.manage_funding_application_pdf(text,uuid,uuid,uuid,uuid,integer,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.manage_funding_application_pdf(text,uuid,uuid,uuid,uuid,integer,text,uuid,uuid,uuid) to service_role;

-- Retire pointers when the private editor application is removed or replaced.
-- A later unrelated section with the same deterministic ID cannot inherit them.
create function public.retire_funding_application_pdf_attachments() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.funding_application_pdf_attachments a where a.org_id=new.user_id and not exists(
    select from jsonb_array_elements(new.profile#>'{roadmap,sections}') s
    where s->>'id'='application-'||a.match_id::text and s->'isPublic'='false'::jsonb
      and s->>'driveSource' is null and coalesce(s->>'documentSource','editor')='editor');
  return new;
end $$;
revoke all on function public.retire_funding_application_pdf_attachments() from public,anon,authenticated,service_role;
create trigger retire_funding_application_pdf_attachments after update of profile on public.organizations for each row
when (old.profile#>'{roadmap,sections}' is distinct from new.profile#>'{roadmap,sections}')
execute function public.retire_funding_application_pdf_attachments();
commit;
