-- Preserve only the opaque marker submitted in an original session create.
-- No key, prompt, provider ID, permission or new admission is introduced.
begin;
create unique index workspace_ai_managed_create_marker_unique on public.workspace_ai_runs
 ((usage#>>'{managed,dispatch,input,createAttemptMarker}'))
 where usage#>>'{managed,dispatch,input,createAttemptMarker}' is not null;
alter function public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb) rename to workspace_ai_managed_chat_claim_before_marker;
revoke all on function public.workspace_ai_managed_chat_claim_before_marker(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare marker text; claim jsonb;
begin
  if not (p_payload ? 'createAttemptMarker') then
    return public.workspace_ai_managed_chat_claim_before_marker(p_id,p_org_id,p_actor_id,p_payload);
  end if;
  marker:=p_payload->>'createAttemptMarker';
  if jsonb_typeof(p_payload->'createAttemptMarker') is distinct from 'string'
     or marker !~ '^[a-f0-9]{64}$' or p_payload->>'kind' is distinct from 'start'
     or p_payload->'providerSessionId' is distinct from 'null'::jsonb then
    raise exception 'Invalid initial managed attempt marker' using errcode='22023';
  end if;
  claim:=public.workspace_ai_managed_chat_claim_before_marker(p_id,p_org_id,p_actor_id,p_payload-'createAttemptMarker');
  if claim->>'state'='claimed' and claim->'dispatch'='true'::jsonb then
    update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,dispatch,input,createAttemptMarker}',to_jsonb(marker))
    where id=p_id and org_id=p_org_id and actor_id=p_actor_id and status='running' and provider_response_id is null
      and usage#>>'{managed,dispatch,input,kind}'='start'
      and usage#>>'{managed,dispatch,input,inputHash}'=p_payload->>'inputHash'
      and not (usage#>'{managed,dispatch,input}' ? 'createAttemptMarker');
    if not found then raise exception 'Initial managed claim changed' using errcode='40001'; end if;
  end if;
  return claim;
end $$;
revoke all on function public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
