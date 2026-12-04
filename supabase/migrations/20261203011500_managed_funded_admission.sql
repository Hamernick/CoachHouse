-- A managed session budget can overrun, including when spend readings fail.
-- No installed Managed Agents backend has an enforceable funded ceiling.
do $migration$
begin
  create or replace function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
  returns jsonb language plpgsql security definer set search_path='' as $admit$
  begin
    if auth.role() is distinct from 'service_role' or p_actor_id is null
       or public.organization_activity_actor_id() is distinct from p_actor_id then
      raise exception 'Managed chat actor denied' using errcode='42501';
    end if;
    if p_payload->'memberBillingEnabled' is distinct from 'false'::jsonb
       or jsonb_typeof(p_payload->'staging') is distinct from 'object' then
      return jsonb_build_object('state','denied','runId',p_id,'reason','provider_exposure_unbounded');
    end if;
    return public.workspace_ai_managed_chat_admit_before_commercial(p_id,p_org_id,p_actor_id,p_payload);
  end $admit$;

  alter function public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb)
    rename to workspace_ai_managed_chat_claim_before_funded_gate;
  create function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
  returns jsonb language plpgsql security definer set search_path='' as $claim$
  declare run public.workspace_ai_runs;
  begin
    if auth.role() is distinct from 'service_role' or p_actor_id is null
       or public.organization_activity_actor_id() is distinct from p_actor_id then
      raise exception 'Managed chat actor denied' using errcode='42501';
    end if;
    if p_payload->>'kind' in ('start','continue') then
      -- Freeze before examining the dispatch claim, in the same order as the
      -- original handler. A started operation continues through Stop/recovery.
      perform 1 from public.ai_credit_policy where id for update;
      select * into run from public.workspace_ai_runs where id=p_id and org_id=p_org_id and actor_id=p_actor_id for update;
      if found and run.target->>'runtime'='managed_chat' and run.status='reserved'
         and run.usage#>'{managed,accounting,staging}' is null and not coalesce((run.usage#>'{managed,dispatch}') ? 'input',false) then
        update public.workspace_ai_runs set status='failed',charged_credits=0,provider_microdollars=0,
          provider_cost_state='measured',settled_at=clock_timestamp(),
          usage=jsonb_set(usage,'{managed,accounting,memberBilling}','"zero"'::jsonb) where id=p_id;
        return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed');
      end if;
    end if;
    return public.workspace_ai_managed_chat_claim_before_funded_gate(p_id,p_org_id,p_actor_id,p_payload);
  end $claim$;
  revoke all on function public.workspace_ai_managed_chat_claim_before_funded_gate(uuid,uuid,uuid,jsonb),
    public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
end $migration$;
