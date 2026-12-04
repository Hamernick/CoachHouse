begin;

-- Current bodies stay in organization_notes. Only superseded versions need a copy.
create table public.organization_note_versions (
  org_id uuid not null,
  note_id uuid not null,
  version bigint not null check (version between 1 and 9007199254740990),
  revision_token text not null,
  body jsonb not null,
  updated_at timestamptz not null,
  primary key (org_id, note_id, version),
  unique (org_id, note_id, revision_token),
  foreign key (org_id, note_id) references public.organization_notes(org_id,id) on delete cascade
);
alter table public.organization_note_versions enable row level security;
revoke all on public.organization_note_versions from public, anon, authenticated, service_role;

create function public.capture_previous_organization_note_version()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.organization_note_versions(org_id,note_id,version,revision_token,body,updated_at)
  values(old.org_id,old.id,old.revision,old.revision_token,old.body,old.updated_at);
  return new;
end $$;
revoke all on function public.capture_previous_organization_note_version() from public, anon, authenticated, service_role;
create trigger capture_previous_note_version after update of revision_token on public.organization_notes
for each row when (old.revision_token is distinct from new.revision_token)
execute function public.capture_previous_organization_note_version();

create function public.read_organization_note_history(p_actor_id uuid,p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid := (p_command->>'organizationId')::uuid;
  note uuid := (p_command->>'noteId')::uuid;
  action text := p_command->>'action';
  token text := p_command->>'revision';
  before_version bigint := (p_command->>'beforeVersion')::bigint;
  current_note public.organization_notes%rowtype;
  result jsonb;
begin
  -- Includes actor binding, current membership, closure guard and a note row
  -- lock covering both the history list and exact-version read.
  perform public.organization_note_source_command(p_actor_id,jsonb_build_object(
    'action','read','organizationId',org,'noteId',note));
  select * into strict current_note from public.organization_notes where org_id=org and id=note;
  if action='version' then
    if token is null or token !~ '^[a-f0-9]{64}$' then
      raise exception 'Invalid note revision' using errcode='22023';
    end if;
    if token=current_note.revision_token then
      result := current_note.body;
    else
      select body into result from public.organization_note_versions
      where org_id=org and note_id=note and revision_token=token;
    end if;
    if result is null then raise exception 'Note revision unavailable' using errcode='42501'; end if;
    return jsonb_build_object('organizationId',org,'noteId',note,'revision',token,'body',result);
  end if;
  if action is distinct from 'versions' or (before_version is not null and before_version < 1) then
    raise exception 'Invalid note history request' using errcode='22023';
  end if;
  with versions as (
    select current_note.revision as version, current_note.revision_token as revision_token, current_note.updated_at as updated_at
    union all
    select v.version,v.revision_token,v.updated_at from public.organization_note_versions v
    where v.org_id=org and v.note_id=note
  ), windowed as (
    select * from versions where before_version is null or version<before_version order by version desc limit 51
  ), page as (
    select * from windowed order by version desc limit 50
  )
  select jsonb_build_object('organizationId',org,'noteId',note,'versions',coalesce(jsonb_agg(
    jsonb_build_object('version',version,'revision',revision_token,
      'updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by version desc),'[]'),
    'next',case when (select count(*) from windowed)>50 then min(version) end) into result from page;
  return result;
end $$;
revoke all on function public.read_organization_note_history(uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.read_organization_note_history(uuid,jsonb) to service_role;

commit;
