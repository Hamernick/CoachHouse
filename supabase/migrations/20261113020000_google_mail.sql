-- Gmail-owned, actor-private drafts and irreversible dispatch admission.
-- No provider operation is performed by this migration. Keep feature disabled
-- until target-specific schema, OAuth and provider acceptance is authorized.
begin;
create table public.google_mail_connections (
 actor_id uuid primary key references public.profiles(id) on delete cascade,
 connection jsonb not null check(jsonb_typeof(connection)='object'),
 oauth_generation uuid not null default gen_random_uuid(),
 completion_ready boolean not null default false,
 updated_at timestamptz not null default now()
);
create table public.google_mail_oauth_intents (
 actor_id uuid primary key references public.profiles(id) on delete cascade,
 org_id uuid not null references public.organizations(user_id) on delete cascade,
 state_hash text not null check(state_hash ~ '^[0-9a-f]{64}$'),
 encrypted_verifier jsonb not null,
 expected_revision text not null,
 completion_token uuid not null,
 expires_at timestamptz not null
);
create table public.google_mail_drafts (
 id uuid primary key,
 actor_id uuid not null references public.profiles(id) on delete cascade,
 org_id uuid not null references public.organizations(user_id) on delete cascade,
 identity jsonb not null,
 draft jsonb not null check(jsonb_typeof(draft)='object' and octet_length(draft::text)<=8388608),
 revision integer not null default 1 check(revision>0),
 state text not null default 'draft' check(state in ('draft','approved','dispatching','unknown','accepted','sent')),
 digest text check(digest is null or digest ~ '^[0-9a-f]{64}$'),
 raw text check(raw is null or (length(raw)<=12582912 and raw ~ '^[A-Za-z0-9_-]+$')),
 message_id text not null,
 provider_message_id text,
 provider_thread_id text,
 updated_at timestamptz not null default now(),
 check(state='draft' or (digest is not null and raw is not null))
);
create index google_mail_drafts_actor_org on public.google_mail_drafts(actor_id,org_id,updated_at desc);
alter table public.google_mail_connections enable row level security;
alter table public.google_mail_connections force row level security;
alter table public.google_mail_oauth_intents enable row level security;
alter table public.google_mail_oauth_intents force row level security;
alter table public.google_mail_drafts enable row level security;
alter table public.google_mail_drafts force row level security;
revoke all on public.google_mail_connections,public.google_mail_oauth_intents,public.google_mail_drafts from public,anon,authenticated,service_role;

create function public.google_mail_record(p_row public.google_mail_drafts)
 returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',p_row.id,'revision',p_row.revision,'identity',p_row.identity,
  'draft',p_row.draft,'state',p_row.state,'digest',p_row.digest,'raw',p_row.raw,
  'messageId',p_row.message_id,'providerMessageId',p_row.provider_message_id,
  'providerThreadId',p_row.provider_thread_id,'updatedAt',p_row.updated_at);
$$;
revoke all on function public.google_mail_record(public.google_mail_drafts) from public,anon,authenticated,service_role;

create function public.google_mail_command(p_actor_id uuid,p_org_id uuid,p_command jsonb)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare
 op text:=p_command->>'op'; conn jsonb; ident jsonb; row public.google_mail_drafts%rowtype;
 intent public.google_mail_oauth_intents%rowtype; member_role text; next_conn jsonb;
 record_id uuid; expected_revision integer; actual_revision text; next_state text;
 oauth_generation uuid; completion_ready boolean; completion_token uuid;
