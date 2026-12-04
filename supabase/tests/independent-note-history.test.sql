\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'workspace_sharing_fixture_p01_note_sources_20261114'
    or current_setting('coach_house.fixture',true) is distinct from 'p01-note-sources-20261114'
    or inet_server_addr() is not null then raise exception 'Isolated note fixture required'; end if;
end $$;
set local role service_role;
do $$
declare
  actor uuid := public.fixture_note_id(1); member uuid := public.fixture_note_id(5);
  other_org_actor uuid := public.fixture_note_id(7);
  source jsonb; original jsonb; command jsonb; address jsonb; page jsonb; original_read jsonb; n integer;
begin
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',actor)::text,true);
  original := public.organization_note_source_command(actor,jsonb_build_object('action','create','organizationId',actor,
    'operationId',public.fixture_note_id(801),'body',jsonb_build_object('content','First version','html','<p>First version</p>')))->'source';
  address := jsonb_build_object('organizationId',actor,'noteId',original->>'noteId');
  source := original;
  for n in 2..52 loop
    command := address || jsonb_build_object('action','save','expectedRevision',source->>'revision',
      'operationId',public.fixture_note_id(900+n),'body',jsonb_build_object('content','Edit '||n));
    source := public.organization_note_source_command(actor,command)->'source';
  end loop;
  if public.organization_note_source_command(actor,command)->'replayed' <> 'true'::jsonb then raise exception 'Unconfirmed replay'; end if;
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',member)::text,true);
  page := public.read_organization_note_history(member,address || '{"action":"versions"}');
  if jsonb_array_length(page->'versions')<>50 or page#>>'{versions,0,version}'<>'52' or
    page#>>'{versions,49,version}'<>'3' or page->>'next'<>'3' or (page#>'{versions,0}') ? 'body'
    then raise exception 'Invalid version page'; end if;
  page := public.read_organization_note_history(member,address || jsonb_build_object('action','versions','beforeVersion',3));
  if jsonb_array_length(page->'versions')<>2 or page#>>'{versions,1,revision}'<>original->>'revision'
    or page->'next'<>'null'::jsonb then raise exception 'Invalid second page'; end if;
  original_read := public.read_organization_note_history(member,address || jsonb_build_object('action','version','revision',original->>'revision'));
  if original_read->'body'<>original->'body' or original_read->>'noteId'<>original->>'noteId' then raise exception 'Lost original version'; end if;
  if public.read_organization_note_history(member,address || jsonb_build_object('action','version','revision',source->>'revision'))->'body'<>source->'body'
    then raise exception 'Wrong current version'; end if;
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',other_org_actor)::text,true);
  begin
    perform public.read_organization_note_history(other_org_actor,address || jsonb_build_object('action','version','revision',original->>'revision'));
    raise exception 'Foreign historical read succeeded';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.organization_note_versions; raise exception 'Service table read succeeded';
  exception when insufficient_privilege then null; end;
  perform set_config('coach_house.fixture.note_history_address',address::text,true);
  perform set_config('coach_house.fixture.note_history_revision',original->>'revision',true);
end $$;
reset role;
delete from public.organization_memberships where org_id=public.fixture_note_id(1) and member_id=public.fixture_note_id(5);
set local role service_role;
do $$
declare member uuid := public.fixture_note_id(5); address jsonb := current_setting('coach_house.fixture.note_history_address')::jsonb;
begin
  perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',member)::text,true);
  begin perform public.read_organization_note_history(member,address || '{"action":"versions"}');
    raise exception 'Revoked member listed note history'; exception when insufficient_privilege then null; end;
  begin perform public.read_organization_note_history(member,address || jsonb_build_object('action','version','revision',current_setting('coach_house.fixture.note_history_revision')));
    raise exception 'Revoked member read an old body'; exception when insufficient_privilege then null; end;
end $$;
rollback;
