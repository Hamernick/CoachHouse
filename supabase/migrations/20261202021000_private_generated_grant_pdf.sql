begin;

-- One native file per saved private grant document. The existing operation
-- holds quota and the existing version row owns the immutable bytes. This
-- ledger binds them to the original personal chat, source revision and actor.
create table public.generated_grant_pdfs (
  request_id uuid primary key, version_id uuid not null unique, file_id uuid not null
    references public.organization_document_files(id) on delete cascade,
  org_id uuid not null, actor_id uuid not null, run_id uuid not null, canvas_id text,
  source_digest text not null, source_revision text not null, section_updated_at text not null,
  sha256 text not null, size_bytes integer not null check (size_bytes between 1 and 1048576),
  expires_at timestamptz not null default clock_timestamp()+interval '1 hour',
  unique(file_id,request_id)
);
create index generated_grant_pdfs_run on public.generated_grant_pdfs(org_id,run_id);
create index generated_grant_pdfs_expiry on public.generated_grant_pdfs(org_id,expires_at);
alter table public.generated_grant_pdfs enable row level security;
alter table public.generated_grant_pdfs force row level security;
revoke all on public.generated_grant_pdfs from public,anon,authenticated,service_role;

-- The reserved prefix previously admitted Markdown alone. Do not expose a
-- generated PDF through ordinary library/Trash/history RLS, with or without
-- the organization's optional private-Storage cutover.
create function public.is_generated_grant_pdf_path(p_path text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(p_path ~ '^[0-9a-f-]{36}/library/versions/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$',false)
$$;
create policy generated_pdf_file_boundary on public.organization_document_files as restrictive
  for all to authenticated,anon using (not public.is_generated_grant_pdf_path(storage_path))
  with check (not public.is_generated_grant_pdf_path(storage_path));
create policy generated_pdf_version_boundary on public.document_file_versions as restrictive
  for select to authenticated,anon using (not public.is_generated_grant_pdf_path(storage_path));
create policy generated_pdf_object_boundary on storage.objects as restrictive for all to authenticated,anon
  using (bucket_id<>'org-documents' or not public.is_generated_grant_pdf_path(name))
  with check (bucket_id<>'org-documents' or not public.is_generated_grant_pdf_path(name));

-- Cover the elevated app metadata/AI/folder readers too. They use the
-- canonical audience filter even when their database connection bypasses RLS.
create or replace function public.document_file_folder_actor_can(p_file uuid,p_actor uuid,p_capability text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_actor is not null and p_capability in ('view','edit','manage')
    and not exists(select 1 from public.generated_grant_pdfs where file_id=p_file)
    and not exists(select 1 from public.document_file_folder_authorities a where a.file_id=p_file
      and not public.project_folder_actor_can(a.project_id,a.folder_id,p_actor,p_capability))
$$;

create function public.check_generated_grant_pdf_object() returns trigger
language plpgsql security definer set search_path='' as $$
declare g public.generated_grant_pdfs; state text; path text;
begin
  path:=case when tg_op='DELETE' then old.name else new.name end;
  if tg_op='UPDATE' and old.bucket_id='org-documents' and public.is_generated_grant_pdf_path(old.name)
    and (old.bucket_id,old.name) is distinct from (new.bucket_id,new.name) then
    raise exception 'Immutable generated document' using errcode='42501'; end if;
  if (case when tg_op='DELETE' then old.bucket_id else new.bucket_id end)<>'org-documents'
    or not public.is_generated_grant_pdf_path(path) then
    if tg_op='DELETE' then return old;end if;return new;
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(split_part(path,'/',1),141600)) then
    raise exception 'Document operation busy' using errcode='55P03';end if;
  select * into g from public.generated_grant_pdfs where org_id::text=split_part(path,'/',1)
    and file_id::text=split_part(path,'/',4) and request_id::text=split_part(split_part(path,'/',5),'.',1) for share;
  if not found then raise exception 'Document stage unavailable' using errcode='42501'; end if;
  select o.state into state from public.document_version_operations o where o.file_id=g.file_id and o.request_id=g.request_id for share;
  if tg_op='DELETE' then
    if state='abandoned' and not exists(select 1 from public.document_file_versions v where v.storage_path=path)
      then return old; end if;
    raise exception 'Generated version deletion denied' using errcode='42501';
  end if;
  if tg_op='UPDATE' then
    if old.bucket_id=new.bucket_id and old.name=new.name and old.metadata is not distinct from new.metadata
      and (to_jsonb(old)->'version') is not distinct from (to_jsonb(new)->'version')
      then return new; end if;
    raise exception 'Immutable generated document' using errcode='42501';
  end if;
  if state is distinct from 'staged' or g.expires_at<=clock_timestamp()
    or not public.private_storage_app_reads_enabled(path)
    or not exists(select 1 from storage.buckets where id='org-documents' and public=false)
    or exists(select 1 from public.document_file_versions where storage_path=path)
    or exists(select 1 from public.document_version_operations prior where prior.source_storage_path=path
      and (prior.file_id,prior.request_id) is distinct from (g.file_id,g.request_id))
    or exists(select 1 from public.document_file_purges where file_id=g.file_id)
    or exists(select 1 from public.document_file_folder_authorities where file_id=g.file_id) then
    raise exception 'Document stage unavailable' using errcode='42501';end if;
  return new;
end $$;
revoke all on function public.check_generated_grant_pdf_object() from public,anon,authenticated,service_role;
create trigger generated_grant_pdf_object_guard before insert or update or delete on storage.objects
  for each row execute function public.check_generated_grant_pdf_object();

create or replace function public.document_file_disclosure_actor_can(p_file uuid,p_actor uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare binding public.document_file_folder_authorities%rowtype; receipt public.document_file_purges%rowtype;
begin
 if p_actor is null or exists(select 1 from public.generated_grant_pdfs where file_id=p_file) then return false; end if;
 select * into binding from public.document_file_folder_authorities where file_id=p_file;
 if found then return public.project_folder_actor_can(binding.project_id,binding.folder_id,p_actor,'view'); end if;
 select * into receipt from public.document_file_purges where file_id=p_file and folder_id is not null;
 if not found then return true; end if;
 -- Scope survives source deletion. Owner retains history even if the folder is
 -- subsequently retired; everyone else needs a current grant and membership.
 return p_actor=receipt.org_id or (
   exists(select 1 from public.organization_projects where id=receipt.folder_project_id and org_id=receipt.org_id)
   and public.project_folder_actor_can(receipt.folder_project_id,receipt.folder_id,p_actor,'view'));
end $$;
revoke all on function public.document_file_disclosure_actor_can(uuid,uuid) from public,anon,authenticated,service_role;


-- Elevated generic file mutations must not relabel an immutable PDF as an
-- ordinary shareable file. A new head is created by a matching native stage.
create function public.guard_generated_grant_pdf_head() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not public.is_generated_grant_pdf_path(old.storage_path) then
   if tg_op='DELETE' then return old;end if;return new;
 end if;
 if tg_op='DELETE' and not exists(select 1 from public.generated_grant_pdfs g
     join public.document_version_operations o on (o.file_id,o.request_id)=(g.file_id,g.request_id)
     where g.file_id=old.id and o.state<>'cleaned') then return old;end if;
 if tg_op='DELETE' or (old.id,old.org_id) is distinct from (new.id,new.org_id)
   or not public.is_generated_grant_pdf_path(new.storage_path) or new.mime_type is distinct from 'application/pdf'
   or (new.storage_path,new.size_bytes) is distinct from (old.storage_path,old.size_bytes)
      and not exists(select 1 from public.generated_grant_pdfs g join public.document_version_operations o
        on (o.file_id,o.request_id)=(g.file_id,g.request_id) where g.file_id=old.id and g.org_id=old.org_id and o.state='staged'
        and new.storage_path=g.org_id::text||'/library/versions/'||g.file_id::text||'/'||g.request_id::text||'.pdf'
        and new.size_bytes=g.size_bytes) then raise exception 'Generated file identity is retained' using errcode='42501';end if;
 return new;
end $$;
revoke all on function public.guard_generated_grant_pdf_head() from public,anon,authenticated,service_role;
create trigger guard_generated_grant_pdf_head before update or delete on public.organization_document_files
 for each row execute function public.guard_generated_grant_pdf_head();

create function public.guard_generated_grant_pdf_version() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if public.is_generated_grant_pdf_path(old.storage_path) then
   raise exception 'Published generated version is immutable' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function public.guard_generated_grant_pdf_version() from public,anon,authenticated,service_role;
create trigger guard_generated_grant_pdf_version before update or delete on public.document_file_versions
 for each row execute function public.guard_generated_grant_pdf_version();

-- Delegate only exact generated PDF paths to the above permanent fence.
-- Leave all historical Markdown, purging and retention branches unchanged.
do $migration$
declare definition text; marker text:='if exists(select 1 from public.document_version_operations where org_id=org and source_storage_path=new.name)';
begin
  definition:=pg_get_functiondef('public.guard_document_version_upload()'::regprocedure);
  if strpos(definition,marker)=0 then raise exception 'Unknown document version Storage fence';end if;
  execute replace(definition,marker,'if public.is_generated_grant_pdf_path(new.name) then return new; end if; '||marker);
end;
$migration$;

create function public.manage_generated_grant_pdf(
  p_action text,p_request uuid,p_run uuid,p_org uuid,p_actor uuid,p_canvas text,p_source_digest text,
  p_source_revision text default null,p_section_updated_at text default null,p_sha256 text default null,p_size integer default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  g public.generated_grant_pdfs; op public.document_version_operations; f public.organization_document_files;
  section jsonb; saved jsonb; object_meta jsonb; result jsonb; section_id text:='chat-document-'||p_run::text;
  file uuid; path text; actual_revision text; n bigint; existing_bytes bigint; staged_bytes bigint;
  src_time timestamptz; has_stage boolean; cleanup boolean:=p_action in('abandon','finish_cleanup');
begin
  if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor
    or p_actor is null or p_run is null or p_org is null or p_request is null or p_source_digest is null
    or p_action is null or p_action not in('reserve','commit','read','abandon','finish_cleanup') then
    raise exception 'Verified document actor required' using errcode='42501';end if;
  if not pg_try_advisory_xact_lock(hashtextextended(p_org::text,141600))
    or not pg_try_advisory_xact_lock(hashtextextended(p_org::text,0)) then
    raise exception 'Document operation busy' using errcode='55P03';end if;
  select * into g from public.generated_grant_pdfs where request_id=p_request for update;
  has_stage:=found;
  if has_stage and (g.run_id,g.org_id,g.actor_id,g.canvas_id,g.source_digest) is distinct from
    (p_run,p_org,p_actor,p_canvas,p_source_digest) then raise exception 'Document unavailable' using errcode='42501';end if;
  if not cleanup then
    -- The saved grant reader locks the organization, originating chat, source
    -- evidence, successful run and current private editor section.
    saved:=public.manage_saved_public_grant_document('read',p_run,p_org,p_actor,p_canvas,p_source_digest);
    if saved->>'state' is distinct from 'saved' or saved->>'sectionId' is distinct from section_id then
      raise exception 'Saved source unavailable' using errcode='42501';end if;
    if not (public.filter_workspace_ai_sources(p_org,coalesce(p_canvas,'default'),p_actor,'{}'::uuid[],array[section_id])->'sectionIds') ? section_id then
      raise exception 'Document source unavailable' using errcode='42501';end if;
    perform public.guard_organization_closure(p_org,true);
    if not public.private_storage_app_reads_enabled(p_org::text||'/library/')
      or not exists(select 1 from storage.buckets where id='org-documents' and public=false for share) then
      raise exception 'Private document storage required' using errcode='42501'; end if;
    -- Lock the cutover until this operation has completed.
    perform 1 from public.organization_private_storage_cutovers where org_id=p_org for share nowait;
    if not found then raise exception 'Private document storage required' using errcode='42501'; end if;
    if p_action in('reserve','commit') then
      if not exists(select 1 from public.workspace_ai_runs r where r.id=p_run and r.org_id=p_org and r.actor_id=p_actor
        and r.status='succeeded' and r.proposal::jsonb->>'responseKind'='answer'
     and r.proposal::jsonb->>'summary'='Grant planning draft prepared.' for share nowait) then raise exception 'Grant plan required' using errcode='42501';end if;
      if p_actor<>p_org then
        perform 1 from public.organization_memberships where org_id=p_org and member_id=p_actor
          and role in ('admin','staff') for share nowait;
        if not found then raise exception 'Document editing unavailable' using errcode='42501';end if;
      end if;
      if not public.has_workspace_paid_features(p_org) then raise exception 'Document storage unavailable' using errcode='42501';end if;
      if p_size is null or p_size not between 1 and 1048576 or p_sha256 is null or p_sha256!~'^[a-f0-9]{64}$'
        or p_source_revision is null or p_source_revision!~'^[a-f0-9]{64}$' or p_section_updated_at is null then
        raise exception 'Invalid generated document' using errcode='22023';end if;
      select e into section from public.organizations org, lateral jsonb_array_elements(org.profile#>'{roadmap,sections}') e
        where org.user_id=p_org and e->>'id'=section_id;
      actual_revision:=encode(sha256(convert_to(array_to_json(array[section->>'id',section->>'title',section->>'content',section->>'lastUpdated'])::text,'UTF8')),'hex');
      if actual_revision is distinct from p_source_revision or saved->>'updatedAt' is distinct from p_section_updated_at then
        raise exception 'Generated source changed' using errcode='40001';end if;
      if has_stage and (g.source_revision,g.section_updated_at,g.sha256,g.size_bytes) is distinct from
        (p_source_revision,p_section_updated_at,p_sha256,p_size) then raise exception 'Generated request changed' using errcode='40001';end if;
    end if;
  end if;
  if not has_stage then
    if p_action in ('read','abandon','finish_cleanup') then return jsonb_build_object('state','absent');end if;
    if p_action<>'reserve' then raise exception 'Missing document reservation' using errcode='40001';end if;
    select file_id into file from public.generated_grant_pdfs where org_id=p_org and run_id=p_run limit 1;
    file:=coalesce(file,gen_random_uuid());
    path:=p_org::text||'/library/versions/'||file::text||'/'||p_request::text||'.pdf';
    if not exists(select 1 from public.organization_document_files where id=file) then
      insert into public.organization_document_files(id,org_id,name,storage_path,mime_type,size_bytes,created_by)
        values(file,p_org,'Generated document.pdf',path,'application/pdf',0,p_actor);
    end if;
    if exists(select 1 from public.generated_grant_pdfs prev join public.document_version_operations o
        on o.file_id=prev.file_id and o.request_id=prev.request_id where prev.file_id=file
        and prev.source_revision=p_source_revision and o.state in ('staged','committed')) then
      raise exception 'This source revision already has a request' using errcode='40001';end if;
    select coalesce(sum(o.staged_bytes),0) into staged_bytes from public.document_version_operations o
      where o.org_id=p_org and o.state in ('staged','abandoned');
    if staged_bytes+p_size>33554432 or (select count(*) from public.document_version_operations o where o.file_id=file
      and o.state in('staged','abandoned'))>=8 then raise exception 'Document staging quota exceeded' using errcode='23514';end if;
    select coalesce((select sum(size_bytes) from public.organization_document_files where org_id=p_org),0)
      +coalesce((select sum(v.size_bytes) from public.document_file_versions v where v.org_id=p_org),0)
      +public.document_retained_source_bytes(p_org) into existing_bytes;
    if (select count(*) from public.document_file_versions v where v.file_id=file)
       +(select count(*) from public.document_version_operations o where o.file_id=file and o.state in('staged','abandoned'))>=49
      or (select coalesce(sum(v.size_bytes),0) from public.document_file_versions v where v.org_id=p_org)
         +public.document_retained_source_bytes(p_org)+staged_bytes+p_size>67108864 then
      raise exception 'Document version quota exceeded' using errcode='23514';end if;
    if existing_bytes+staged_bytes+p_size>5368709120 then raise exception 'Document storage quota exceeded' using errcode='23514';end if;
    insert into public.generated_grant_pdfs(request_id,version_id,file_id,org_id,actor_id,run_id,canvas_id,source_digest,source_revision,section_updated_at,sha256,size_bytes)
      values(p_request,gen_random_uuid(),file,p_org,p_actor,p_run,p_canvas,p_source_digest,p_source_revision,p_section_updated_at,p_sha256,p_size) returning * into g;
    insert into public.document_version_operations(file_id,request_id,org_id,actor_id,fingerprint,staged_bytes)
      values(file,p_request,p_org,p_actor,p_sha256,p_size);
  end if;
  select * into op from public.document_version_operations where file_id=g.file_id and request_id=g.request_id for update;
  if not found or op.org_id<>p_org or op.actor_id<>p_actor or op.fingerprint<>g.sha256 then
    raise exception 'Document operation unavailable' using errcode='42501';end if;
  path:=p_org::text||'/library/versions/'||g.file_id::text||'/'||p_request::text||'.pdf';
  if cleanup then
    if op.state='staged' and p_action='abandon' then
      update public.document_version_operations set state='abandoned' where file_id=g.file_id and request_id=p_request returning * into op;
    elsif op.state='abandoned' and p_action='finish_cleanup' then
      if exists(select 1 from storage.objects where bucket_id='org-documents' and name=path) then
        raise exception 'Document cleanup not complete' using errcode='40001';end if;
      update public.document_version_operations set state='cleaned',staged_bytes=0 where file_id=g.file_id and request_id=p_request returning * into op;
    end if;
  else
    select * into f from public.organization_document_files where id=g.file_id and org_id=p_org and deleted_at is null for update nowait;
    if not found or exists(select 1 from public.document_file_purges where file_id=g.file_id)
      or exists(select 1 from public.document_file_folder_authorities where file_id=g.file_id) then
      raise exception 'Private document destination unavailable' using errcode='42501';end if;
    if op.state='staged' and g.expires_at<=clock_timestamp() then raise exception 'Document reservation expired' using errcode='40001';end if;
    if p_action='commit' and op.state='staged' then
      select metadata into object_meta from storage.objects where bucket_id='org-documents' and name=path for share nowait;
      if object_meta->>'size' is distinct from g.size_bytes::text or lower(object_meta->>'mimetype') is distinct from 'application/pdf' then
        raise exception 'Document object unavailable' using errcode='40001';end if;
      src_time:=g.section_updated_at::timestamptz;
      select coalesce(max(sequence),-1)+1 into n from public.document_file_versions where file_id=g.file_id;
      update public.organization_document_files set storage_path=path,size_bytes=g.size_bytes,updated_at=clock_timestamp() where id=g.file_id;
      insert into public.document_file_versions(id,file_id,org_id,request_id,actor_id,storage_path,name,mime_type,size_bytes,content_hash,revision,
        source_updated_at,generation,sequence,request_fingerprint,request_context)
        values(g.version_id,g.file_id,p_org,p_request,p_actor,path,'Generated document.pdf','application/pdf',g.size_bytes,g.sha256,g.source_revision,
        src_time,g.file_id,n,g.sha256,jsonb_build_object('kind','generated_grant_pdf','renderer','pdf-lib','template','managed-document-text',
          'templateVersion',2,'sourceKind','grant_plan','runId',p_run,'sectionId',section_id,'sourceDigest',p_source_digest));
      update public.document_version_operations set state='committed',staged_bytes=0
        where file_id=g.file_id and request_id=p_request returning * into op;
    end if;
    if op.state='committed' and not exists(select 1 from public.document_file_versions v join storage.objects o
      on o.bucket_id='org-documents' and o.name=v.storage_path where v.id=g.version_id and v.file_id=g.file_id and v.storage_path=path
      and v.content_hash=g.sha256 and v.size_bytes=g.size_bytes and o.metadata->>'size'=g.size_bytes::text
      and lower(o.metadata->>'mimetype')='application/pdf') then raise exception 'Generated version unavailable' using errcode='40001';end if;
  end if;
  return jsonb_build_object('state',op.state,'fileId',g.file_id,'versionId',g.version_id,'requestId',g.request_id,
    'bucket','org-documents','path',path,'sizeBytes',g.size_bytes,'sha256',g.sha256,'sourceRevision',g.source_revision,
    'sectionUpdatedAt',g.section_updated_at,'templateVersion',2);
end $$;
revoke all on function public.manage_generated_grant_pdf(text,uuid,uuid,uuid,uuid,text,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.manage_generated_grant_pdf(text,uuid,uuid,uuid,uuid,text,text,text,text,text,integer) to service_role;
alter table public.generated_grant_pdfs add column published_evidence jsonb, add column published_kind text check (published_kind='grant_plan'), add column source_removed_at timestamptz;

-- Accept the exact licensed/public facts under which the original generation
-- was approved. Past notices have a permanent official URL derived from their
-- Grants.gov opportunity ID; neither chat lifetime nor a future search owns them.
create function public.capture_generated_grant_pdf_publication() returns trigger
language plpgsql security definer set search_path='' as $$
declare g public.generated_grant_pdfs; evidence jsonb; path text;
begin
 select * into g from public.generated_grant_pdfs where file_id=new.file_id and request_id=new.request_id;
 if not found or new.state=old.state then return new; end if;
 path:=g.org_id::text||'/library/versions/'||g.file_id::text||'/'||g.request_id::text||'.pdf';
 if old.state='staged' and new.state='committed' then
   select e.receipt->'evidence' into evidence from public.workspace_ai_public_grant_plans p
   join public.workspace_ai_public_grants_evidence e on e.run_id=p.source_id
   join public.workspace_ai_runs r on r.id=p.run_id and r.org_id=g.org_id and r.actor_id=g.actor_id
   where p.run_id=g.run_id and e.org_id=g.org_id and e.actor_id=g.actor_id and p.digest=g.source_digest and r.status='succeeded' and r.proposal::jsonb->>'responseKind'='answer'
     and r.proposal::jsonb->>'summary'='Grant planning draft prepared.' for share of e,p,r;
   if evidence->>'provider' is distinct from 'grants_gov' or
     encode(sha256(convert_to(evidence::text,'UTF8')),'hex') is distinct from g.source_digest
     or not exists(select 1 from public.document_file_versions where id=g.version_id and file_id=g.file_id
       and content_hash=g.sha256 and storage_path=path) then
     raise exception 'Generated document source unavailable' using errcode='42501';end if;
   update public.generated_grant_pdfs set published_evidence=evidence,published_kind='grant_plan' where request_id=g.request_id;
 elsif old.state='staged' and new.state='abandoned' then null;
 elsif old.state='abandoned' and new.state='cleaned' and not exists(
   select 1 from storage.objects where bucket_id='org-documents' and name=path) then null;
 else raise exception 'Invalid generated document transition' using errcode='40001';end if;
 return new;
end $$;
revoke all on function public.capture_generated_grant_pdf_publication() from public,anon,authenticated,service_role;
create trigger capture_generated_grant_pdf_publication before update of state on public.document_version_operations
 for each row execute function public.capture_generated_grant_pdf_publication();

create function public.retire_removed_generated_pdf_source() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.generated_grant_pdfs g set source_removed_at=clock_timestamp() where g.org_id=new.user_id
   and g.source_removed_at is null and not exists(select 1 from jsonb_array_elements(
    case when jsonb_typeof(new.profile#>'{roadmap,sections}')='array' then new.profile#>'{roadmap,sections}' else '[]'::jsonb end) s
    where s->>'id'='chat-document-'||g.run_id::text);
 return new;
end $$;
revoke all on function public.retire_removed_generated_pdf_source() from public,anon,authenticated,service_role;
create trigger retire_removed_generated_pdf_source after update of profile on public.organizations
 for each row when ((old.profile#>'{roadmap,sections}') is distinct from (new.profile#>'{roadmap,sections}'))
 execute function public.retire_removed_generated_pdf_source();

create function public.keep_generated_pdf_bucket_private() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.id='org-documents' and (tg_op='DELETE' or (old.id,old.name,old.public) is distinct from (new.id,new.name,new.public))
   and (tg_op='DELETE' or new.id<>old.id or new.name<>old.name or new.public is distinct from false)
   and (exists(select 1 from public.generated_grant_pdfs g join public.document_version_operations o
     on (o.file_id,o.request_id)=(g.file_id,g.request_id) where o.state in('staged','committed','abandoned'))
     or exists(select 1 from storage.objects where bucket_id='org-documents' and public.is_generated_grant_pdf_path(name))) then
   raise exception 'Retained private documents require a private bucket' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function public.keep_generated_pdf_bucket_private() from public,anon,authenticated,service_role;
create trigger keep_generated_pdf_bucket_private before update of id,name,public or delete on storage.buckets
 for each row execute function public.keep_generated_pdf_bucket_private();

create function public.read_saved_generated_grant_pdf(p_org uuid,p_actor uuid,p_file uuid,p_version uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.generated_grant_pdfs; section_id text; path text; copy_access jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or public.can_read_workspace_particle_origins(p_org,p_actor) is distinct from true
   or not(p_actor=p_org or exists(select 1 from public.organization_memberships where org_id=p_org and member_id=p_actor for share nowait)) then
   raise exception 'Private saved document unavailable' using errcode='42501';end if;
 select * into g from public.generated_grant_pdfs where org_id=p_org and actor_id=p_actor and file_id=p_file
   and version_id=p_version and source_removed_at is null for share nowait;
 if not found or g.published_kind is distinct from 'grant_plan' or g.published_evidence->>'provider' is distinct from 'grants_gov'
   or encode(sha256(convert_to(g.published_evidence::text,'UTF8')),'hex') is distinct from g.source_digest then
   raise exception 'Private saved document unavailable' using errcode='42501';end if;
 section_id:='chat-document-'||g.run_id::text;
 path:=p_org::text||'/library/versions/'||g.file_id::text||'/'||g.request_id::text||'.pdf';
 if not exists(select 1 from public.organizations o cross join lateral jsonb_array_elements(
      case when jsonb_typeof(o.profile#>'{roadmap,sections}')='array' then o.profile#>'{roadmap,sections}' else '[]'::jsonb end) s
      where o.user_id=p_org and s->>'id'=section_id and s->'isPublic'='false'::jsonb
        and s->>'driveSource' is null and coalesce(s->>'documentSource','editor')='editor' for share of o nowait)
   or public.core_document_folder_actor_can(p_org,section_id,p_actor,'view') is distinct from true
   or not exists(select 1 from public.organization_private_storage_cutovers where org_id=p_org for share nowait)
   or not exists(select 1 from storage.buckets where id='org-documents' and public=false for share nowait)
   or exists(select 1 from public.document_file_folder_authorities where file_id=p_file)
   or exists(select 1 from public.document_file_purges where file_id=p_file)
   or not exists(select 1 from public.organization_document_files f join public.document_file_versions v
         on v.file_id=f.id and v.org_id=f.org_id join public.document_version_operations op
         on op.file_id=f.id and op.request_id=v.request_id join storage.objects o on o.bucket_id='org-documents' and o.name=v.storage_path
      where f.id=p_file and f.org_id=p_org and f.deleted_at is null and op.state='committed' and op.actor_id=p_actor
        and v.id=p_version and v.request_id=g.request_id and v.storage_path=path and v.content_hash=g.sha256 and v.size_bytes=g.size_bytes
        and o.metadata->>'size'=g.size_bytes::text and lower(o.metadata->>'mimetype')='application/pdf' for share of f,v,op,o nowait) then
   raise exception 'Private saved document unavailable' using errcode='42501';end if;
 copy_access:=public.read_workspace_ai_document_copy_sources(p_org,p_actor,array[section_id]);
 if jsonb_typeof(copy_access->'blockedSectionIds') is distinct from 'array' or (copy_access->'blockedSectionIds') ? section_id then
   raise exception 'Private saved document unavailable' using errcode='42501';end if;
 return jsonb_build_object('state','committed','fileId',g.file_id,'versionId',g.version_id,'requestId',g.request_id,
    'bucket','org-documents','path',path,'sizeBytes',g.size_bytes,'sha256',g.sha256,'sourceRevision',g.source_revision,
    'sectionUpdatedAt',g.section_updated_at,'templateVersion',2);
end $$;
revoke all on function public.read_saved_generated_grant_pdf(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_saved_generated_grant_pdf(uuid,uuid,uuid,uuid) to service_role;

create function public.list_saved_generated_grant_pdfs(p_org uuid,p_actor uuid,p_section text,p_before_sequence bigint default null,p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item record; entries jsonb:='[]'::jsonb; last_sequence bigint; more boolean:=false;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or p_section is null or p_section !~ '^chat-document-[a-f0-9-]{36}$' or p_limit is null or p_limit not between 1 and 20
   or p_before_sequence<0 then raise exception 'Invalid saved document listing' using errcode='42501';end if;
 for item in select g.file_id,g.version_id,v.sequence from public.generated_grant_pdfs g join public.document_file_versions v
   on v.file_id=g.file_id and v.id=g.version_id where g.org_id=p_org and g.actor_id=p_actor and g.run_id=substring(p_section from 15)::uuid
   and (p_before_sequence is null or v.sequence<p_before_sequence) order by v.sequence desc limit p_limit+1 loop
   perform public.read_saved_generated_grant_pdf(p_org,p_actor,item.file_id,item.version_id);
   if jsonb_array_length(entries)=p_limit then more:=true;exit;end if;
   entries:=entries||jsonb_build_array(jsonb_build_object('fileId',item.file_id,'versionId',item.version_id,'sequence',item.sequence));
   last_sequence:=item.sequence;
 end loop;
 return jsonb_build_object('versions',entries,'nextBeforeSequence',case when more then last_sequence end);
end $$;
revoke all on function public.list_saved_generated_grant_pdfs(uuid,uuid,text,bigint,integer) from public,anon,authenticated;
grant execute on function public.list_saved_generated_grant_pdfs(uuid,uuid,text,bigint,integer) to service_role;

-- Route generated stages through their true single-object reservation. Legacy
-- Markdown cleanup continues to own its current pair of paths and folder rules.
do $migration$
declare definition text; marker constant text:='from public.document_version_operations o where org_id=p_org and state=''abandoned''';
begin
 definition:=pg_get_functiondef('public.read_abandoned_document_stages(uuid,uuid,boolean)'::regprocedure);
 if strpos(definition,marker)=0 then raise exception 'Unknown native abandoned stage reader';end if;
 execute replace(definition,marker,marker||' and not exists(select 1 from public.generated_grant_pdfs g where g.file_id=o.file_id and g.request_id=o.request_id)');
end $migration$;

create function public.reconcile_generated_grant_pdf_stages(p_org uuid,p_actor uuid,p_support boolean,p_file uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item record; pending jsonb:='[]'::jsonb; path text;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or (p_file is null)<>(p_request is null) then raise exception 'Verified document cleanup required' using errcode='42501';end if;
 perform public.assert_document_cleanup_authority(p_org,p_actor,p_support);
 for item in select g.file_id,g.request_id,o.state from public.generated_grant_pdfs g join public.document_version_operations o
    on (o.file_id,o.request_id)=(g.file_id,g.request_id) where g.org_id=p_org and o.org_id=p_org
    and (p_file is null or (g.file_id,g.request_id)=(p_file,p_request)) and
      (o.state='abandoned' or (p_file is null and o.state='staged' and g.expires_at<=clock_timestamp()))
    and not exists(select 1 from public.document_file_versions v where v.file_id=g.file_id and v.id=g.version_id)
    order by g.expires_at,g.request_id limit 4 for update of o,g skip locked loop
   path:=p_org::text||'/library/versions/'||item.file_id::text||'/'||item.request_id::text||'.pdf';
   if p_file is not null then
     if exists(select 1 from storage.objects where bucket_id='org-documents' and name=path) then
       raise exception 'Document cleanup not complete' using errcode='40001';end if;
     update public.document_version_operations set state='cleaned',staged_bytes=0
       where file_id=item.file_id and request_id=item.request_id and state='abandoned';
   else
     if item.state='staged' then update public.document_version_operations set state='abandoned'
       where file_id=item.file_id and request_id=item.request_id and state='staged';end if;
     pending:=pending||jsonb_build_array(jsonb_build_object('fileId',item.file_id,'requestId',item.request_id,'path',path));
   end if;
 end loop;
 return pending;
end $$;
revoke all on function public.reconcile_generated_grant_pdf_stages(uuid,uuid,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_generated_grant_pdf_stages(uuid,uuid,boolean,uuid,uuid) to service_role;
commit;
