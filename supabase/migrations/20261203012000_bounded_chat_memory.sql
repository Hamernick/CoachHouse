-- Only source revisions enter the ledger. The member JWT still reads the text.
begin;
create function public.workspace_bounded_memory_current(p_org uuid,p_actor uuid,p_revisions jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_revisions is null then return true; end if;
  if jsonb_typeof(p_revisions) is distinct from 'object' or p_revisions='{}'::jsonb
     or p_revisions-array['personal','organization']<>'{}'::jsonb then return false; end if;
  if p_revisions ? 'personal' then
    perform 1 from public.personal_workspace_memory where org_id=p_org and user_id=p_actor
      and enabled and jsonb_array_length(entries)>0 and to_jsonb(revision)=p_revisions->'personal' for share;
    if not found then return false; end if;
  end if;
  if p_revisions ? 'organization' then
    perform 1 from public.organization_workspace_memory where org_id=p_org and enabled
      and jsonb_array_length(entries)>0 and to_jsonb(revision)=p_revisions->'organization' for share;
    if not found then return false; end if;
  end if;
  return true;
end $$;
revoke all on function public.workspace_bounded_memory_current(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

do $migration$
declare
  definition text:=pg_get_functiondef('public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    array['''canvasId'',''revision'',''conversation'']','''canvasId'',''revision'',''conversation'',''boundedMemoryRevisions'']'],
    array['   profile:=policy.bounded_responses_profile;', $reserve$
   -- Validate the logical chat parent before resolving a local Memory turn to
   -- the last provider turn. A new thread may contain only local Memory turns.
   if parent_id is not null and parent.target->>'runtime' is distinct from 'bounded_responses_chat' then
     select * into parent from public.workspace_ai_runs where id=(
       public.workspace_memory_provider_route(parent_id,p_org_id,p_actor_id,p_payload#>>'{target,canvasId}','bounded_responses_chat')->>'providerParentId')::uuid for share;
   end if;
   if parent.target->'boundedMemoryRevisions' is distinct from p_payload->'parentMemoryRevisions'
      or not public.workspace_bounded_memory_current(p_org_id,p_actor_id,target->'boundedMemoryRevisions') then
     return state||jsonb_build_object('state','denied','reason','sources_changed','dispatch',false);
   end if;
   profile:=policy.bounded_responses_profile;$reserve$],
    array['(parent_id is not null and parent.usage#>>''{boundedResponses,profile,providerProjectId}''','(parent.id is not null and parent.usage#>>''{boundedResponses,profile,providerProjectId}'''],
    array['(parent_id is not null and parent.usage#>>''{boundedResponses,profile,mode}''','(parent.id is not null and parent.usage#>>''{boundedResponses,profile,mode}'''],
    array['if not claim_authorized or not coalesce(policy.enabled,false)', $claim$if not claim_authorized or not public.workspace_bounded_memory_current(run.org_id,run.actor_id,run.target->'boundedMemoryRevisions')
     or not coalesce(policy.enabled,false)$claim$]
  ] loop
    if length(definition)-length(replace(definition,change[1],''))<>length(change[1]) then
      raise exception 'Bounded chat Memory prerequisite changed: %',change[1];
    end if;
    definition:=replace(definition,change[1],change[2]);
  end loop;
  execute definition;
end $migration$;
commit;
