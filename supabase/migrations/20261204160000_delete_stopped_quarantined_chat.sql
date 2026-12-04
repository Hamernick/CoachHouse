-- History removal retains the run and its quarantine for provider reconciliation.
begin;
do $migration$
declare
  routine regprocedure := 'public.manage_workspace_research_conversation(uuid,uuid,text,uuid,text,bigint,text,boolean)'::regprocedure;
  definition text := pg_get_functiondef(routine);
  previous text := $guard$if p_operation='delete' and exists(select 1 from public.workspace_ai_runs where org_id=p_org_id and actor_id=p_actor_id
    and target->'conversation'->>'id'=r.id::text and status in ('reserved','running','reconciling')) then$guard$;
  replacement text := $guard$if p_operation='delete' and exists(
    select 1 from public.workspace_ai_runs active
    where active.org_id=p_org_id and active.actor_id=p_actor_id
      and active.target#>>'{conversation,id}'=r.id::text
      and active.status in ('reserved','running','reconciling')
      and not (
        active.cancel_requested_at is not null and active.provider_response_id is null
        and active.usage#>>'{managed,binding,rootTurnId}' is null
        and exists(select 1 from public.workspace_ai_staging_delivery_quarantines q where q.run_id=active.id)
      )
  ) then$guard$;
begin
  if length(definition)-length(replace(definition,previous,'')) <> length(previous) then
    raise exception 'Unexpected chat deletion guard';
  end if;
  execute replace(definition,previous,replacement);
end $migration$;
commit;
