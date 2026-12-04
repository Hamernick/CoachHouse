begin;

-- Pending operations hold only a scoped fingerprint. A process crash never
-- reserves provider capacity, locks a chat turn, or retains the member's text.
create table public.workspace_memory_chat_receipts (
  id uuid primary key, org_id uuid not null references public.organizations(user_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade, canvas_id uuid, root_id uuid not null,
  parent_id uuid, audience text not null check(audience in ('organization','personal')),
  request_hash text not null, context_hash text not null, memory_revision integer not null,
  state text not null check(state in ('reserved','canceled','succeeded')), created_at timestamptz not null default now()
);
alter table public.workspace_memory_chat_receipts enable row level security;
revoke all on public.workspace_memory_chat_receipts from public,anon,authenticated,service_role;

-- Only an authenticated settings writer's terminal receipt qualifies. Provider
-- admission still applies to every pending or dispatchable workspace_ai_run.
create function public.is_settled_workspace_memory_turn(r public.workspace_ai_runs)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(r.task='plan' and r.status='succeeded' and r.settled_at is not null
    and r.tariff='{"version":"local_memory_v1"}'::jsonb and r.max_credits=0 and r.max_provider_microdollars=0
    and r.charged_credits=0 and r.provider_microdollars=0 and r.provider_response_id is null and r.usage is null
    and auth.role()='authenticated' and auth.uid()=r.actor_id and exists (
      select 1 from public.workspace_memory_chat_receipts m where m.id=r.id and m.org_id=r.org_id and m.actor_id=r.actor_id
        and m.request_hash=r.request_hash and m.state='succeeded' and m.root_id::text=r.target->'conversation'->>'id'
    ),false)
$$;
revoke all on function public.is_settled_workspace_memory_turn(public.workspace_ai_runs) from public,anon,authenticated,service_role;

do $$
begin
  if exists(select 1 from pg_trigger where tgrelid='public.workspace_ai_runs'::regclass and tgname='staging_ai_qualification_budget') then
    if not exists(select 1 from pg_trigger where tgrelid='public.workspace_ai_runs'::regclass
      and tgname='staging_ai_qualification_budget' and tgfoid=to_regprocedure('staging_ai_qualification.admit()') and tgtype=7 and tgqual is null) then
      raise exception 'Unexpected staging qualification trigger'; end if;
    drop trigger staging_ai_qualification_budget on public.workspace_ai_runs;
    create trigger staging_ai_qualification_budget before insert on public.workspace_ai_runs for each row
      when (not public.is_settled_workspace_memory_turn(new)) execute function staging_ai_qualification.admit();
  end if;
end $$;

-- A local settings operation can use private conversation history with an exact
-- zero budget. All established provider/accounting constraints stay in force.
do $$
declare constraint_name text; original text;
begin
  foreach constraint_name in array array['workspace_ai_runs_max_credits_check','workspace_ai_runs_max_provider_microdollars_check'] loop
    select pg_get_expr(conbin,conrelid) into strict original from pg_constraint
      where conrelid='public.workspace_ai_runs'::regclass and conname=constraint_name;
    execute format('alter table public.workspace_ai_runs drop constraint %I',constraint_name);
    execute format('alter table public.workspace_ai_runs add constraint %I check ((%s) or
      (task=''plan'' and tariff->>''version''=''local_memory_v1'' and max_credits=0 and max_provider_microdollars=0
       and status=''succeeded'' and settled_at is not null and provider_response_id is null and charged_credits=0 and provider_microdollars=0) is true)',constraint_name,original);
  end loop;
end $$;

create function public.conversational_memory_turn(p_phase text,p_id uuid,p_org uuid,p_canvas uuid,
  p_revision integer,p_root uuid,p_audience text,p_value text,p_context_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); root_id uuid:=coalesce(p_root,p_id); op public.workspace_memory_chat_receipts;
  parent public.workspace_ai_runs; settings jsonb; target jsonb; link jsonb; answer jsonb; board jsonb;
  marker text; receipt text; payload_hash text; draft_revision integer:=0;
begin
  if actor is null or auth.role() is distinct from 'authenticated' or p_id is null or p_org is null
    or not public.can_read_workspace_ai(p_org,actor)
    or not public.workspace_canvas_actor_can(p_org,coalesce(p_canvas::text,'default'),actor,'view') then
    raise exception 'Memory unavailable.' using errcode='42501';
  end if;
  if p_phase is null or p_phase not in ('prepare','save','cancel') or p_revision is null or p_revision<0 then
    raise exception 'Invalid memory command.' using errcode='22023';
  end if;
  select state into board from public.organization_workspace_boards where org_id=p_org for share;
  if (p_canvas is null and coalesce(board->'workspaceCatalog'->>'defaultDeleted','false')='true') or
    (p_canvas is not null and not exists (select 1 from jsonb_array_elements(coalesce(board->'workspaceCatalog'->'entries','[]')) e where e->>'id'=p_canvas::text)) then
    raise exception 'Workspace unavailable.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('memory-turn:'||p_id::text,0));
  select * into op from public.workspace_memory_chat_receipts where id=p_id for update;
  if p_phase='cancel' then
    if op.id is null or op.actor_id<>actor or op.org_id<>p_org or op.canvas_id is distinct from p_canvas then return null; end if;
    if op.state='reserved' then
      update public.workspace_memory_chat_receipts set state='canceled' where id=p_id returning * into op;
    end if;
    return jsonb_build_object('state',op.state);
  end if;
  if p_audience is null or p_audience not in ('personal','organization') or p_value is null or length(btrim(p_value)) not between 1 and 500
    or p_context_hash is null or p_context_hash !~ '^[a-f0-9]{64}$' or p_root=p_id then
    raise exception 'Invalid memory command.' using errcode='22023';
  end if;
  perform public.guard_organization_closure(p_org);
  if p_audience='organization' then
    if actor<>p_org then raise exception 'Owner required.' using errcode='42501'; end if;
    settings:=public.manage_organization_workspace_memory(p_org);
    marker:='Save guidance to organization Memory.'; receipt:='Saved to organization Memory.';
  else
    settings:=public.manage_personal_workspace_memory(p_org);
    marker:='Save guidance to my personal Memory.'; receipt:='Saved to your personal Memory.';
  end if;
  if (settings->>'enabled')::boolean is not true then raise exception 'Enable Memory in settings.' using errcode='42501'; end if;
  target:=jsonb_build_object('mode','new_objective','organizationId',p_org,'canvasId',p_canvas,'revision',p_revision);
  payload_hash:=encode(sha256(convert_to(jsonb_build_array(actor,p_id,root_id,target,p_audience,p_value)::text,'utf8')),'hex');
  if p_root is not null or op.state='succeeded' then
    if public.manage_workspace_research_conversation(p_org,actor,p_canvas::text,root_id,'read')->>'deleted' is distinct from 'false' then
      raise exception 'Chat unavailable.' using errcode='42501'; end if;
  end if;
  if op.id is not null and (op.actor_id<>actor or op.org_id<>p_org or op.request_hash<>payload_hash) then
    raise exception 'Message changed.' using errcode='40001'; end if;
  if op.id is null or op.state='reserved' then
    if exists(select 1 from public.workspace_ai_runs where id=p_id) then raise exception 'Message changed.' using errcode='40001'; end if;
    if p_root is not null then
      select r.* into strict parent from public.workspace_ai_runs r where r.org_id=p_org and r.actor_id=actor
        and r.target->'conversation'->>'id'=root_id::text order by (r.target->'conversation'->>'turn')::integer desc limit 1 for update;
      select revision into draft_revision from public.workspace_research_drafts where run_id=parent.id;
    end if;
  end if;
  if op.id is null then
    if p_phase<>'prepare' then raise exception 'Message unavailable.' using errcode='40001'; end if;
    insert into public.workspace_memory_chat_receipts(id,org_id,actor_id,canvas_id,root_id,parent_id,audience,request_hash,context_hash,memory_revision,state)
      values(p_id,p_org,actor,p_canvas,root_id,parent.id,p_audience,payload_hash,p_context_hash,(settings->>'revision')::integer,'reserved') returning * into op;
  end if;
  if op.state='reserved' and p_phase='save' then
    if op.created_at<now()-interval '5 minutes' or op.parent_id is distinct from parent.id or op.memory_revision<>(settings->>'revision')::integer
      or exists(select 1 from jsonb_array_elements(settings->'entries') e where e->>'id'=p_id::text) then
      update public.workspace_memory_chat_receipts set state='canceled' where id=p_id returning * into op;
    else
      if p_audience='organization' then
        perform public.manage_organization_workspace_memory(p_org,'save',op.memory_revision,p_id,p_value);
      else
        perform public.manage_personal_workspace_memory(p_org,'save',op.memory_revision,p_id,p_value);
      end if;
      update public.workspace_memory_chat_receipts set state='succeeded' where id=p_id returning * into op;
      link:=jsonb_build_object('id',root_id,'parentId',parent.id,'turn',coalesce((parent.target->'conversation'->>'turn')::integer,0)+1,'draftRevision',coalesce(draft_revision,0));
      answer:=jsonb_build_object('target',target,'runId',p_id,'responseKind','answer','title','Memory','summary',receipt,
        'questions','[]'::jsonb,'items','[]'::jsonb,'sources','[]'::jsonb,'dependencies',
        jsonb_build_object('version',1,'contextFingerprint',op.context_hash,'records','[]'::jsonb));
      insert into public.ai_credit_wallets(org_id) values(p_org) on conflict(org_id) do nothing;
      insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
        status,proposal,settled_at,charged_credits,provider_microdollars,provider_cost_state)
      values (p_id,p_org,actor,payload_hash,'plan',target||jsonb_build_object('kind','particle_research','userId',actor,'conversation',link),
        marker,'{"version":"local_memory_v1"}',0,0,'succeeded',answer::text,now(),0,0,'measured');
    end if;
  end if;
  return jsonb_build_object('state',op.state,'id',op.id,'rootId',root_id,'createdAt',op.created_at,'marker',marker,'summary',receipt);
