-- The private, older staging qualification budget remains authoritative for its
-- original bounded calls. Plain managed staging uses its separately approved
-- policy, unknown-cost accounting and zero member authorization instead.
begin;
do $migration$
declare guard_oid oid:=to_regprocedure('staging_ai_qualification.admit()'); definition text;
 branch text:=$branch$
  IF NEW.target->>'runtime'='managed_chat'
    AND coalesce((NEW.usage#>'{managed,accounting}') ? 'staging',false) THEN
    DECLARE stage jsonb:=NEW.usage#>'{managed,accounting,staging}';
      policy public.workspace_ai_staging_managed_policies; readiness jsonb;
    BEGIN
      IF current_setting('transaction_isolation')<>'read committed'
        OR auth.role() IS DISTINCT FROM 'service_role'
        OR public.organization_activity_actor_id() IS DISTINCT FROM NEW.actor_id
        OR NOT public.can_use_workspace_ai(NEW.org_id,NEW.actor_id)
        OR NEW.task IS DISTINCT FROM 'plan' OR NEW.status IS DISTINCT FROM 'reserved'
        OR NEW.max_credits IS DISTINCT FROM 0 OR NEW.charged_credits IS NOT NULL
        OR NEW.max_provider_microdollars IS NOT NULL
        OR NEW.provider_cost_state IS DISTINCT FROM 'unconfirmed'
        OR NEW.provider_microdollars IS DISTINCT FROM 0
        OR NEW.settled_at IS NOT NULL OR NEW.cancel_requested_at IS NOT NULL
        OR NEW.provider_response_id IS NOT NULL OR NEW.proposal IS NOT NULL
        OR NEW.target->>'kind' IS DISTINCT FROM 'particle_research'
        OR NEW.target->>'mode' IS DISTINCT FROM 'new_objective'
        OR NEW.target->>'organizationId' IS DISTINCT FROM NEW.org_id::text
        OR NEW.target->>'userId' IS DISTINCT FROM NEW.actor_id::text
        OR NEW.tariff IS DISTINCT FROM '{"version":"managed-plain-chat-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb
        OR jsonb_typeof(stage) IS DISTINCT FROM 'object'
        OR jsonb_typeof(stage->'policyId') IS DISTINCT FROM 'string'
        OR coalesce(stage->>'policyId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR stage->>'environment' IS DISTINCT FROM 'staging'
        OR jsonb_typeof(stage->'providerProjectId') IS DISTINCT FROM 'string'
        OR NEW.usage IS DISTINCT FROM jsonb_build_object('managed',jsonb_build_object(
          'dispatch','{}'::jsonb,'accounting',jsonb_build_object('memberBilling','disabled',
          'estimatedMicrodollars',null,'observedHighWaterMicrodollars',0,
          'providerCostState','unconfirmed','staging',jsonb_build_object(
            'policyId',stage->>'policyId','environment','staging',
            'providerProjectId',stage->>'providerProjectId','unknownExpenseAccepted',true,
            'maximumProviderExposureMicrodollars',null)))) THEN
        RAISE EXCEPTION 'Managed staging qualification denied' USING ERRCODE='42501';
      END IF;
      -- Match the existing admission lock order and recheck current authority.
      -- This also protects a direct service-role INSERT; a marker is not consent.
      PERFORM public.guard_uploaded_document_organization(NEW.org_id);
      PERFORM 1 FROM public.ai_credit_policy WHERE id FOR UPDATE;
      SELECT * INTO policy FROM public.workspace_ai_staging_managed_policies
        WHERE id=(stage->>'policyId')::uuid FOR UPDATE;
      IF NOT FOUND OR policy.activated_at IS NULL
        OR to_jsonb(policy)->>'question_profile_hash' IS NOT NULL
        OR to_jsonb(policy)->>'native_context_profile_hash' IS NOT NULL
        OR to_jsonb(policy)->>'native_context_processing_approval' IS NOT NULL THEN
        RAISE EXCEPTION 'Managed staging policy unavailable' USING ERRCODE='42501';
      END IF;
      readiness:=public.workspace_ai_staging_managed_status_locked(NEW.org_id,NEW.actor_id,
        policy.id,stage->>'environment',stage->>'providerProjectId');
      IF readiness->>'state' IS DISTINCT FROM 'ready' THEN
        RAISE EXCEPTION 'Managed staging policy denied: %',readiness->>'reason' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END;
  END IF;
$branch$;
begin
 -- This staging-only guard does not exist in ordinary environments. Never
 -- create a qualification schema, budget, policy, wallet or access grant here.
 if guard_oid is null then return; end if;
 if not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner
   where p.oid=guard_oid and md5(p.prosrc)='81208b098e1f3b4d8a580bec7b6d060b'
     and p.prosecdef and p.prorettype='trigger'::regtype and r.rolname='postgres'
     and p.proconfig=array['search_path=""']
     and p.proacl=array['postgres=X/postgres']::aclitem[])
   or not exists(select 1 from pg_trigger where tgrelid='public.workspace_ai_runs'::regclass
     and tgname='staging_ai_qualification_budget' and tgfoid=guard_oid
     and tgtype=7 and tgenabled='O' and not tgisinternal)
   or not exists(select 1 from pg_proc where oid=to_regprocedure('public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)')
     and md5(prosrc)='6f8aadf160cd63f7216f2c6e1e9ac2aa')
   or not exists(select 1 from pg_proc where oid=to_regprocedure('public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)')
     and md5(prosrc)='79af70bcec41df4815c68e36637b8ca9') then
   raise exception 'Managed staging qualification prerequisite changed';
 end if;
 definition:=pg_get_functiondef(guard_oid);
 if (length(definition)-length(replace(definition,E'\nBEGIN\n','')))/length(E'\nBEGIN\n')<>1 then
   raise exception 'Unexpected original staging qualification body'; end if;
 -- CREATE OR REPLACE retains the original OID/owner/ACL/config. The complete
 -- original legacy statements follow the new branch, byte for byte.
 execute replace(definition,E'\nBEGIN\n',E'\nBEGIN\n'||branch);
end;
$migration$;
commit;
