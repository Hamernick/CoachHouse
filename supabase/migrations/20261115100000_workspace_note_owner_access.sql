-- Match existing canEditOrganization membership-owner authority. Preserve the
-- applied source migration and every actor, closure, revision and replay guard.
begin;
do $$
declare definition text;
 needle text := $predicate$coalesce(member_role,'') in ('admin','staff')$predicate$;
 replacement text := $predicate$coalesce(member_role,'') in ('owner','admin','staff')$predicate$;
begin
 -- Exact source fence prevents replacing a different authority implementation.
 if (select md5(prosrc) from pg_proc where oid='public.organization_note_source_command(uuid,jsonb)'::regprocedure)
   is distinct from '95051f5ed78e822ca98e322c611306a9' then
   raise exception 'Unexpected standalone-note authority; review forward migration'; end if;
 definition:=pg_get_functiondef('public.organization_note_source_command(uuid,jsonb)'::regprocedure);
 if strpos(definition,needle)=0 then raise exception 'Expected note edit role predicate missing'; end if;
 execute replace(definition,needle,replacement);
end $$;
commit;
