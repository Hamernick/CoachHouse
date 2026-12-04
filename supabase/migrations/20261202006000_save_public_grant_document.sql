begin;
-- Origin and idempotency only. The editable body is owned by the existing roadmap section.
create table public.workspace_ai_saved_grant_documents(
  run_id uuid primary key references public.workspace_ai_public_grant_plans(run_id) on delete cascade,
  org_id uuid not null, actor_id uuid not null, source_digest text not null,
  section_id text not null, initial_revision text not null, initial_body_sha256 text not null,
  removed_at timestamptz, unique(org_id,section_id)
);
alter table public.workspace_ai_saved_grant_documents enable row level security;
revoke all on public.workspace_ai_saved_grant_documents from public,anon,authenticated,service_role;

create function public.manage_saved_public_grant_document(p_action text,p_run uuid,p_org uuid,p_actor uuid,p_canvas text,
  p_digest text,p_revision timestamptz default null,p_section jsonb default null,p_support boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org public.organizations; origin public.workspace_ai_saved_grant_documents; proof jsonb;
  chat uuid; id text:='chat-document-'||p_run::text; existing jsonb; roadmap jsonb; sections jsonb; profile jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or p_action is null or p_action not in ('read','create') then raise exception 'Document unavailable' using errcode='42501'; end if;
 select * into org from public.organizations where user_id=p_org for update nowait;
 if not found then raise exception 'Document unavailable' using errcode='42501'; end if;
 -- Keep the source turn, its dates and its personal chat stable through promotion.
 select e.conversation_id into chat from public.workspace_ai_public_grants_evidence e join public.workspace_ai_public_grant_plans p
   on p.source_id=e.run_id where p.run_id=p_run and e.org_id=p_org and e.actor_id=p_actor for share of e,p;
 if not found or public.manage_workspace_research_conversation(p_org,p_actor,p_canvas,chat,'read')->'deleted' is distinct from 'false'::jsonb
   then raise exception 'Grant chat unavailable' using errcode='42501'; end if;
 perform 1 from public.workspace_ai_runs r join public.workspace_ai_public_grant_plans p on p.run_id=r.id
   where r.id=p_run and r.org_id=p_org and r.actor_id=p_actor and r.status='succeeded' for share of r;
 if not found then raise exception 'Grant document unavailable' using errcode='42501'; end if;
 proof:=public.manage_workspace_ai_grant_plan('read',p_run,p_org,p_actor,jsonb_build_object('canvasId',p_canvas));
 if proof->>'state' is distinct from 'ready' or proof#>>'{binding,digest}' is distinct from p_digest or p_digest is null then
   raise exception 'Grant source changed' using errcode='40001'; end if;
 profile:=coalesce(org.profile,'{}'::jsonb);
 roadmap:=coalesce(profile->'roadmap','{}'::jsonb); sections:=coalesce(roadmap->'sections','[]'::jsonb);
 if jsonb_typeof(roadmap)<>'object' or jsonb_typeof(sections)<>'array' then raise exception 'Document structure changed' using errcode='40001'; end if;
 select entry into existing from jsonb_array_elements(sections) entry where entry->>'id'=id;
 select * into origin from public.workspace_ai_saved_grant_documents where run_id=p_run;
 if found then
   if origin.removed_at is not null or origin.org_id<>p_org or origin.actor_id<>p_actor or origin.source_digest<>p_digest or existing is null
     or existing->'isPublic' is distinct from 'false'::jsonb or existing->>'lastUpdated' is null or existing->>'driveSource' is not null
     or coalesce(existing->>'documentSource','editor')<>'editor' then raise exception 'Grant document changed' using errcode='40001'; end if;
   return jsonb_build_object('state','saved','sectionId',id,'updatedAt',existing->>'lastUpdated');
 end if;
 if existing is not null then raise exception 'Document ID is occupied' using errcode='40001'; end if;
 if p_action='read' then return jsonb_build_object('state','absent','sectionId',id); end if;
 if p_revision is null or p_revision is distinct from org.updated_at or jsonb_typeof(p_section) is distinct from 'object'
    or p_section->>'id' is distinct from id or p_section->>'title' is distinct from 'Grant pursuit plan'
    or p_section->'isPublic' is distinct from 'false'::jsonb or p_section->>'status' is distinct from 'in_progress'
    or p_section->>'lastUpdated' is null or nullif(p_section->>'content','') is null or p_section->>'driveSource' is not null
    or coalesce(p_section->>'documentSource','editor')<>'editor' or p_section ? 'publishedContent' then
   raise exception 'Grant document changed' using errcode='40001'; end if;
 -- Append only the new canonical section. All other saved fields and unrelated sections remain untouched.
 profile:=jsonb_set(profile,'{roadmap}',jsonb_set(roadmap,'{sections}',sections||jsonb_build_array(p_section)));
 if not public.commit_roadmap_profile(p_org,p_revision,profile,p_support,true) then raise exception 'Destination changed' using errcode='40001'; end if;
 insert into public.workspace_ai_saved_grant_documents(run_id,org_id,actor_id,source_digest,section_id,initial_revision,initial_body_sha256)
   values(p_run,p_org,p_actor,p_digest,id,p_section->>'lastUpdated',encode(sha256(convert_to(p_section->>'content','UTF8')),'hex'));
 return jsonb_build_object('state','saved','sectionId',id,'updatedAt',p_section->>'lastUpdated');
end $$;
revoke all on function public.manage_saved_public_grant_document(text,uuid,uuid,uuid,text,text,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.manage_saved_public_grant_document(text,uuid,uuid,uuid,text,text,timestamptz,jsonb,boolean) to service_role;

create function public.retire_removed_grant_section() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.workspace_ai_saved_grant_documents d set removed_at=now()
 where d.org_id=new.user_id and removed_at is null and not exists(select 1 from jsonb_array_elements(
   case when jsonb_typeof(new.profile#>'{roadmap,sections}')='array' then new.profile#>'{roadmap,sections}' else '[]'::jsonb end) s where s->>'id'=d.section_id);
 return new;
end $$;
create trigger retire_removed_grant_section after update of profile on public.organizations
 for each row when (old.profile is distinct from new.profile) execute function public.retire_removed_grant_section();
revoke all on function public.retire_removed_grant_section() from public,anon,authenticated,service_role;
commit;
