begin;
alter table public.workspace_chat_attachments add column source_sha256 text check (source_sha256 ~ '^[0-9a-f]{64}$');

create function public.private_chat_attachment(p_org uuid,p_actor uuid,p_canvas uuid,p_conversation uuid,
  p_existing boolean,p_file jsonb,p_reference jsonb,p_source_sha256 text)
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
    if (lower(p_file->>'name') ~ '\.(pdf|docx|json)$') is distinct from (p_source_sha256 is not null)
      or (p_source_sha256 is not null and p_source_sha256 !~ '^[0-9a-f]{64}$')
      then raise exception 'Invalid file source'; end if;
    -- Replay of the same file reuses its immutable receipt. Bound unsent storage per actor.
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
    select * into attachment from public.workspace_chat_attachments
      where org_id=p_org and actor_id=p_actor and canvas_id is not distinct from p_canvas
        and conversation_id=p_conversation and name=p_file->>'name' and content=p_file->>'content' and source_sha256 is not distinct from p_source_sha256 limit 1;
    if attachment.id is null then
      if (select count(*) from public.workspace_chat_attachments where actor_id=p_actor and created_at>=now()-interval '1 day')>=100
        then raise exception 'Upload limit reached'; end if;
      insert into public.workspace_chat_attachments(org_id,actor_id,canvas_id,conversation_id,name,content,source_sha256)
        values(p_org,p_actor,p_canvas,p_conversation,p_file->>'name',p_file->>'content',p_source_sha256) returning * into attachment;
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
revoke all on function public.private_chat_attachment(uuid,uuid,uuid,uuid,boolean,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.private_chat_attachment(uuid,uuid,uuid,uuid,boolean,jsonb,jsonb,text) to service_role;

-- Keep the original seven-argument receipt and read contract.
create or replace function public.private_chat_attachment(p_org uuid,p_actor uuid,p_canvas uuid,p_conversation uuid,
  p_existing boolean,p_file jsonb,p_reference jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.private_chat_attachment(p_org,p_actor,p_canvas,p_conversation,p_existing,p_file,p_reference,null::text);
$$;
commit;
