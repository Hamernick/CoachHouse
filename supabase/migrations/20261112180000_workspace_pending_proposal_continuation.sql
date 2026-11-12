-- Continue the exact author-owned pending proposal without accepting it.
-- Existing parent locking, conversation uniqueness and draft revision checks remain.
begin;
create or replace function public.guard_workspace_research_conversation() returns trigger
language plpgsql security definer set search_path='' as $$
declare c jsonb:=new.target->'conversation'; p public.workspace_ai_runs; d public.workspace_research_drafts;
  board jsonb; canvas jsonb; objective jsonb; plan jsonb; origin jsonb; pending jsonb; applied boolean:=false;
begin
  if c is null then
    if new.target ? 'proposalId' then raise exception 'Pending continuation requires its private conversation' using errcode='40001'; end if;
    return new;
  end if;
  if new.target->>'kind' is distinct from 'particle_research'
    or new.target->>'userId' is distinct from new.actor_id::text
    or new.target->>'organizationId' is distinct from new.org_id::text
    or jsonb_typeof(c) is distinct from 'object'
    or not (c ?& array['id','parentId','turn','draftRevision'])
    or jsonb_typeof(c->'id') is distinct from 'string'
    or jsonb_typeof(c->'turn') is distinct from 'number'
    or jsonb_typeof(c->'draftRevision') is distinct from 'number'
    or (c->>'turn')::integer < 1
    or (c->>'draftRevision')::integer < 0 then raise exception 'Invalid conversation'; end if;
  if c->>'parentId' is null then
    if new.target->>'mode' is distinct from 'new_objective' or c->>'id' is distinct from new.id::text or c->>'turn'<>'1' or c->>'draftRevision'<>'0' then raise exception 'Invalid conversation root'; end if;
  else
    -- The same parent lock also guards draft saves/Apply. Exactly one turn wins.
    select * into p from public.workspace_ai_runs where id=(c->>'parentId')::uuid for update;
    if p.id is null or p.org_id<>new.org_id or p.actor_id<>new.actor_id
      or p.target->'conversation'->>'id' is distinct from c->>'id'
      or (p.target->'conversation'->>'turn')::integer+1<>(c->>'turn')::integer
      or p.target->'canvasId' is distinct from new.target->'canvasId'
      or p.status not in ('succeeded','failed','canceled') then raise exception 'Conversation changed' using errcode='40001'; end if;
    if new.target ? 'proposalId' and not (new.target ? 'plan') then raise exception 'Pending plan required' using errcode='40001'; end if;
    if new.target ? 'plan' then
      select state into board from public.organization_workspace_boards where org_id=new.org_id for share;
      canvas:=board;
      if new.target->>'canvasId' is not null then
        select e->'state' into canvas from jsonb_array_elements(coalesce(board->'workspaceCatalog'->'entries','[]')) e where e->>'id'=new.target->>'canvasId';
      end if;
      select e into objective from jsonb_array_elements(coalesce(canvas->'particleGraph'->'particles','[]')) e
        where e->>'id'=new.target->>'objectiveId' and e->>'type'='objective';
      select e into plan from jsonb_array_elements(coalesce(objective->'data'->'planning'->'plans','[]')) e
        where e->>'id'=new.target->'plan'->>'id';
      select e into origin from jsonb_array_elements(coalesce(objective->'data'->'planning'->'proposals','[]')) e
        where e->>'researchRunId'=p.id::text;
      if new.target ? 'proposalId' then
        select e into pending from jsonb_array_elements(coalesce(objective->'data'->'planning'->'proposals','[]')) e
          where e->>'id'=new.target->>'proposalId';
        if new.target ? 'mode' or pending is null or pending->>'status' is distinct from 'pending'
          or pending->>'authorId' is distinct from new.actor_id::text
          or pending->>'planId' is distinct from new.target->'plan'->>'id'
          or objective->'revision' is distinct from new.target->'revision'
          or coalesce(plan->'revision','null'::jsonb) is distinct from pending->'baseRevision'
          or coalesce(nullif(pending->'baseRevision','null'::jsonb),'0'::jsonb) is distinct from new.target->'plan'->'revision'
          or (pending->>'researchRunId' is distinct from p.id::text and p.target->>'proposalId' is distinct from pending->>'id') then
          raise exception 'Pending proposal changed' using errcode='40001';
        end if;
        applied:=p.status='succeeded' and pending->>'researchRunId'=p.id::text;
      else
        if new.target ? 'mode' or plan is null or objective->'revision' is distinct from new.target->'revision'
          or plan->'revision' is distinct from new.target->'plan'->'revision' then
          raise exception 'Saved plan changed' using errcode='40001';
        end if;
        applied:=p.status='succeeded' and ((origin->>'status'='accepted' and origin->>'planId'=plan->>'id')
          or (origin is null and plan->>'researchRunId'=p.id::text));
      end if;
    end if;
    if not coalesce(applied,false) and (
      p.target->'mode' is distinct from new.target->'mode' or p.target->'objectiveId' is distinct from new.target->'objectiveId'
      or p.target->'plan' is distinct from new.target->'plan' or p.target->'proposalId' is distinct from new.target->'proposalId' or p.target->'revision' is distinct from new.target->'revision') then
      raise exception 'Conversation target changed' using errcode='40001';
    end if;
    select * into d from public.workspace_research_drafts where run_id=p.id;
    if (coalesce(d.attempted,false) and not coalesce(applied,false)) or coalesce(d.revision,0)<>(c->>'draftRevision')::integer then
      raise exception 'Conversation draft changed' using errcode='40001';
    end if;
  end if;
  return new;
end $$;

revoke all on function public.guard_workspace_research_conversation() from public,anon,authenticated,service_role;
commit;
