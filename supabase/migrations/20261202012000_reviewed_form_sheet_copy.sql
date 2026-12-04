begin;

-- Only delivery metadata is retained. Native responses remain in the form owner.
create table public.organization_form_sheet_copies (
  operation_id uuid primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  version_id uuid not null references public.organization_form_versions(id) on delete cascade,
  spreadsheet_id text not null,
  connection_id uuid not null,
  connection_hash text not null,
  content_digest text not null,
  row_count integer not null check (row_count between 1 and 10001),
  column_count integer not null check (column_count > 0),
  sheet_id integer not null check(sheet_id > 0),
  state text not null default 'review' check (state in ('review','dispatching','verified')),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  unique(spreadsheet_id,sheet_id)
);
alter table public.organization_form_sheet_copies enable row level security;
revoke all on public.organization_form_sheet_copies from public,anon,authenticated,service_role;

create function public.review_form_sheet_copy(p_actor_id uuid,p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  c public.organization_form_sheet_copies%rowtype;
  op uuid := (p_command->>'operationId')::uuid;
  ver uuid := (p_command->>'versionId')::uuid;
  conn uuid := (p_command->>'connectionId')::uuid;
  action text := p_command->>'action';
  dispatch boolean := false;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null
     or public.organization_activity_actor_id() is distinct from p_actor_id
     or op is null or ver is null or action is null or action not in ('prepare','claim','read','verify') then
    raise exception 'Copy unavailable' using errcode='42501';
  end if;
  -- Reuse the current form-specific response permission and its lock, including during recovery.
  perform public.organization_form_intake(p_actor_id,jsonb_build_object('action','responses','versionId',ver));
  if not exists(select 1 from public.google_drive_connections g where g.id=conn and g.user_id=p_actor_id
    and g.status='connected' and g.connected_at=(p_command->>'connectedAt')::timestamptz for share) then
    raise exception 'Connection unavailable' using errcode='42501';
  end if;
  if action='prepare' then
    if coalesce(p_command->>'spreadsheetId','') !~ '^[A-Za-z0-9_-]{1,200}$' or
       coalesce(p_command->>'identity','') !~ '^[a-f0-9]{64}$' or coalesce(p_command->>'digest','') !~ '^[a-f0-9]{64}$' then
      raise exception 'Invalid copy' using errcode='22023';
    end if;
    insert into public.organization_form_sheet_copies(operation_id,actor_id,version_id,spreadsheet_id,connection_id,
      connection_hash,content_digest,row_count,column_count,sheet_id)
    values(op,p_actor_id,ver,p_command->>'spreadsheetId',conn,p_command->>'identity',p_command->>'digest',
      (p_command->>'rowCount')::integer,(p_command->>'columnCount')::integer,
      1+((('x'||left(replace(op::text,'-',''),8))::bit(32)::bigint)%2147483646)::integer)
    on conflict(operation_id) do nothing;
  end if;
  select * into c from public.organization_form_sheet_copies where operation_id=op for update;
  if not found or c.actor_id<>p_actor_id or c.version_id<>ver or c.connection_id is distinct from conn
    or c.connection_hash is distinct from p_command->>'identity' or c.spreadsheet_id is distinct from p_command->>'spreadsheetId' then
    raise exception 'Copy unavailable' using errcode='42501';
  end if;
  if c.state='review' and action in ('prepare','claim') and c.content_digest is distinct from p_command->>'digest' then
    raise exception 'Reviewed responses changed' using errcode='40001';
  end if;
  if c.state='review' and action='claim' then
    update public.organization_form_sheet_copies set state='dispatching' where operation_id=op returning * into c;
    dispatch:=true;
  elsif action='verify' and c.state='dispatching' then
    update public.organization_form_sheet_copies set state='verified',verified_at=now() where operation_id=op returning * into c;
  end if;
  return jsonb_build_object('operationId',op,'sheetId',c.sheet_id,'rowCount',c.row_count,'columnCount',c.column_count,
    'digest',c.content_digest,'state',c.state,'dispatch',dispatch);
end $$;
revoke all on function public.review_form_sheet_copy(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.review_form_sheet_copy(uuid,jsonb) to service_role;
commit;