begin
 if p_actor_id is null or p_org_id is null or jsonb_typeof(p_command) is distinct from 'object'
  or op is null then raise exception 'invalid' using errcode='22023'; end if;
 -- Admission locks use the existing organization -> membership order. Holding
 -- the actor lock afterward serializes reconnect/disconnect and draft claims.
 -- Disconnect is exact own-account cleanup and survives organization closure.
 if op<>'disconnect' then
  perform public.guard_uploaded_document_organization(p_org_id);
  if p_actor_id<>p_org_id then
   select role::text into member_role from public.organization_memberships
    where org_id=p_org_id and member_id=p_actor_id for share nowait;
   if coalesce(member_role not in ('admin','staff','board'),true) then
    raise exception 'forbidden' using errcode='42501'; end if;
  end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('google-mail:'||p_actor_id::text,0));
 select c.connection,c.oauth_generation,c.completion_ready into conn,oauth_generation,completion_ready
  from public.google_mail_connections c where actor_id=p_actor_id for update;
 actual_revision:=conn->>'revision';
 if op='connection' then return case when conn->>'status'='disconnected' then null else conn end; end if;
 if op='disconnect' then
  delete from public.google_mail_oauth_intents where actor_id=p_actor_id;
  -- A durable tombstone also fences a consumed FIRST connection callback.
  -- Deleting an absent row would leave expectedRevision=NULL valid forever.
  insert into public.google_mail_connections(actor_id,connection)
   values(p_actor_id,jsonb_build_object('actorId',p_actor_id,'revision',gen_random_uuid(),'status','disconnected'))
   on conflict(actor_id) do update set connection=excluded.connection,oauth_generation=gen_random_uuid(),
    completion_ready=false,updated_at=clock_timestamp();
  -- Receipts and unknown dispatches remain intact; reconnect cannot resend them.
  return jsonb_build_object('disconnected',true);
 end if;
 if op='intent' then
  if (p_command->>'stateHash') !~ '^[0-9a-f]{64}$'
   or jsonb_typeof(p_command->'encryptedVerifier') is distinct from 'object'
   or (p_command->>'expiresAt')::timestamptz<=clock_timestamp()
   or (p_command->>'expiresAt')::timestamptz>clock_timestamp()+interval '11 minutes' then
   raise exception 'invalid' using errcode='22023'; end if;
  if conn is null then
   conn:=jsonb_build_object('actorId',p_actor_id,'revision',gen_random_uuid(),'status','disconnected');
   insert into public.google_mail_connections(actor_id,connection) values(p_actor_id,conn);
   actual_revision:=conn->>'revision';
  end if;
  -- Starting a newer OAuth flow invalidates even an already-consumed callback,
  -- without changing the still-active account revision or its existing drafts.
  completion_token:=gen_random_uuid();
  update public.google_mail_connections c set oauth_generation=completion_token,completion_ready=false
   where c.actor_id=p_actor_id;
  insert into public.google_mail_oauth_intents(actor_id,org_id,state_hash,encrypted_verifier,expected_revision,completion_token,expires_at)
   values(p_actor_id,p_org_id,p_command->>'stateHash',p_command->'encryptedVerifier',actual_revision,completion_token,(p_command->>'expiresAt')::timestamptz)
   on conflict(actor_id) do update set org_id=excluded.org_id,state_hash=excluded.state_hash,
    encrypted_verifier=excluded.encrypted_verifier,expected_revision=excluded.expected_revision,
    completion_token=excluded.completion_token,expires_at=excluded.expires_at;
  return jsonb_build_object('created',true);
 end if;
 if op='consumeIntent' then
  delete from public.google_mail_oauth_intents where actor_id=p_actor_id and org_id=p_org_id
   and state_hash=p_command->>'stateHash' and expires_at>clock_timestamp() returning * into intent;
  if not found or intent.completion_token is distinct from oauth_generation or completion_ready then
   raise exception 'invalid_state' using errcode='22023'; end if;
  update public.google_mail_connections c set completion_ready=true where c.actor_id=p_actor_id;
  return jsonb_build_object('encryptedVerifier',intent.encrypted_verifier,'expiresAt',intent.expires_at,
   'expectedRevision',intent.expected_revision,'completionToken',intent.completion_token);
 end if;
 if op='connect' then
  if actual_revision is distinct from p_command->>'expectedRevision' or completion_ready is distinct from true
   or oauth_generation::text is distinct from p_command->>'completionToken' then
   raise exception 'connection_changed' using errcode='40001'; end if;
  next_conn:=p_command->'connection';
  if jsonb_typeof(next_conn) is distinct from 'object' or next_conn->>'actorId' is distinct from p_actor_id::text
   or coalesce(length(next_conn->>'subject'),0) not between 1 and 255
   or coalesce(length(next_conn->>'email'),0) not between 3 and 320
   or coalesce(length(next_conn->>'revision'),0) not between 16 and 128
   or next_conn->>'revision' is not distinct from actual_revision
   or next_conn->>'status' is distinct from 'connected'
   or jsonb_typeof(next_conn->'refreshSecret') is distinct from 'object'
   or not coalesce(next_conn->'scopes' @> '["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send"]'::jsonb,false) then
   raise exception 'invalid_connection' using errcode='22023'; end if;
  update public.google_mail_connections c set connection=next_conn,completion_ready=false,
   oauth_generation=gen_random_uuid(),updated_at=clock_timestamp() where c.actor_id=p_actor_id;
  return next_conn;
 end if;
 if conn is null or conn->>'status'<>'connected' then raise exception 'reconnect_required' using errcode='42501'; end if;
 ident:=jsonb_build_object('actorId',p_actor_id,'orgId',p_org_id,'subject',conn->>'subject','email',conn->>'email','connectionRevision',actual_revision);
 if p_command->'identity' is distinct from ident then raise exception 'connection_changed' using errcode='40001'; end if;
 if op='list' then
  return (select jsonb_build_object('records',coalesce(jsonb_agg(jsonb_build_object(
   'id',d.id,'revision',d.revision,'state',d.state,'subject',d.draft->>'subject','updatedAt',d.updated_at)
   order by d.id) filter(where d.n<=25),'[]'::jsonb),
   'nextCursor',case when count(*)>25 then max(d.id::text) filter(where d.n=25) else null end)
   from (select *,row_number() over(order by id) n from public.google_mail_drafts
    where actor_id=p_actor_id and org_id=p_org_id and (identity-'connectionRevision')=(ident-'connectionRevision')
     and (p_command->>'cursor' is null or id>(p_command->>'cursor')::uuid)
    order by id limit 26) d);
 end if;
 record_id:=(p_command->>'id')::uuid;
 if record_id is null then raise exception 'invalid' using errcode='22023'; end if;
 select * into row from public.google_mail_drafts where id=record_id and actor_id=p_actor_id and org_id=p_org_id for update;
 if op='create' then
  if found then
   if row.identity is distinct from ident or row.draft is distinct from p_command->'draft' then
    raise exception 'draft_conflict' using errcode='40001'; end if;
   return public.google_mail_record(row);
  end if;
  if jsonb_typeof(p_command->'draft') is distinct from 'object' then raise exception 'invalid' using errcode='22023'; end if;
  insert into public.google_mail_drafts(id,actor_id,org_id,identity,draft,message_id)
   values(record_id,p_actor_id,p_org_id,ident,p_command->'draft','<'||record_id::text||'@coachhouse.invalid>') returning * into row;
  return public.google_mail_record(row);
 end if;
 if not found or (row.identity-'connectionRevision') is distinct from (ident-'connectionRevision') then raise exception 'draft_unavailable' using errcode='42501'; end if;
 if op='get' then return public.google_mail_record(row); end if;
 if op='edit' then
  if row.state not in ('draft','approved') then raise exception 'dispatch_locked' using errcode='55000'; end if;
  expected_revision:=(p_command->>'revision')::integer;
  if expected_revision is null or row.revision<>expected_revision then raise exception 'draft_conflict' using errcode='40001'; end if;
  if jsonb_typeof(p_command->'draft') is distinct from 'object' then raise exception 'invalid' using errcode='22023'; end if;
  if row.state='draft' and row.draft=p_command->'draft' and row.identity=ident then return public.google_mail_record(row); end if;
  update public.google_mail_drafts set draft=p_command->'draft',identity=ident,revision=revision+1,state='draft',digest=null,raw=null,updated_at=clock_timestamp()
   where id=record_id returning * into row;
 elsif op='approve' then
  if row.identity is distinct from ident then raise exception 'connection_changed' using errcode='40001'; end if;
  expected_revision:=(p_command->>'revision')::integer;
  if expected_revision is null or row.revision<>expected_revision then raise exception 'draft_conflict' using errcode='40001'; end if;
  if row.state not in ('draft','approved') then raise exception 'dispatch_locked' using errcode='55000'; end if;
  if p_command->>'messageId' is distinct from row.message_id
   or coalesce(p_command->>'raw','') !~ '^[A-Za-z0-9_-]+$'
   or length(p_command->>'raw')>12582912
   or p_command->>'digest' is distinct from encode(extensions.digest(convert_to(p_command->>'raw','UTF8'),'sha256'),'hex') then
   raise exception 'invalid_approval' using errcode='22023'; end if;
  if row.state='approved' then
   if row.raw is distinct from p_command->>'raw' or row.digest is distinct from p_command->>'digest' then
    raise exception 'draft_conflict' using errcode='40001'; end if;
   return public.google_mail_record(row);
  end if;
  update public.google_mail_drafts set state='approved',raw=p_command->>'raw',digest=p_command->>'digest',updated_at=clock_timestamp()
   where id=record_id returning * into row;
 elsif op='claim' then
  if row.identity is distinct from ident then raise exception 'connection_changed' using errcode='40001'; end if;
  expected_revision:=(p_command->>'revision')::integer;
  if expected_revision is null or row.revision<>expected_revision or row.digest is null or row.digest is distinct from p_command->>'digest' then
   raise exception 'draft_conflict' using errcode='40001'; end if;
  if row.state in ('dispatching','unknown','accepted','sent') then
   return jsonb_build_object('record',public.google_mail_record(row),'claimed',false); end if;
  if row.state<>'approved' then raise exception 'approval_required' using errcode='55000'; end if;
  update public.google_mail_drafts set state='dispatching',updated_at=clock_timestamp() where id=record_id returning * into row;
  return jsonb_build_object('record',public.google_mail_record(row),'claimed',true);
 elsif op='settle' then
  if row.digest is null or row.digest is distinct from p_command->>'digest' then raise exception 'draft_conflict' using errcode='40001'; end if;
  next_state:=p_command->>'state';
  if next_state is null or next_state not in ('unknown','accepted','sent') or row.state not in ('dispatching','unknown','accepted','sent') then
   raise exception 'invalid_transition' using errcode='55000'; end if;
  if next_state in ('accepted','sent') and
   (coalesce(p_command->>'providerMessageId','') !~ '^[A-Za-z0-9_-]{1,255}$' or coalesce(p_command->>'providerThreadId','') !~ '^[A-Za-z0-9_-]{1,255}$') then
   raise exception 'invalid_receipt' using errcode='22023'; end if;
  if row.provider_message_id is not null and next_state<>'unknown' and
   (row.provider_message_id is distinct from p_command->>'providerMessageId' or row.provider_thread_id is distinct from p_command->>'providerThreadId') then
   raise exception 'receipt_conflict' using errcode='40001'; end if;
  -- Late failures cannot regress positive evidence. Never reopen dispatch.
  if row.state='sent' or (row.state='accepted' and next_state='unknown') then return public.google_mail_record(row); end if;
  update public.google_mail_drafts set state=next_state,
   provider_message_id=coalesce(p_command->>'providerMessageId',provider_message_id),
   provider_thread_id=coalesce(p_command->>'providerThreadId',provider_thread_id),updated_at=clock_timestamp()
   where id=record_id returning * into row;
 else raise exception 'invalid' using errcode='22023';
 end if;
 return public.google_mail_record(row);
end;
$$;
revoke all on function public.google_mail_command(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.google_mail_command(uuid,uuid,jsonb) to service_role;
commit;
