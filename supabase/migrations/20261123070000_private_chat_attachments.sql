begin;

-- One immutable text file per reference. The actor's private conversation is
-- the only reader. A draft can upload before its first run exists.
create table public.workspace_chat_attachments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(user_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  canvas_id uuid,
  conversation_id uuid not null,
  name text not null check (length(name) between 1 and 120),
  content text not null check (length(content) between 1 and 2000),
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.workspace_chat_attachments enable row level security;
revoke all on public.workspace_chat_attachments from public, anon, authenticated, service_role;
create index workspace_chat_attachments_scope on public.workspace_chat_attachments(org_id,actor_id,conversation_id);

create function public.private_chat_attachment(p_org uuid,p_actor uuid,p_canvas uuid,p_conversation uuid,
  p_existing boolean,p_file jsonb,p_reference jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  attachment public.workspace_chat_attachments;
  root public.workspace_ai_runs;
begin
  perform public.assert_workspace_chat_canvas(p_org,p_actor,p_canvas::text);
  perform public.guard_uploaded_document_organization(p_org);
  if p_conversation is null or p_existing is null or not public.workspace_canvas_actor_can(p_org,coalesce(p_canvas::text,'default'),p_actor,'edit')
    then raise exception 'Chat unavailable' using errcode='42501'; end if;
  select * into root from public.workspace_ai_runs where id=p_conversation;
  if p_existing or root.id is not null then
    if root.id is null or root.actor_id is distinct from p_actor or root.org_id is distinct from p_org
      or root.target->>'canvasId' is distinct from p_canvas::text
      or root.target->'conversation'->>'id' is distinct from p_conversation::text
      or exists(select 1 from public.workspace_research_chats where root_id=p_conversation and deleted_at is not null)
      then raise exception 'Chat unavailable' using errcode='42501'; end if;
  end if;
  if p_file is not null and p_reference is null then
    -- Replay of the same file reuses its immutable receipt. Bound unsent storage per actor.
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
    select * into attachment from public.workspace_chat_attachments
      where org_id=p_org and actor_id=p_actor and canvas_id is not distinct from p_canvas
        and conversation_id=p_conversation and name=p_file->>'name' and content=p_file->>'content' limit 1;
    if attachment.id is null then
      if (select count(*) from public.workspace_chat_attachments where actor_id=p_actor and created_at>=now()-interval '1 day')>=100
        then raise exception 'Upload limit reached'; end if;
      insert into public.workspace_chat_attachments(org_id,actor_id,canvas_id,conversation_id,name,content)
        values(p_org,p_actor,p_canvas,p_conversation,p_file->>'name',p_file->>'content') returning * into attachment;
    end if;
    return jsonb_build_object('reference',jsonb_build_object('id',attachment.id,'revision',attachment.revision),'name',attachment.name);
  elsif p_reference is not null and p_file is null then
    select * into strict attachment from public.workspace_chat_attachments where id=(p_reference->>'id')::uuid
      and revision=(p_reference->>'revision')::uuid and org_id=p_org and actor_id=p_actor
      and canvas_id is not distinct from p_canvas and conversation_id=p_conversation;
    return jsonb_build_object('name',attachment.name,'content',attachment.content);
  end if;
  raise exception 'Invalid attachment operation';
end $$;
revoke all on function public.private_chat_attachment(uuid,uuid,uuid,uuid,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.private_chat_attachment(uuid,uuid,uuid,uuid,boolean,jsonb,jsonb) to service_role;

commit;
