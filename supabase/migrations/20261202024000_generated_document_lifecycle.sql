begin;

-- One native file has one issuer. Format is retained by the generated version
-- ledger; the PDF-only predecessor has no format column.
create function public.generated_document_operation_path(g public.generated_grant_pdfs) returns text
language sql immutable set search_path='' as $$
 select g.org_id::text||'/library/versions/'||g.file_id::text||'/'||g.request_id::text||'.'||coalesce(to_jsonb(g)->>'format','pdf')
$$;
revoke all on function public.generated_document_operation_path(public.generated_grant_pdfs) from public,anon,authenticated,service_role;

create function public.generated_document_purge_paths(p_org uuid,p_file uuid) returns text[]
language plpgsql stable security definer set search_path='' as $$
declare paths text[];
begin
 if not exists(select 1 from public.generated_grant_pdfs g where g.org_id=p_org and g.file_id=p_file) then return null;end if;
 select array_agg(distinct public.generated_document_operation_path(g) order by public.generated_document_operation_path(g)) into paths
 from public.generated_grant_pdfs g join public.document_version_operations o using(file_id,request_id)
 join public.organization_document_files f on f.id=g.file_id and f.org_id=g.org_id
 where g.file_id=p_file and g.org_id=p_org and o.org_id=p_org and o.actor_id=g.actor_id
   and (o.state<>'cleaned' or f.storage_path=public.generated_document_operation_path(g));
 if paths is null or cardinality(paths)>151
   or exists(select 1 from public.organization_document_files f where f.id=p_file and
     (f.org_id<>p_org or not(f.storage_path=any(paths))))
   or exists(select 1 from public.document_file_versions v where v.file_id=p_file and
     (v.org_id<>p_org or not(v.storage_path=any(paths)) or not exists(select 1 from public.generated_grant_pdfs g
      where (g.file_id,g.version_id,g.request_id)=(p_file,v.id,v.request_id) and public.generated_document_operation_path(g)=v.storage_path)))
   or exists(select 1 from public.document_version_operations o where o.file_id=p_file and
      (o.org_id<>p_org or not exists(select 1 from public.generated_grant_pdfs g
       where (g.file_id,g.request_id,g.actor_id)=(o.file_id,o.request_id,o.actor_id))
       or (o.state<>'cleaned' and o.source_storage_path is not null and not(o.source_storage_path=any(paths)))))
   or exists(select 1 from storage.objects o where o.bucket_id='org-documents' and
     starts_with(o.name,p_org::text||'/library/versions/'||p_file::text||'/') and not(o.name=any(paths))) then
   raise exception 'Generated document ownership requires reconciliation' using errcode='PT409';end if;
 return paths;
end $$;
revoke all on function public.generated_document_purge_paths(uuid,uuid) from public,anon,authenticated,service_role;

