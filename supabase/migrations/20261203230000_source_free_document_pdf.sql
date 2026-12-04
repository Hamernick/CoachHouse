begin;

-- This version can only originate from a directly authored, source-free first
-- turn. A new format or source kind must qualify its own admission contract.
create function public.private_editor_pdf_source(p_org uuid,p_actor uuid,p_canvas text,p_run uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.workspace_ai_runs; draft jsonb; evidence jsonb; section jsonb; section_id text:='chat-document-'||p_run::text;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor
   or p_actor is null or p_run is null then raise exception 'Document actor required' using errcode='42501'; end if;
 select * into r from public.workspace_ai_runs where id=p_run and org_id=p_org and actor_id=p_actor and status='succeeded'
   and content_retired_at is null and settled_at is not null for share nowait;
 if not found or r.target->>'runtime' is distinct from 'managed_chat' or r.target->>'mode' is distinct from 'new_objective'
   or r.target->>'organizationId' is distinct from p_org::text or r.target->>'canvasId' is distinct from p_canvas
   or r.target#>>'{conversation,id}' is distinct from p_run::text or r.target#>>'{conversation,turn}' is distinct from '1'
   or r.target#>'{conversation,parentId}' is distinct from 'null'::jsonb
   or r.target - array['kind','mode','userId','runtime','canvasId','revision','conversation','organizationId'] <> '{}'::jsonb
   or r.usage#>>'{managed,binding,identity,runId}' is distinct from p_run::text
   or r.usage#>>'{managed,binding,sourceFence}' is distinct from 'plain_text_only'
   or (r.usage#>'{managed,binding}') - array['identity','receipts','rootTurnId','sourceFence'] <> '{}'::jsonb
   or r.prompt is null or btrim(r.prompt) ~ '^[{>]' or exists(select from public.workspace_chat_attachments where conversation_id=p_run and created_at<=r.created_at)
   or exists(select from public.generated_grant_pdfs where org_id=p_org and actor_id=p_actor and run_id=p_run and source_removed_at is not null)
   or exists(select from public.workspace_ai_public_grant_plans where run_id=p_run)
   or exists(select from public.workspace_ai_public_grants_evidence where run_id=p_run)
   or r.proposal::jsonb->>'responseKind' is distinct from 'answer' or r.proposal::jsonb->'sources' is distinct from '[]'::jsonb
   or r.proposal::jsonb#>'{dependencies,records}' is distinct from '[]'::jsonb
   or left(ltrim(r.proposal::jsonb->>'summary'),1) is distinct from '{' then return null; end if;
 begin draft:=(r.proposal::jsonb->>'summary')::jsonb;
 exception when invalid_text_representation then return null;end;
 if jsonb_typeof(draft) is distinct from 'object' or draft->>'kind' is distinct from 'document_draft'
   or draft - array['kind','title','body'] <> '{}'::jsonb or jsonb_typeof(draft->'title') is distinct from 'string'
   or jsonb_typeof(draft->'body') is distinct from 'string' or length(btrim(draft->>'title')) not between 1 and 100
   or length(btrim(draft->>'body')) not between 1 and 1200 then return null;end if;
 if public.manage_workspace_research_conversation(p_org,p_actor,p_canvas,p_run,'read')->'deleted' is distinct from 'false'::jsonb
   or public.core_document_folder_actor_can(p_org,section_id,p_actor,'view') is distinct from true then return null;end if;
 select s into section from public.organizations o cross join lateral jsonb_array_elements(o.profile#>'{roadmap,sections}') s
   where o.user_id=p_org and s->>'id'=section_id and s->'isPublic'='false'::jsonb and s->>'lastUpdated' is not null
   and s->>'driveSource' is null and coalesce(s->>'documentSource','editor')='editor' for share of o nowait;
 if section is null or public.private_storage_app_reads_enabled(p_org::text||'/library/') is distinct from true
   or not exists(select from public.organization_private_storage_cutovers where org_id=p_org for share nowait)
   or not exists(select from storage.buckets where id='org-documents' and public=false for share nowait) then return null;end if;
 evidence:=jsonb_build_object('sourceKind','private_editor','orgId',p_org,'actorId',p_actor,'runId',p_run,'canvasId',p_canvas,
   'sectionId',section_id,'draftSha256',encode(sha256(convert_to(r.proposal::jsonb->>'summary','UTF8')),'hex'));
 return jsonb_build_object('state','saved','updatedAt',section->>'lastUpdated','sectionId',section_id,'evidence',evidence,
   'digest',encode(sha256(convert_to(evidence::text,'UTF8')),'hex'),
   'canEdit',public.core_document_folder_actor_can(p_org,section_id,p_actor,'edit') is true);
end $$;
revoke all on function public.private_editor_pdf_source(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.private_editor_pdf_source(uuid,uuid,text,uuid) to service_role;

alter table public.generated_grant_pdfs drop constraint generated_grant_pdfs_published_kind_check,
 add constraint generated_grant_pdfs_published_kind_check check(published_kind='grant_plan' or (published_kind='private_editor' and format='pdf'));

-- Extend only the source clauses in the existing allocator, quota and commit
-- transaction. The exact markers stop the migration on predecessor drift.
do $migration$
declare signature regprocedure; definition text; old_source text; new_source text;
begin
 signature:='public.manage_generated_grant_file(text,text,uuid,uuid,uuid,uuid,text,text,text,text,text,integer)'::regprocedure;
 definition:=pg_get_functiondef(signature);
 old_source:=$s$saved:=public.manage_saved_public_grant_document('read',p_run,p_org,p_actor,p_canvas,p_source_digest);$s$;
 new_source:=$s$if p_format='pdf' then saved:=public.private_editor_pdf_source(p_org,p_actor,p_canvas,p_run);end if;
    if saved is null then
      saved:=public.manage_saved_public_grant_document('read',p_run,p_org,p_actor,p_canvas,p_source_digest);
    elsif p_action in ('reserve','commit') and saved->'canEdit' is distinct from 'true'::jsonb then
      raise exception 'Document editing unavailable' using errcode='42501';
    elsif saved->>'digest' is distinct from p_source_digest then
      raise exception 'Generated source changed' using errcode='40001';
    end if;$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document source prerequisite changed';end if;
 definition:=replace(definition,old_source,new_source);
 old_source:=$s$if not exists(select 1 from public.workspace_ai_runs r where r.id=p_run and r.org_id=p_org and r.actor_id=p_actor$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document writer prerequisite changed';end if;
 definition:=replace(definition,old_source,replace(old_source,'if not exists','if not (saved ? ''evidence'') and not exists'));
 old_source:=$s$'sourceKind','grant_plan'$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document provenance prerequisite changed';end if;
 definition:=replace(definition,old_source,$s$'sourceKind',case when saved ? 'evidence' then 'private_editor' else 'grant_plan' end$s$);
 old_source:=$s$'state',op.state,'fileId',g.file_id$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document receipt prerequisite changed';end if;
 definition:=replace(definition,old_source,$s$'state',op.state,'sourceKind',case when saved ? 'evidence' then 'private_editor' else 'grant_plan' end,'fileId',g.file_id$s$);
 execute definition;

 signature:='public.capture_generated_grant_pdf_publication()'::regprocedure;
 definition:=pg_get_functiondef(signature);
 old_source:=$s$select e.receipt->'evidence' into evidence$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document publication prerequisite changed';end if;
 new_source:=$s$if g.format='pdf' then
     evidence:=public.private_editor_pdf_source(g.org_id,g.actor_id,g.canvas_id,g.run_id)->'evidence';
     if evidence is not null then
       if encode(sha256(convert_to(evidence::text,'UTF8')),'hex') is distinct from g.source_digest
         or not exists(select 1 from public.document_file_versions where id=g.version_id and file_id=g.file_id
           and content_hash=g.sha256 and storage_path=path and request_context->>'sourceKind'='private_editor') then
         raise exception 'Private editor source unavailable' using errcode='42501';end if;
       update public.generated_grant_pdfs set published_evidence=evidence,published_kind='private_editor' where request_id=g.request_id;
       return new;
     end if;
   end if;
   $s$||old_source;
 execute replace(definition,old_source,new_source);

 -- Keep existing grant-only readers (including both funding application APIs)
 -- restricted. Both kinds share the same independent version, folder, issuer,
 -- current private section, origin, cleanup and Storage metadata checks.
 signature:='public.read_saved_generated_grant_file(text,uuid,uuid,uuid,uuid)'::regprocedure;
 definition:=pg_get_functiondef(signature);
 old_source:=$s$g.published_kind is distinct from 'grant_plan' or g.published_evidence->>'provider' is distinct from 'grants_gov'$s$;
 if strpos(definition,old_source)=0 then raise exception 'Private document reader prerequisite changed';end if;
 definition:=replace(definition,'public.read_saved_generated_grant_file(', 'public.read_issued_generated_document_file(p_source_kind text, ');
 new_source:=$s$g.published_kind is distinct from p_source_kind or (case p_source_kind
   when 'grant_plan' then g.published_evidence->>'provider' is distinct from 'grants_gov'
   when 'private_editor' then p_format is distinct from 'pdf' or g.published_evidence->>'sourceKind' is distinct from 'private_editor'
     or g.published_evidence->>'actorId' is distinct from p_actor::text or g.published_evidence->>'orgId' is distinct from p_org::text
     or g.published_evidence->>'runId' is distinct from g.run_id::text
     or g.published_evidence->>'sectionId' is distinct from ('chat-document-'||g.run_id::text)
   else true end)$s$;
 execute replace(definition,old_source,new_source);
 signature:='public.list_saved_generated_grant_files(text,uuid,uuid,text,bigint,integer)'::regprocedure;
 definition:=pg_get_functiondef(signature);
 if strpos(definition,'public.read_saved_generated_grant_file(')=0 then raise exception 'Private document history prerequisite changed';end if;
 execute replace(replace(definition,'public.list_saved_generated_grant_files(','public.list_saved_private_editor_files('),
   'public.read_saved_generated_grant_file(','public.read_saved_private_editor_file(');
end $migration$;
revoke all on function public.read_issued_generated_document_file(text,text,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
create or replace function public.read_saved_generated_grant_file(p_format text,p_org uuid,p_actor uuid,p_file uuid,p_version uuid)
returns jsonb language sql security definer set search_path='' as $$
 select public.read_issued_generated_document_file('grant_plan',p_format,p_org,p_actor,p_file,p_version)
$$;
create function public.read_saved_private_editor_file(p_format text,p_org uuid,p_actor uuid,p_file uuid,p_version uuid)
returns jsonb language sql security definer set search_path='' as $$
 select public.read_issued_generated_document_file('private_editor',p_format,p_org,p_actor,p_file,p_version) || jsonb_build_object('sourceKind','private_editor')
$$;
revoke all on function public.read_saved_private_editor_file(text,uuid,uuid,uuid,uuid),
 public.list_saved_private_editor_files(text,uuid,uuid,text,bigint,integer) from public,anon,authenticated;
grant execute on function public.read_saved_private_editor_file(text,uuid,uuid,uuid,uuid),
 public.list_saved_private_editor_files(text,uuid,uuid,text,bigint,integer) to service_role;

commit;
