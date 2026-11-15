-- Standalone rich notes only. No graph conversion, page grant, placement or delete.
begin;
create table public.organization_notes (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(user_id),
 body jsonb not null check (jsonb_typeof(body)='object'),
 revision bigint not null default 1 check (revision between 1 and 9007199254740990),
 revision_token text not null check (revision_token ~ '^[a-f0-9]{64}$'),
 created_by uuid not null references public.profiles(id),
 updated_by uuid not null references public.profiles(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(org_id,id)
);
create table public.organization_note_operations (
 org_id uuid not null references public.organizations(user_id),
 operation_id uuid not null, actor_id uuid not null references public.profiles(id),
 note_id uuid not null, operation_hash text not null,
 revision_token text not null, created_at timestamptz not null default clock_timestamp(),
 primary key(org_id,operation_id),
 foreign key(org_id,note_id) references public.organization_notes(org_id,id)
);
alter table public.organization_notes enable row level security;
alter table public.organization_note_operations enable row level security;
-- All clients, including service-role table access, go through the bound writer.
revoke all on public.organization_notes,public.organization_note_operations from public,anon,authenticated,service_role;

create function public.organization_note_source_command(p_actor_id uuid,p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 action text:=p_command->>'action'; org uuid; note uuid; op uuid; cursor_id uuid;
 writing boolean; editable boolean; closing boolean; member_role text; developer boolean;
 command_hash text; input_body jsonb; source jsonb; receipt jsonb; entries jsonb;
 n public.organization_notes%rowtype; prior public.organization_note_operations%rowtype;
 query_text text; last_id uuid; more boolean; keys text[];
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
   or p_actor_id is distinct from public.organization_activity_actor_id() then
   raise exception 'Verified note actor required' using errcode='42501'; end if;
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Fresh note authority required' using errcode='40001'; end if;
 if jsonb_typeof(p_command) is distinct from 'object' or octet_length(p_command::text)>600000
   or action is null or action not in ('create','read','save','list') then
   raise exception 'Invalid note command' using errcode='22023'; end if;
 keys:=case action when 'create' then array['action','organizationId','operationId','body']
   when 'save' then array['action','organizationId','noteId','operationId','expectedRevision','body']
   when 'read' then array['action','organizationId','noteId']
   else array['action','organizationId','after','query'] end;
 if exists(select 1 from jsonb_object_keys(p_command) k where not k=any(keys)) then
   raise exception 'Unexpected note fields' using errcode='22023'; end if;
 org:=(p_command->>'organizationId')::uuid;
 if org is null then raise exception 'Organization required' using errcode='22023'; end if;
 writing:=action in ('create','save');
 -- Follow the existing document authority rows, not a canvas or client role.
 perform 1 from public.organizations where user_id=org for share nowait;
 if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
 perform 1 from public.profiles where id=p_actor_id for share nowait;
 if not found then raise exception 'Actor unavailable' using errcode='42501'; end if;
 select role into member_role from public.organization_memberships where org_id=org and member_id=p_actor_id for share nowait;
 perform 1 from public.platform_staff_members where user_id=p_actor_id for share nowait;
 select exists(select 1 from public.platform_staff_members where user_id=p_actor_id and access_level='developer') into developer;
 if p_actor_id<>org and coalesce(member_role,'') not in ('owner','admin','staff','board','member') and not developer then
   raise exception 'Note access unavailable' using errcode='42501'; end if;
 closing:=public.guard_organization_closure(org,not writing);
 editable:=not closing and (p_actor_id=org or coalesce(member_role,'') in ('admin','staff') or developer);
 if writing and not editable then raise exception 'Note editing unavailable' using errcode='42501'; end if;
 if action='list' then
   cursor_id:=(p_command->>'after')::uuid; query_text:=coalesce(p_command->>'query','');
   if char_length(query_text)>240 or (p_command ? 'after' and cursor_id is null)
     or (p_command ? 'query' and jsonb_typeof(p_command->'query')<>'string') then
     raise exception 'Invalid note directory' using errcode='22023'; end if;
   with selected as (
     select * from public.organization_notes where org_id=org and (cursor_id is null or id>cursor_id)
       and (query_text='' or strpos(lower(body->>'content'),lower(query_text))>0) order by id limit 51
   ), page as (select * from selected order by id limit 50)
   select coalesce(jsonb_agg(jsonb_build_object('organizationId',org,'noteId',id,
     'title',coalesce(nullif(left((regexp_split_to_array(trim(body->>'content'),E'\\n'))[1],240),''),'New note'),
     'summary',left(coalesce((regexp_split_to_array(trim(body->>'content'),E'\\n'))[2],''),500),
     'revision',revision_token,'updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
     'canEdit',editable) order by id),'[]'),
     (select id from page order by id desc limit 1),(select count(*)>50 from selected)
   into entries,last_id,more from page;
   perform public.guard_organization_closure(org,true);
   return jsonb_build_object('notes',entries,'next',case when more then last_id else null end);
 end if;
 if action in ('read','save') then
   note:=(p_command->>'noteId')::uuid;
   if note is null then raise exception 'Note required' using errcode='22023'; end if;
 end if;
 if writing then
   op:=(p_command->>'operationId')::uuid; input_body:=p_command->'body';
   if op is null or jsonb_typeof(input_body) is distinct from 'object'
     or jsonb_typeof(input_body->'content') is distinct from 'string'
     or char_length(input_body->>'content')>20000
     or (input_body ? 'html' and (jsonb_typeof(input_body->'html') is distinct from 'string' or char_length(input_body->>'html')>120000))
     or exists(select 1 from jsonb_object_keys(input_body) k where k not in ('content','html'))
     or (action='save' and coalesce(p_command->>'expectedRevision','') !~ '^[a-f0-9]{64}$') then
     raise exception 'Invalid note content or revision' using errcode='22023'; end if;
   if not pg_try_advisory_xact_lock(hashtextextended(org::text||':note:'||op::text,0)) then
     raise exception 'Note operation underway' using errcode='40001'; end if;
   command_hash:=encode(sha256(convert_to(p_command::text,'UTF8')),'hex');
   select * into prior from public.organization_note_operations where org_id=org and operation_id=op;
   if found then
     if prior.actor_id<>p_actor_id or prior.operation_hash<>command_hash then
       raise exception 'Note operation reused' using errcode='23505'; end if;
     select * into n from public.organization_notes where org_id=org and id=prior.note_id for share nowait;
     if not found or n.revision_token<>prior.revision_token then
       raise exception 'Saved note changed after this operation' using errcode='40001'; end if;
   end if;
 end if;
 if prior.operation_id is null then
   if action='create' then
     note:=gen_random_uuid();
     insert into public.organization_notes(id,org_id,body,revision_token,created_by,updated_by)
     values(note,org,input_body,encode(sha256(convert_to(note::text||':1:'||input_body::text,'UTF8')),'hex'),p_actor_id,p_actor_id)
     returning * into n;
   else
     if action='save' then
       select * into n from public.organization_notes where org_id=org and id=note for update nowait;
     else
       select * into n from public.organization_notes where org_id=org and id=note for share nowait;
     end if;
     if not found then raise exception 'Note unavailable' using errcode='42501'; end if;
     if action='save' then
       if n.revision_token<>p_command->>'expectedRevision' then
         raise exception 'Note changed; reload saved source' using errcode='40001'; end if;
       update public.organization_notes set body=input_body,revision=revision+1,
         revision_token=encode(sha256(convert_to(note::text||':'||(revision+1)::text||':'||input_body::text,'UTF8')),'hex'),
         updated_by=p_actor_id,updated_at=clock_timestamp() where id=note returning * into n;
     end if;
   end if;
 end if;
 perform public.guard_organization_closure(org,not writing);
 source:=jsonb_build_object('organizationId',org,'noteId',n.id,'body',n.body,'revision',n.revision_token,
   'updatedAt',to_char(n.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'canEdit',editable);
 if not writing then return source; end if;
 receipt:=jsonb_build_object('organizationId',org,'noteId',n.id,'operationId',op,'revision',n.revision_token);
 if prior.operation_id is null then
   insert into public.organization_note_operations(org_id,operation_id,actor_id,note_id,operation_hash,revision_token)
   values(org,op,p_actor_id,n.id,command_hash,n.revision_token);
 end if;
 return jsonb_build_object('source',source,'receipt',receipt,'replayed',prior.operation_id is not null);
exception
 when lock_not_available then raise exception 'Note source or authority is changing' using errcode='40001';
 when invalid_text_representation then raise exception 'Invalid note identity' using errcode='22023';
end $$;
revoke all on function public.organization_note_source_command(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.organization_note_source_command(uuid,jsonb) to service_role;
commit;
