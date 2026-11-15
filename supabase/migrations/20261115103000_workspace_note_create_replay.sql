-- A lost create reply may be reconciled after later edits. Return only its
-- original identity in typed conflict details; a separate authorized read owns
-- the current body. Existing successful source/receipt revisions remain equal.
begin;
do $$
declare definition text;
 old_guard text := $guard$if not found or n.revision_token<>prior.revision_token then
       raise exception 'Saved note changed after this operation' using errcode='40001'; end if;$guard$;
 new_guard text := $guard$if not found or n.revision_token<>prior.revision_token then
       if n.id is not null and action='create' then
         raise exception 'Created note changed after this operation' using errcode='40001',
           detail=jsonb_build_object('kind','created_note','organizationId',org,'noteId',n.id,
             'operationId',op,'originalRevision',prior.revision_token)::text;
       end if;
       raise exception 'Saved note changed after this operation' using errcode='40001'; end if;$guard$;
begin
 if (select md5(prosrc) from pg_proc where oid='public.organization_note_source_command(uuid,jsonb)'::regprocedure)
   is distinct from '6890d6ca8296067034a4c8ee330d32ce' then
   raise exception 'Unexpected standalone-note replay; review forward migration'; end if;
 definition:=pg_get_functiondef('public.organization_note_source_command(uuid,jsonb)'::regprocedure);
 if strpos(definition,old_guard)=0 then raise exception 'Expected note replay guard missing'; end if;
 execute replace(definition,old_guard,new_guard);
end $$;
commit;
