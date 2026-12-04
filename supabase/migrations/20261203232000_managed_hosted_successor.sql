-- Prepare one explicitly authorized private member message for a future hosted handoff. Deliberately no provider, wallet,
-- run reservation, deployment setting or default grant is created here.
begin;
create table public.workspace_ai_hosted_successor_grants (
  successor_id uuid primary key,
  conversation_id uuid not null unique references public.workspace_ai_runs(id) on delete cascade,
  predecessor_id uuid not null unique references public.workspace_ai_runs(id) on delete cascade,
  org_id uuid not null references public.organizations(user_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  membership_created_at timestamptz,
  canvas_id uuid,
  target_revision integer not null check (target_revision >= 0),
  from_configuration_hash text not null check (from_configuration_hash ~ '^[0-9a-f]{64}$'),
  to_configuration_hash text not null check (to_configuration_hash ~ '^[0-9a-f]{64}$'),
  -- Consent covers only this exact member-authored text, never a transcript,
  -- source excerpt, assistant output or attachment envelope.
  prompt_sha256 text not null check (prompt_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check ((actor_id=org_id) = (membership_created_at is null)),
  check (from_configuration_hash <> to_configuration_hash and successor_id not in (conversation_id, predecessor_id))
);
alter table public.workspace_ai_hosted_successor_grants enable row level security;
revoke all on public.workspace_ai_hosted_successor_grants from public, anon, authenticated, service_role;

-- Normal organization closure preserves financial rows but redacts their
-- prompts. Remove the grant and its fingerprint in the same transaction.
-- Either run's physical removal is independently covered by ON DELETE CASCADE.
create function public.remove_workspace_ai_hosted_grants_for_run() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.workspace_ai_hosted_successor_grants
   where conversation_id=new.id or predecessor_id=new.id;
  return new;
end $$;
revoke all on function public.remove_workspace_ai_hosted_grants_for_run() from public,anon,authenticated,service_role;
create trigger remove_workspace_ai_hosted_grants_after_content_change after update of prompt on public.workspace_ai_runs
for each row when (old.prompt is distinct from new.prompt) execute function public.remove_workspace_ai_hosted_grants_for_run();

create function public.remove_workspace_ai_hosted_grants_for_chat() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    delete from public.workspace_ai_hosted_successor_grants where conversation_id=old.root_id;
    return old;
  end if;
  delete from public.workspace_ai_hosted_successor_grants where conversation_id=new.root_id;
  return new;
end $$;
revoke all on function public.remove_workspace_ai_hosted_grants_for_chat() from public,anon,authenticated,service_role;
create trigger remove_workspace_ai_hosted_grants_on_chat_delete after insert or update of deleted_at on public.workspace_research_chats
for each row when (new.deleted_at is not null) execute function public.remove_workspace_ai_hosted_grants_for_chat();
create trigger remove_workspace_ai_hosted_grants_on_chat_purge after delete on public.workspace_research_chats
for each row execute function public.remove_workspace_ai_hosted_grants_for_chat();

alter function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) rename to manage_workspace_ai_conversation_before_hosted;
revoke all on function public.manage_workspace_ai_conversation_before_hosted(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.manage_workspace_ai_conversation(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  grant_row public.workspace_ai_hosted_successor_grants;
  predecessor public.workspace_ai_runs;
  parent_authority jsonb;
begin
  if p_action is distinct from 'prepare_hosted' then
    return public.manage_workspace_ai_conversation_before_hosted(p_action,p_id,p_org_id,p_actor_id,p_payload);
  end if;
  if auth.role() is distinct from 'service_role' or p_actor_id is null
     or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Managed handoff unavailable' using errcode='42501';
  end if;
  -- Match ordinary admission/cleanup lock order. There is no financial write.
  perform 1 from public.ai_credit_policy where id for update;
  select * into grant_row from public.workspace_ai_hosted_successor_grants
   where successor_id=p_id and org_id=p_org_id and actor_id=p_actor_id;
  if not found or grant_row.revoked_at is not null or grant_row.expires_at <= clock_timestamp()
     or p_payload is distinct from jsonb_build_object('conversationId',grant_row.conversation_id,
       'predecessorId',grant_row.predecessor_id,'canvasId',grant_row.canvas_id,
       'fromConfigurationHash',grant_row.from_configuration_hash,'toConfigurationHash',grant_row.to_configuration_hash)
     then
    raise exception 'Managed handoff unavailable' using errcode='42501';
  end if;
  if p_actor_id<>p_org_id then
    perform 1 from public.organization_memberships where org_id=p_org_id and member_id=p_actor_id
      and created_at=grant_row.membership_created_at for share;
    if not found then raise exception 'Managed handoff unavailable' using errcode='42501'; end if;
  end if;
  -- Reuse all ordinary source, current actor, deletion and canvas checks,
  -- including on retries and on every subsequent disclosure.
  parent_authority:=public.manage_workspace_ai_conversation_before_hosted('parent',grant_row.predecessor_id,p_org_id,p_actor_id,'{}');
  select * into strict predecessor from public.workspace_ai_runs where id=grant_row.predecessor_id for update;
  if parent_authority->>'state' is distinct from 'authorized' or parent_authority->>'status' is distinct from 'succeeded'
     or parent_authority->>'targetRevision' is distinct from grant_row.target_revision::text
     or parent_authority->'canvasId' is distinct from coalesce(to_jsonb(grant_row.canvas_id),'null'::jsonb)
     or parent_authority#>>'{identity,conversationId}' is distinct from grant_row.conversation_id::text
     or parent_authority#>>'{identity,configurationHash}' is distinct from grant_row.from_configuration_hash
     or parent_authority->>'providerSessionId' is null or parent_authority->>'rootTurnId' is null
     or predecessor.settled_at is null or predecessor.usage#>>'{managed,binding,sourceFence}' is distinct from 'plain_text_only'
     or parent_authority ?| array['nativeContext','nativeContextProfileHash']
     or length(predecessor.prompt) not between 1 and 2000 or predecessor.prompt ~ '^[[:space:]]*[{\[]'
     or encode(sha256(convert_to(predecessor.prompt,'UTF8')),'hex') is distinct from grant_row.prompt_sha256
     or exists(select 1 from public.workspace_ai_runs child where child.target#>>'{conversation,id}'=grant_row.conversation_id::text
          and (child.target#>>'{conversation,turn}')::int > (parent_authority#>>'{identity,turn}')::int)
     or exists(select 1 from public.workspace_ai_runs where id=p_id)
     or exists(select 1 from public.workspace_research_drafts d where d.run_id=predecessor.id and (d.attempted or d.revision<>0)) then
    raise exception 'Managed conversation changed' using errcode='40001';
  end if;
  -- A source edit/deletion and grant withdrawal can lock the source before
  -- its grant. Recheck this exact operator grant after source authorization.
  perform 1 from public.workspace_ai_hosted_successor_grants g
   where g.successor_id=p_id and g is not distinct from grant_row and g.revoked_at is null
     and g.expires_at>clock_timestamp() for share;
  if not found then raise exception 'Managed handoff unavailable' using errcode='42501'; end if;
  return jsonb_build_object('state','prepared','conversationId',grant_row.conversation_id,
    'successorId',p_id,'predecessorId',grant_row.predecessor_id,'priorMemberText',predecessor.prompt,'dispatch',false);
end $$;
revoke all on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
