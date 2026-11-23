begin;

-- Scope each page before applying the cursor. The thirteenth row signals that
-- another page exists without exposing its title or reading its messages.
create function public.page_workspace_recent_chats(
  p_org_id uuid, p_actor_id uuid, p_canvas_id text,
  p_before_pinned boolean, p_before_created_at timestamptz, p_before_id uuid
) returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
begin
  perform public.assert_workspace_chat_canvas(p_org_id, p_actor_id, p_canvas_id);
  if num_nonnulls(p_before_pinned, p_before_created_at, p_before_id) not in (0, 3) then
    raise exception 'Invalid chat cursor' using errcode = '22023';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(page) order by page.pinned desc, page."createdAt" desc, page.id desc), '[]'::jsonb)
    from (
      select run.id, run.target->'conversation'->>'id' as "rootId",
        (run.target->'conversation'->>'turn')::integer as turn, run.created_at as "createdAt", run.status,
        chat.title as "customTitle", coalesce(chat.pinned, false) as pinned, coalesce(chat.revision, 0) as "metadataRevision"
      from public.workspace_ai_runs run
      left join public.workspace_research_chats chat on chat.root_id = (run.target->'conversation'->>'id')::uuid
      where run.org_id = p_org_id and run.actor_id = p_actor_id and run.task = 'plan'
        and run.target->>'kind' = 'particle_research'
        and run.target->>'userId' = p_actor_id::text and run.target->>'organizationId' = p_org_id::text
        and run.target ? 'conversation' and run.target ? 'canvasId'
        and (run.target->>'canvasId') is not distinct from p_canvas_id and chat.deleted_at is null
        and not exists (
          select 1 from public.workspace_ai_runs child where child.org_id = p_org_id and child.actor_id = p_actor_id
            and child.target->'conversation'->>'parentId' = run.id::text
        )
        and (p_before_id is null or (coalesce(chat.pinned, false), run.created_at, run.id)
          < (p_before_pinned, p_before_created_at, p_before_id))
      order by coalesce(chat.pinned, false) desc, run.created_at desc, run.id desc
      limit 13
    ) page
  );
end $$;

revoke all on function public.page_workspace_recent_chats(uuid,uuid,text,boolean,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.page_workspace_recent_chats(uuid,uuid,text,boolean,timestamptz,uuid) to service_role;

-- Keep the existing permission-denied contract for SQL consumers. Mark only
-- a missing private root or a tombstone so a verified workspace can recover
-- sidebar navigation without treating authorization or transport errors as empty.
do $$
declare
  procedure_id regprocedure;
  previous text;
  definition text;
begin
  for procedure_id, previous in select * from (values
    ('public.manage_workspace_research_conversation(uuid,uuid,text,uuid,text,bigint,text,boolean)'::regprocedure,
     'raise exception ''Chat unavailable'' using errcode=''42501'';'),
    ('public.page_workspace_research_conversation(uuid,uuid,text,uuid,integer,boolean)'::regprocedure,
     'raise exception ''Chat deleted'' using errcode=''42501'';')
  ) as patches(proc, statement)
  loop
    definition := pg_get_functiondef(procedure_id);
    if strpos(definition, previous) = 0 then raise exception 'Unexpected chat function definition: %', procedure_id; end if;
    execute replace(definition, previous, rtrim(previous, ';') || ', detail=''workspace_chat_root_unavailable'';');
  end loop;
end $$;

commit;
