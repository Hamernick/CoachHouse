-- Extend only the private staging qualification exception. The original
-- qualification budget, plain policy, work history and native-context gate stay
-- intact; this migration creates no policy or authorization.
begin;
do $migration$
declare guard_oid oid:=to_regprocedure('staging_ai_qualification.admit()'); definition text; admit_definition text;
 admit_old text:=$admit_old$if profile_hash is null then return public.workspace_ai_managed_chat_admit_before_questions_locked(p_id,p_org_id,p_actor_id,p_payload);end if;$admit_old$;
 admit_new text:=$admit_new$if profile_hash is null then
   if p_payload->'tariff'->>'version'='managed-questionnaire-staging-v1' then
     return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
   return public.workspace_ai_managed_chat_admit_before_questions_locked(p_id,p_org_id,p_actor_id,p_payload);
 end if;$admit_new$;
 tariff_old text:=$tariff_old$OR NEW.tariff IS DISTINCT FROM '{"version":"managed-plain-chat-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb$tariff_old$;
 tariff_new text:=$tariff_new$OR (NEW.tariff IS DISTINCT FROM '{"version":"managed-plain-chat-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb
          AND NEW.tariff IS DISTINCT FROM '{"version":"managed-questionnaire-staging-v1","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,"cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":2000}'::jsonb)$tariff_new$;
 policy_old text:=$policy_old$OR to_jsonb(policy)->>'question_profile_hash' IS NOT NULL$policy_old$;
 policy_new text:=$policy_new$OR (NEW.tariff->>'version'='managed-plain-chat-staging-v1'
          AND policy.question_profile_hash IS NOT NULL)
        OR (NEW.tariff->>'version'='managed-questionnaire-staging-v1'
          AND (policy.id IS DISTINCT FROM 'e1d9accb-cbed-5d75-8ad7-6f2799f21188'::uuid
            OR policy.question_profile_hash IS DISTINCT FROM '44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676'))$policy_new$;
begin
 -- Ordinary environments have no private qualification guard. Do not create
 -- one, or invent a qualification budget, policy row, grant or approval there.
 if guard_oid is null then return; end if;
 if not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner
   where p.oid=guard_oid and md5(p.prosrc)='d02dc0abca9432beef9f201633829bf9'
     and p.prosecdef and p.prorettype='trigger'::regtype and r.rolname='postgres'
     and p.proconfig=array['search_path=""']
     and p.proacl=array['postgres=X/postgres']::aclitem[])
   or not exists(select 1 from pg_trigger where tgrelid='public.workspace_ai_runs'::regclass
     and tgname='staging_ai_qualification_budget' and tgfoid=guard_oid
     and tgtype=7 and tgenabled='O' and not tgisinternal)
   or not exists(select 1 from pg_proc where oid=to_regprocedure('public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)')
     and md5(prosrc)='db775726834235f73852f44ff2b74f1f')
   or not exists(select 1 from pg_proc where oid=to_regprocedure('public.workspace_ai_managed_chat_admit_before_questions_locked(uuid,uuid,uuid,jsonb)')
     and md5(prosrc)='79af70bcec41df4815c68e36637b8ca9')
   or not exists(select 1 from pg_proc where oid=to_regprocedure('public.guard_workspace_ai_question_policy()')
     and md5(prosrc)='634baa2fcf70a1f0ab37eb6f78c95f9f') then
   raise exception 'Staging question qualification prerequisite changed';
 end if;
 definition:=pg_get_functiondef(guard_oid);
 admit_definition:=pg_get_functiondef('public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)'::regprocedure);
 if (length(definition)-length(replace(definition,tariff_old,'')))/length(tariff_old)<>1
   or (length(definition)-length(replace(definition,policy_old,'')))/length(policy_old)<>1
   or (length(admit_definition)-length(replace(admit_definition,admit_old,'')))/length(admit_old)<>1 then
   raise exception 'Staging question qualification clause drift'; end if;
 -- 160200 checks the top-level questionProfileHash/configurationHash/policy
 -- match before delegating; its immutable accounting/work stamp follows INSERT.
 -- The INSERT guard therefore verifies the exact approved policy and tariff,
 -- without demanding that later stamp prematurely. Shared readiness still
 -- enforces the same organization-wide quota, active run, expiry and allowance.
 -- A missing/null marker must not downgrade this newly permitted tariff to an
 -- unbudgeted plain reservation. All other delegation and 160200 stay intact.
 execute replace(admit_definition,admit_old,admit_new);
 execute replace(replace(definition,tariff_old,tariff_new),policy_old,policy_new);
end;
$migration$;
commit;