-- A native delete/restore is an edit. Keep a durable grant file private to
-- its issuer and recheck the current destination, saved private source, folder,
-- membership and paid entitlement. Never expose the file body via cleanup.
create function public.assert_generated_document_issuer(p_org uuid,p_file uuid,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$
declare g public.generated_grant_pdfs; section_id text; lineage jsonb;
begin
 perform public.guard_uploaded_document_organization(p_org);
 select * into g from public.generated_grant_pdfs where org_id=p_org and file_id=p_file
   and actor_id=p_actor and published_evidence is not null order by expires_at desc limit 1 for share nowait;
 if not found or g.source_removed_at is not null or p_actor is null or not public.has_workspace_paid_features(p_org)
   or (p_actor<>p_org and not exists(select 1 from public.organization_memberships where org_id=p_org
     and member_id=p_actor and role in('admin','staff') for share nowait))
   or exists(select 1 from public.generated_grant_pdfs where file_id=p_file and actor_id<>p_actor)
   or exists(select 1 from public.document_file_folder_authorities where file_id=p_file)
   or not exists(select 1 from public.organization_private_storage_cutovers where org_id=p_org for share nowait)
   or not exists(select 1 from storage.buckets where id='org-documents' and public=false for share nowait) then
     raise exception 'Generated document unavailable' using errcode='42501';end if;
 section_id:='chat-document-'||g.run_id::text;
 if public.core_document_folder_actor_can(p_org,section_id,p_actor,'edit') is distinct from true
   or not exists(select 1 from public.organizations o cross join lateral jsonb_array_elements(o.profile#>'{roadmap,sections}') s
     where o.user_id=p_org and s->>'id'=section_id and s->'isPublic'='false'::jsonb and s->>'driveSource' is null
       and coalesce(s->>'documentSource','editor')='editor' for share of o nowait) then
     raise exception 'Generated document unavailable' using errcode='42501';end if;
 lineage:=public.inspect_document_copy_lineage(p_org,array[section_id]);
 if jsonb_typeof(lineage->'blockedSectionIds') is distinct from 'array' or (lineage->'blockedSectionIds') ? section_id then
   raise exception 'Generated document unavailable' using errcode='42501';end if;
end $$;
revoke all on function public.assert_generated_document_issuer(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.set_generated_document_trash(p_org uuid,p_actor uuid,p_file uuid,p_version uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare removed_at timestamptz;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or p_action is null or p_action not in('trash','restore') then raise exception 'Document actor required' using errcode='42501';end if;
 perform public.assert_document_cleanup_authority(p_org,p_actor,false);
 perform public.assert_generated_document_issuer(p_org,p_file,p_actor);
 if not exists(select 1 from public.generated_grant_pdfs g join public.document_file_versions v on v.id=g.version_id and v.file_id=g.file_id
      where g.org_id=p_org and g.actor_id=p_actor and g.file_id=p_file and g.version_id=p_version and g.published_evidence is not null)
   or exists(select 1 from public.document_file_purges where file_id=p_file) then raise exception 'Document unavailable' using errcode='42501';end if;
 update public.organization_document_files set deleted_at=case when p_action='trash' then coalesce(deleted_at,clock_timestamp()) end
   where org_id=p_org and id=p_file returning deleted_at into removed_at;
 if not found then raise exception 'Document unavailable' using errcode='42501';end if;
 return jsonb_build_object('fileId',p_file,'deletedAt',removed_at);
end $$;
revoke all on function public.set_generated_document_trash(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_generated_document_trash(uuid,uuid,uuid,uuid,text) to service_role;

create function public.list_expired_generated_document_trash(p_org uuid,p_actor uuid) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare expired uuid[]:='{}'; file uuid;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor then
  raise exception 'Document actor required' using errcode='42501';end if;
 perform public.assert_document_cleanup_authority(p_org,p_actor,false);
 for file in select f.id from public.organization_document_files f where f.org_id=p_org and f.deleted_at<clock_timestamp()-interval '30 days'
   and exists(select 1 from public.generated_grant_pdfs g where g.file_id=f.id and g.actor_id=p_actor and g.org_id=p_org and g.source_removed_at is null)
   order by f.deleted_at,f.id loop
   begin
     perform public.assert_generated_document_issuer(p_org,file,p_actor);
     expired:=array_append(expired,file);
     exit when cardinality(expired)=2;
   exception when insufficient_privilege then null;end;
 end loop;
 return expired;
end $$;
revoke all on function public.list_expired_generated_document_trash(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_expired_generated_document_trash(uuid,uuid) to service_role;

-- Retain the full canonical cross-file, retained core history, session and
-- profile reference checks. Only actual owner-derived generated paths qualify.
do $migration$
declare definition text; marker constant text:='or path ~ (''^''||p_org::text||''/library/versions/''';
begin
 definition:=pg_get_functiondef('public.assert_closure_document_paths(uuid,uuid,text[])'::regprocedure);
 if strpos(definition,marker)=0 then raise exception 'Unknown document purge path owner';end if;
 execute replace(definition,marker,'or (public.is_generated_grant_pdf_path(path) and exists(select 1 from public.generated_grant_pdfs g where g.file_id=p_file and g.org_id=p_org and public.generated_document_operation_path(g)=path)) '||marker);
end $migration$;

-- Route the two existing native entry points through one exact frozen path
-- set. The closure route retains all operator, request, time, retry and
-- reference checks, independent of the member and their source access.
do $migration$
declare definition text; marker text; start_pos integer; end_pos integer;
begin
 definition:=pg_get_functiondef('public.freeze_document_file_purge(uuid,uuid,uuid)'::regprocedure);
 execute replace(definition,'FUNCTION public.freeze_document_file_purge(','FUNCTION public.freeze_document_file_purge_before_generated(');
 definition:=pg_get_functiondef('public.reserve_expired_closure_document_purge(uuid,uuid,uuid,integer,uuid)'::regprocedure);
 marker:=' select array_agg(distinct path order by path) into canonical_paths from (';
 start_pos:=strpos(definition,marker);end_pos:=strpos(definition,' ) canonical;');
 if start_pos=0 or end_pos<start_pos then raise exception 'Unknown closure path collector';end if;
 definition:=overlay(definition placing ' canonical_paths:=public.generated_document_purge_paths(p_org_id,p_file_id);'||chr(10)||
   ' if canonical_paths is null then'||chr(10)||substr(definition,start_pos,end_pos+length(' ) canonical;')-start_pos)||chr(10)||' end if;'
   from start_pos for end_pos+length(' ) canonical;')-start_pos);
 execute definition;
end $migration$;
revoke all on function public.freeze_document_file_purge_before_generated(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.freeze_document_file_purge(p_org uuid,p_file uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.document_file_purges; paths text[]; is_closure boolean:=p_actor='00000000-0000-0000-0000-000000000000'::uuid;
begin
 select * into r from public.document_file_purges where org_id=p_org and file_id=p_file for update;
 if found and r.state='complete' and exists(select 1 from unnest(r.paths) path where public.is_generated_grant_pdf_path(path)) then
   if r.actor_id is distinct from p_actor then raise exception 'Document unavailable' using errcode='42501';end if;
   return jsonb_build_object('fileId',p_file,'paths',r.paths,'complete',true);end if;
 paths:=public.generated_document_purge_paths(p_org,p_file);
 if paths is null then return public.freeze_document_file_purge_before_generated(p_org,p_file,p_actor);end if;
 if is_closure then
   if not exists(select 1 from pg_catalog.pg_roles where rolname=session_user and rolsuper)
     or current_setting('role',true) not in('none',session_user)
     or not exists(select 1 from public.organization_closures c where c.org_id=p_org and c.state='closing'
       and public.organization_closure_cleanup_due(c.org_id,c.request_id,c.revision)) then
     raise exception 'Qualified closure operator required' using errcode='42501';end if;
 else
   perform public.assert_generated_document_issuer(p_org,p_file,p_actor);
   if not exists(select 1 from public.organization_document_files where id=p_file and org_id=p_org and deleted_at is not null for update nowait)
     then raise exception 'Move the file to Recently Deleted first' using errcode='PT409';end if;
 end if;
 perform public.assert_closure_document_paths(p_org,p_file,paths);
 if r.file_id is not null then
   if paths is distinct from r.paths or (not is_closure and r.actor_id is distinct from p_actor) then
     raise exception 'Frozen document identity changed' using errcode='42501';end if;
 else
   update public.document_version_operations set state='abandoned' where file_id=p_file and state='staged';
   insert into public.document_file_purges(file_id,org_id,actor_id,paths) values(p_file,p_org,p_actor,paths);
 end if;
 return jsonb_build_object('fileId',p_file,'paths',paths,'complete',false);
end $$;
revoke all on function public.freeze_document_file_purge(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- A completed replay retains only the verified issuer, within the ordinary
-- purge receipt. Another editor cannot discover a private completion by ID.
do $migration$
declare definition text; marker text:='perform public.assert_document_cleanup_authority(p_org,p_actor,p_support);';
begin
 definition:=pg_get_functiondef('public.finish_document_file_purge(uuid,uuid,uuid,boolean)'::regprocedure);
 if strpos(definition,marker)=0 then raise exception 'Unknown document cleanup finisher';end if;
 execute replace(definition,marker,marker||'
  if exists(select 1 from public.document_file_purges r where r.org_id=p_org and r.file_id=p_file and r.actor_id is distinct from p_actor
    and exists(select 1 from unnest(r.paths) path where public.is_generated_grant_pdf_path(path))) then
    raise exception ''Document unavailable'' using errcode=''42501'';end if;');
end $migration$;

-- Physical delete requires the current exact reserved object. Recheck issuer
-- authority or the separate real operator's closure receipt. On finish the
-- canonical owner has already established every frozen byte is gone.
create function public.generated_document_purge_step(p_org uuid,p_file uuid,p_path text,p_finish boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.document_file_purges;
begin
 select * into r from public.document_file_purges where org_id=p_org and file_id=p_file
   and state=case when p_finish then 'finishing' else 'reserved' end for share nowait;
 if not found or (not p_finish and not(p_path=any(r.paths))) then return false;end if;
 if p_finish and public.closure_document_finalization_allowed(p_org,p_file) then return true;end if;
 if not p_finish and public.closure_document_storage_delete_admitted('org-documents',p_path) then return true;end if;
 if auth.role() is distinct from 'service_role' or (p_finish and public.organization_activity_actor_id() is distinct from r.actor_id)
   or not exists(select 1 from public.organization_document_files where id=p_file and org_id=p_org and deleted_at is not null for share nowait) then return false;end if;
 perform public.assert_generated_document_issuer(p_org,p_file,r.actor_id);
 if not p_finish then
    if public.generated_document_purge_paths(p_org,p_file) is distinct from r.paths then return false;end if;
    perform public.assert_closure_document_paths(p_org,p_file,r.paths);
 end if;
 return true;
end $$;
revoke all on function public.generated_document_purge_step(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;

do $migration$
declare definition text; marker text; name text;
begin
 foreach name in array array['check_generated_grant_pdf_object','guard_generated_grant_pdf_head','guard_generated_grant_pdf_version'] loop
   definition:=pg_get_functiondef(('public.'||name||'()')::regprocedure);
   marker:='begin'||chr(10);
   if strpos(definition,marker)=0 then raise exception 'Unknown generated document guard';end if;
   definition:=overlay(definition placing marker||case name
     when 'check_generated_grant_pdf_object' then
      ' if tg_op=''DELETE'' and old.bucket_id=''org-documents'' and public.is_generated_grant_pdf_path(old.name)
          and public.generated_document_purge_step(split_part(old.name,''/'',1)::uuid,split_part(old.name,''/'',4)::uuid,old.name,false) then return old;end if;'
     when 'guard_generated_grant_pdf_head' then
      ' if tg_op=''DELETE'' and public.is_generated_grant_pdf_path(old.storage_path)
          and public.generated_document_purge_step(old.org_id,old.id,null,true) then return old;end if;'
     else ' if tg_op=''DELETE'' and public.is_generated_grant_pdf_path(old.storage_path)
          and public.generated_document_purge_step(old.org_id,old.file_id,null,true) then return old;end if;'
     end||chr(10) from strpos(definition,marker) for length(marker));
   execute definition;
 end loop;
end $migration$;
-- A completed purge retains its path receipt without exposing the old activity
-- row to the generic organization feed. Request retry cannot resurrect the copy.
do $migration$
declare definition text; marker constant text:='if p_actor is null or exists(select 1 from public.generated_grant_pdfs where file_id=p_file)';
begin
 definition:=pg_get_functiondef('public.document_file_disclosure_actor_can(uuid,uuid)'::regprocedure);
 if strpos(definition,marker)=0 then raise exception 'Unknown generated file activity boundary';end if;
 execute replace(definition,marker,marker||' or exists(select 1 from public.document_file_purges r
   where r.file_id=p_file and exists(select 1 from unnest(r.paths) path where public.is_generated_grant_pdf_path(path)))');
end $migration$;
create function public.guard_retired_generated_document_request() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.document_file_purges r where r.org_id=new.org_id and exists(
   select 1 from unnest(r.paths) path where public.is_generated_grant_pdf_path(path)
     and split_part(split_part(path,'/',5),'.',1)=new.request_id::text)) then
    raise exception 'Generated document request was retired' using errcode='40001';end if;
 return new;
end $$;
revoke all on function public.guard_retired_generated_document_request() from public,anon,authenticated,service_role;
create trigger guard_retired_generated_document_request before insert on public.generated_grant_pdfs
 for each row execute function public.guard_retired_generated_document_request();
commit;
