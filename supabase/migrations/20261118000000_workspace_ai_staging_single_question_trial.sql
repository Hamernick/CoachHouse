-- Staging-only qualification for a single fresh question trial. This migration
-- neither creates an approval nor changes any previous policy or liability.
begin;

do $migration$
declare
  admission_oid oid := to_regprocedure('staging_ai_qualification.admit()');
  status_oid oid := to_regprocedure('public.workspace_ai_staging_managed_status_locked(uuid,uuid,uuid,text,text)');
  question_oid oid := to_regprocedure('public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb)');
  old_profile text := $old$policy.id IS DISTINCT FROM 'e1d9accb-cbed-5d75-8ad7-6f2799f21188'::uuid
            OR policy.question_profile_hash IS DISTINCT FROM '44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676'$old$;
  new_profile text := $new$NOT (
            (policy.id = 'e1d9accb-cbed-5d75-8ad7-6f2799f21188'::uuid
             AND policy.question_profile_hash IS NOT DISTINCT FROM '44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676')
            OR
            (policy.id = '08b9ed12-8418-4214-a5d5-acb9036e4438'::uuid
             AND policy.question_profile_hash IS NOT DISTINCT FROM '288e516f6f85da6eb4305ab075ecb6dec7d44e7d6eb1427d9e4fbcc7f1d60b59'
             AND policy.allowance_microdollars = 5000000
             AND policy.expires_at <= policy.starts_at + interval '1 hour'
             AND NEW.target->'canvasId' = 'null'::jsonb
             AND NEW.target->'revision' = '0'::jsonb
             AND NEW.target#>>'{conversation,id}' = NEW.id::text
             AND NEW.target#>'{conversation,turn}' = '1'::jsonb
             AND NEW.target#>'{conversation,parentId}' = 'null'::jsonb
             AND EXISTS (
               SELECT 1 FROM public.workspace_ai_staging_managed_policies prior
               WHERE prior.id = 'e1d9accb-cbed-5d75-8ad7-6f2799f21188'::uuid
                 AND prior.activated_at IS NOT NULL AND prior.expires_at <= policy.starts_at
                 AND prior.org_id = policy.org_id AND prior.actor_ids = policy.actor_ids
                 AND prior.provider_project_id = policy.provider_project_id
                 AND prior.retained_evaluation_liabilities = policy.retained_evaluation_liabilities
             ))
          ) IS DISTINCT FROM FALSE$new$;
  old_status text := $old$elsif observed>=policy.allowance_microdollars then reason:='staging_allowance_observed_exhausted'; end if;$old$;
  new_status text := $new$elsif observed>=policy.allowance_microdollars then reason:='staging_allowance_observed_exhausted';
 elsif p_policy_id='08b9ed12-8418-4214-a5d5-acb9036e4438'::uuid and exists(
   select 1 from public.workspace_ai_runs r
   where r.usage#>>'{managed,accounting,staging,policyId}'=p_policy_id::text
 ) then reason:='staging_quota_exhausted'; end if;$new$;
  old_question text := 'or question_count>=5';
  new_question text := $new$or question_count>=(case
       when run.usage#>>'{managed,accounting,staging,policyId}'='08b9ed12-8418-4214-a5d5-acb9036e4438'
       then 1 else 5 end)$new$;
  admission_definition text;
  status_definition text;
  question_definition text;
begin
  if admission_oid is null then return; end if;

  if (select md5(prosrc) from pg_proc where oid=admission_oid)
       is distinct from 'e073e7eac490e8a13ea4ae752cdeabbb'
    or (select md5(prosrc) from pg_proc where oid=status_oid)
       is distinct from '6c7aea5154a74683d7ce4526eb284a55'
    or (select md5(prosrc) from pg_proc where oid=question_oid)
       is distinct from '68a4ad16016d2680fdff4402f1ab8aa0'
    or exists (select 1 from public.workspace_ai_staging_managed_policies
               where id='08b9ed12-8418-4214-a5d5-acb9036e4438'::uuid) then
    raise exception 'Single question trial prerequisites changed';
  end if;

  admission_definition := pg_get_functiondef(admission_oid);
  status_definition := pg_get_functiondef(status_oid);
  question_definition := pg_get_functiondef(question_oid);
  if length(admission_definition)-length(replace(admission_definition,old_profile,''))<>length(old_profile)
    or length(status_definition)-length(replace(status_definition,old_status,''))<>length(old_status)
    or length(question_definition)-length(replace(question_definition,old_question,''))<>length(old_question) then
    raise exception 'Single question trial clause changed';
  end if;

  -- The existing staged run trigger makes this key immutable and forbids
  -- deletion. The unique index also protects against simultaneous insertion.
  create unique index workspace_ai_single_question_trial_run
    on public.workspace_ai_runs ((usage#>>'{managed,accounting,staging,policyId}'))
    where usage#>>'{managed,accounting,staging,policyId}'='08b9ed12-8418-4214-a5d5-acb9036e4438';

  execute replace(admission_definition,old_profile,new_profile);
  execute replace(status_definition,old_status,new_status);
  -- An accepted answer remains replayable as an existing receipt. No second
  -- question can be captured, and the first claim retains its ordinary locks.
  execute replace(question_definition,old_question,new_question);
end
$migration$;

commit;
