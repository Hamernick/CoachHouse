begin;
set local lock_timeout = '3s';

alter table public.workspace_ai_runs add column chatkit_interrupted_reply text
  check (length(chatkit_interrupted_reply) between 1 and 1500);

-- Retirement removes transcript content while retaining accounting evidence.
create function public.clear_chatkit_interrupted_reply() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.content_retired_at is not null or new.status in ('succeeded','failed') then
    new.chatkit_interrupted_reply := null;
  end if;
  return new;
end $$;
create trigger clear_chatkit_interrupted_reply before update of content_retired_at,status
on public.workspace_ai_runs for each row execute function public.clear_chatkit_interrupted_reply();
revoke all on function public.clear_chatkit_interrupted_reply() from public, anon, authenticated, service_role;

-- The existing retirement validator compares all fields outside the content projection.
-- Require this field to be cleared before checking the rest of that projection.
do $$
declare definition text; anchor text := 'return p_old->>''content_retired_at'' is null';
begin
  definition := pg_get_functiondef('public.closure_ai_run_projection_allowed(jsonb,jsonb)'::regprocedure);
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor) <> 1 then
    raise exception 'Unknown AI retirement projection';
  end if;
  execute replace(definition,anchor,
    'if p_new->>''chatkit_interrupted_reply'' is not null then return false; end if;
     p_old := p_old - ''chatkit_interrupted_reply''; p_new := p_new - ''chatkit_interrupted_reply'';
     ' || anchor);
end $$;

create function public.save_chatkit_interrupted_reply(p_id uuid,p_org uuid,p_actor uuid,p_canvas text,p_text text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.workspace_ai_runs; chat jsonb;
begin
  perform public.assert_workspace_chat_canvas(p_org,p_actor,p_canvas);
  if p_text is null or length(p_text) not between 1 and 1500 then
    raise exception 'Invalid interrupted reply' using errcode='22023';
  end if;
  select * into r from public.workspace_ai_runs where id=p_id and org_id=p_org and actor_id=p_actor;
  if not found or r.target->>'runtime' is distinct from 'managed_chat'
     or r.target->>'canvasId' is distinct from p_canvas then
    raise exception 'Chat unavailable' using errcode='42501';
  end if;
  -- This locks the root before the turn, in the same order as chat deletion.
  chat := public.manage_workspace_research_conversation(p_org,p_actor,p_canvas,(r.target#>>'{conversation,id}')::uuid,'read');
  if chat->>'deleted' is distinct from 'false' then raise exception 'Chat unavailable'; end if;
  select * into strict r from public.workspace_ai_runs where id=p_id for update;
  if r.status='succeeded' then return true; end if;
  if r.content_retired_at is not null or r.cancel_requested_at is null or r.status='failed'
     or r.usage#>'{managed,binding,nativeContext}' is not null
     or r.usage#>>'{managed,binding,nativeContextProfileHash}' is not null then return false; end if;
  if r.chatkit_interrupted_reply is not null then return r.chatkit_interrupted_reply=p_text; end if;
  update public.workspace_ai_runs set chatkit_interrupted_reply=p_text where id=p_id;
  return true;
end $$;
revoke all on function public.save_chatkit_interrupted_reply(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.save_chatkit_interrupted_reply(uuid,uuid,uuid,text,text) to service_role;
commit;