end $$;
revoke all on function public.conversational_memory_turn(text,uuid,uuid,uuid,integer,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.conversational_memory_turn(text,uuid,uuid,uuid,integer,uuid,text,text,text) to authenticated;
-- Resolve physical provider lineage from the canonical transcript. A local
-- turn proves only its own app address. It never manufactures an SDK session.
create function public.workspace_memory_ack(r public.workspace_ai_runs)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(r.task='plan' and r.tariff='{"version":"local_memory_v1"}' and r.status='succeeded'
    and r.max_credits=0 and r.max_provider_microdollars=0 and r.charged_credits=0
    and r.provider_response_id is null and r.provider_microdollars=0 and r.settled_at is not null
    and exists(select 1 from public.workspace_memory_chat_receipts m where m.id=r.id and m.state='succeeded'
      and m.org_id=r.org_id and m.actor_id=r.actor_id and m.request_hash=r.request_hash
      and m.canvas_id::text is not distinct from r.target->>'canvasId' and m.root_id::text=r.target#>>'{conversation,id}'
      and m.parent_id::text is not distinct from r.target#>>'{conversation,parentId}'),false)
$$;
revoke all on function public.workspace_memory_ack(public.workspace_ai_runs) from public,anon,authenticated,service_role;

create function public.workspace_memory_provider_route(p_parent uuid,p_org uuid,p_actor uuid,p_canvas text,p_runtime text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare original public.workspace_ai_runs; ancestor public.workspace_ai_runs; expected integer; previous uuid; physical uuid;
begin
  if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor or
    p_runtime is null or p_runtime not in ('managed_chat','bounded_responses_chat') or not public.can_read_workspace_ai(p_org,p_actor)
    or not public.workspace_canvas_actor_can(p_org,coalesce(p_canvas,'default'),p_actor,'view') then raise exception 'Chat unavailable.' using errcode='42501'; end if;
  select * into original from public.workspace_ai_runs where id=p_parent and org_id=p_org and actor_id=p_actor and target->>'canvasId' is not distinct from p_canvas;
  if original.id is null or not public.workspace_memory_ack(original) then return null; end if;
  if exists(select 1 from public.workspace_research_chats where root_id=(original.target#>>'{conversation,id}')::uuid and deleted_at is not null) then
    raise exception 'Chat unavailable.' using errcode='42501'; end if;
  ancestor:=original; expected:=(ancestor.target#>>'{conversation,turn}')::integer;
  if expected not between 1 and 12 then raise exception 'Conversation changed.' using errcode='40001'; end if;
  loop
    if expected<1 or ancestor.id is null or ancestor.org_id<>p_org or ancestor.actor_id<>p_actor or ancestor.target->>'canvasId' is distinct from p_canvas
      or ancestor.target->'revision' is distinct from original.target->'revision' or ancestor.target#>'{conversation,id}' is distinct from original.target#>'{conversation,id}'
      or (ancestor.target#>>'{conversation,turn}')::integer is distinct from expected then raise exception 'Conversation changed.' using errcode='40001'; end if;
    if not public.workspace_memory_ack(ancestor) then
      if ancestor.target->>'runtime' is distinct from p_runtime or ancestor.status not in ('succeeded','failed','canceled') or ancestor.settled_at is null then
        raise exception 'Incompatible chat runtime.' using errcode='42501'; end if;
      physical:=ancestor.id; exit;
    end if;
    previous:=(ancestor.target#>>'{conversation,parentId}')::uuid;
    if previous is null then
      if expected<>1 or ancestor.id::text is distinct from original.target#>>'{conversation,id}' then raise exception 'Conversation changed.' using errcode='40001'; end if;
      exit;
    end if;
    select * into ancestor from public.workspace_ai_runs where id=previous;
    expected:=expected-1;
  end loop;
  return jsonb_build_object('parentId',original.id,'rootId',original.target#>'{conversation,id}','turn',original.target#>'{conversation,turn}',
    'revision',original.target->'revision','providerParentId',physical);
end $$;
revoke all on function public.workspace_memory_provider_route(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.workspace_memory_provider_route(uuid,uuid,uuid,text,text) to service_role;

-- Retain every existing provider, policy, source, root and operation fence.
-- Only the verified physical parent supplies a session or source binding.
do $$
declare signature regprocedure; definition text; prior text; pair text[]; pairs text[][]; candidate text;
begin
  signature:='public.manage_workspace_ai_conversation_before_native(text,uuid,uuid,uuid,jsonb)'::regprocedure;
  definition:=pg_get_functiondef(signature);
  pairs:=array[
    array['parent public.workspace_ai_runs;', 'parent public.workspace_ai_runs; provider_parent public.workspace_ai_runs; memory_route jsonb;'],
    array['or root.target->>''runtime'' is distinct from ''managed_chat''','or (root.target->>''runtime'' is distinct from ''managed_chat'' and not public.workspace_memory_ack(root))'],
    array['if parent.id is null or parent.org_id<>p_org_id', $body$provider_parent:=parent;
   if public.workspace_memory_ack(parent) then
     memory_route:=public.workspace_memory_provider_route(parent_id,p_org_id,p_actor_id,parent.target->>'canvasId','managed_chat');
     select * into provider_parent from public.workspace_ai_runs where id=(memory_route->>'providerParentId')::uuid for share;
   end if;
   if parent.id is null or parent.org_id<>p_org_id$body$],
    array['or parent.target->>''runtime'' is distinct from ''managed_chat''','or (parent.target->>''runtime'' is distinct from ''managed_chat'' and memory_route is null)'],
    array['or parent.usage->''managed''->''binding''->''identity''->>''configurationHash'' is distinct from p_payload->>''configurationHash''',
      'or (provider_parent.id is not null and provider_parent.usage->''managed''->''binding''->''identity''->>''configurationHash'' is distinct from p_payload->>''configurationHash'')'],
    array['or coalesce(parent.usage->''managed''->''binding''->>''sourceFence'','''') not in (''plain_text_only'',''native_document_v1'')',
      'or (provider_parent.id is not null and coalesce(provider_parent.usage->''managed''->''binding''->>''sourceFence'','''') not in (''plain_text_only'',''native_document_v1''))'],
    array['case when parent_id is null then null else root.provider_response_id end','provider_parent.provider_response_id'],
    array['if parent_id is not null and (coalesce(parent.usage','if provider_parent.id is not null and (coalesce(provider_parent.usage'],
    array['''previousRootTurnId'',parent.usage','''previousRootTurnId'',provider_parent.usage'],
    array['''knownRootTurnIds'',known_roots)', $body$'knownRootTurnIds',known_roots) || case when memory_route is not null and provider_parent.id is null then '{"startsProviderSessionAfterMemory":true}'::jsonb else '{}'::jsonb end$body$],
    array['if (parent_id is null) is distinct from (p_payload->>''kind''=''start'')','if (provider_parent.id is null) is distinct from (p_payload->>''kind''=''start'')']
  ];
  foreach pair slice 1 in array pairs loop
    prior:=pair[1]; if length(definition)-length(replace(definition,prior,''))<>length(prior) then raise exception 'Managed conversation owner changed: %',prior; end if;
    definition:=replace(definition,prior,pair[2]);
  end loop;
  execute definition;
  -- The native-context wrapper must reauthorize inherited source metadata at
  -- its canonical reader. An app-only parent cannot clear a protected source.
  select oid::regprocedure into strict signature from pg_proc where pronamespace='public'::regnamespace
    and proname like 'manage_workspace_ai_conversation%' and position('prior:=parent.usage' in prosrc)>0;
  definition:=pg_get_functiondef(signature);
  prior:='prior:=parent.usage';
  if length(definition)-length(replace(definition,prior,''))<>length(prior) then raise exception 'Managed source owner changed'; end if;
  execute replace(definition,prior,$body$if public.workspace_memory_ack(parent) then
    select * into parent from public.workspace_ai_runs where id=(public.workspace_memory_provider_route(parent_id,p_org_id,p_actor_id,parent.target->>'canvasId','managed_chat')->>'providerParentId')::uuid for share;
  end if;
  prior:=parent.usage$body$);
  signature:='public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb)'::regprocedure;
  definition:=pg_get_functiondef(signature); prior:='or parent.target->>''runtime'' is distinct from ''bounded_responses_chat''';
  if length(definition)-length(replace(definition,prior,''))<>length(prior) then raise exception 'Bounded conversation owner changed'; end if;
  execute replace(definition,prior,'or (parent.target->>''runtime'' is distinct from ''bounded_responses_chat'' and
     public.workspace_memory_provider_route(parent_id,p_org_id,p_actor_id,parent.target->>''canvasId'',''bounded_responses_chat'') is null)');
end $$;
commit;
