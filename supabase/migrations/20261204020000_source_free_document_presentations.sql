begin;

-- The same private native section owns both generated formats. The allocator and
-- history reader already verify the requested format, revision, issuer and file.
alter table public.generated_grant_pdfs drop constraint generated_grant_pdfs_published_kind_check,
  add constraint generated_grant_pdfs_published_kind_check check (
    published_kind = 'grant_plan' or (published_kind = 'private_editor' and format in ('pdf', 'pptx'))
  );

do $migration$
declare patch record; definition text;
begin
  for patch in select * from (values
    ('public.private_editor_pdf_source(uuid,uuid,text,uuid)',
     $old$draft->>'kind' is distinct from 'document_draft'$old$,
     $new$coalesce(draft->>'kind','') not in ('document_draft','presentation_draft')$new$),
    ('public.manage_generated_grant_file(text,text,uuid,uuid,uuid,uuid,text,text,text,text,text,integer)',
     $old$if p_format='pdf' then saved:=public.private_editor_pdf_source$old$,
     $new$if p_format in ('pdf','pptx') then saved:=public.private_editor_pdf_source$new$),
    ('public.capture_generated_grant_pdf_publication()',
     $old$if g.format='pdf' then
     evidence:=public.private_editor_pdf_source$old$,
     $new$if g.format in ('pdf','pptx') then
     evidence:=public.private_editor_pdf_source$new$),
    ('public.read_issued_generated_document_file(text,text,uuid,uuid,uuid,uuid)',
     $old$when 'private_editor' then p_format is distinct from 'pdf' or$old$,
     $new$when 'private_editor' then p_format not in ('pdf','pptx') or$new$)
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, patch.previous) = 0 then
      raise exception 'Private presentation prerequisite changed: %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end
$migration$;

-- An older database can still advertise PDF versioning during rollout.
create function public.private_editor_presentation_source(p_org uuid,p_actor uuid,p_canvas text,p_run uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select public.private_editor_pdf_source(p_org,p_actor,p_canvas,p_run)
$$;
revoke all on function public.private_editor_presentation_source(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.private_editor_presentation_source(uuid,uuid,text,uuid) to service_role;

commit;
