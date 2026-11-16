-- Default OFF: one fresh counting-turn cancellation proof; four immutable prior liabilities.
-- Four exact unresolved liabilities survive unchanged; no finite expense bound.
begin;
alter table public.workspace_ai_runs drop constraint workspace_ai_runs_max_provider_microdollars_check;
alter table public.workspace_ai_runs add constraint workspace_ai_runs_max_provider_microdollars_check check (
  (max_provider_microdollars is not null and max_provider_microdollars>0)
  or (max_provider_microdollars is null and task='managed_evaluation'
    and target->>'mode' in ('synthetic_one_test_exception','synthetic_documented_create_once','synthetic_documented_qualification_once','synthetic_cancellation_requalification_once')) is true
);
alter table public.workspace_ai_runs add constraint workspace_ai_runs_documented_cancellation_check check (
  (target->>'mode' is distinct from 'synthetic_cancellation_requalification_once') or (
    task='managed_evaluation' and max_provider_microdollars is null and max_credits=0
    and provider_cost_state='unconfirmed' and charged_credits is null and settled_at is null
    and target->'maximumExposureMicrodollars'='null'::jsonb and target->'boundEvidence'='null'::jsonb
    and target->'unknownExpenseAccepted'='true'::jsonb and target->'sessionSpendThresholdCents'='null'::jsonb
    and target->'absentSessionThresholdAccepted'='true'::jsonb and not target ? 'diagnostic' and not target ? 'retainedPair'
    and target->>'evaluationId'=id::text and target->>'organizationId'=org_id::text and target->>'actorId'=actor_id::text
    and nullif(trim(target->>'approvalReference'),'') is not null and nullif(trim(target->>'providerProjectId'),'') is not null
    and usage->'managed'->'retainedExposureMicrodollars'='null'::jsonb
    and target->'limits'='{"maximumCreates":1,"maximumUserInputs":0,"maximumFunctionOutputs":0,"maximumCancels":1,"maximumEventStreams":1,"maximumRootLists":1,"maximumSessionGets":0,"maximumHistoryGets":0,"maximumUsageGetsPerTurn":6,"maximumHttpRequests":10,"maximumAdmittedTurns":1,"maximumDeletes":0,"maximumPaginationRequests":0,"requestTimeoutMs":15000,"turnDeadlineMs":120000,"evaluationDeadlineMs":180000,"retries":0}'::jsonb
    and jsonb_typeof(target->'retainedRuns')='object'
    and (target->'retainedRuns')-array['original','diagnostic','documentedCreate','fullQualification','acceptedAggregateUnknownExposure','acceptedPotentialConcurrentExpense']='{}'::jsonb
    and target->'retainedRuns'->'acceptedAggregateUnknownExposure'='true'::jsonb
    and target->'retainedRuns'->'acceptedPotentialConcurrentExpense'='true'::jsonb
    and jsonb_typeof(target->'retainedRuns'->'original')='object' and (target->'retainedRuns'->'original')-array['wholeRowSha256','runId','authorizationId','configurationHash']='{}'::jsonb
    and target->'retainedRuns'->'original'->>'wholeRowSha256' ~ '^[a-f0-9]{64}$'
    and nullif(trim(target->'retainedRuns'->'original'->>'runId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'original'->>'authorizationId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'original'->>'configurationHash'),'') is not null
    and target->'retainedRuns'->'original'->>'runId'<>id::text and target->'retainedRuns'->'original'->>'authorizationId'<>target->>'authorizationId'
    and jsonb_typeof(target->'retainedRuns'->'diagnostic')='object' and (target->'retainedRuns'->'diagnostic')-array['wholeRowSha256','runId','authorizationId','configurationHash']='{}'::jsonb
    and target->'retainedRuns'->'diagnostic'->>'wholeRowSha256' ~ '^[a-f0-9]{64}$'
    and nullif(trim(target->'retainedRuns'->'diagnostic'->>'runId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'diagnostic'->>'authorizationId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'diagnostic'->>'configurationHash'),'') is not null
    and target->'retainedRuns'->'diagnostic'->>'runId'<>id::text and target->'retainedRuns'->'diagnostic'->>'authorizationId'<>target->>'authorizationId'
    and jsonb_typeof(target->'retainedRuns'->'documentedCreate')='object' and (target->'retainedRuns'->'documentedCreate')-array['wholeRowSha256','runId','authorizationId','configurationHash','providerSessionId']='{}'::jsonb
    and target->'retainedRuns'->'documentedCreate'->>'wholeRowSha256' ~ '^[a-f0-9]{64}$'
    and nullif(trim(target->'retainedRuns'->'documentedCreate'->>'runId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'documentedCreate'->>'authorizationId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'documentedCreate'->>'configurationHash'),'') is not null
    and nullif(trim(target->'retainedRuns'->'documentedCreate'->>'providerSessionId'),'') is not null
    and target->'retainedRuns'->'documentedCreate'->>'runId'<>id::text and target->'retainedRuns'->'documentedCreate'->>'authorizationId'<>target->>'authorizationId'
    and jsonb_typeof(target->'retainedRuns'->'fullQualification')='object' and (target->'retainedRuns'->'fullQualification')-array['wholeRowSha256','runId','authorizationId','configurationHash','providerSessionId']='{}'::jsonb
    and target->'retainedRuns'->'fullQualification'->>'wholeRowSha256' ~ '^[a-f0-9]{64}$'
    and nullif(trim(target->'retainedRuns'->'fullQualification'->>'runId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'fullQualification'->>'authorizationId'),'') is not null
    and nullif(trim(target->'retainedRuns'->'fullQualification'->>'configurationHash'),'') is not null
    and nullif(trim(target->'retainedRuns'->'fullQualification'->>'providerSessionId'),'') is not null
    and target->'retainedRuns'->'fullQualification'->>'runId'<>id::text and target->'retainedRuns'->'fullQualification'->>'authorizationId'<>target->>'authorizationId'
    and target->'retainedRuns'->'original'->>'runId'<>target->'retainedRuns'->'diagnostic'->>'runId'
    and target->'retainedRuns'->'original'->>'authorizationId'<>target->'retainedRuns'->'diagnostic'->>'authorizationId'
    and target->'retainedRuns'->'original'->>'runId'<>target->'retainedRuns'->'documentedCreate'->>'runId'
    and target->'retainedRuns'->'original'->>'authorizationId'<>target->'retainedRuns'->'documentedCreate'->>'authorizationId'
    and target->'retainedRuns'->'diagnostic'->>'runId'<>target->'retainedRuns'->'documentedCreate'->>'runId'
    and target->'retainedRuns'->'diagnostic'->>'authorizationId'<>target->'retainedRuns'->'documentedCreate'->>'authorizationId'
    and target->'retainedRuns'->'original'->>'runId'<>target->'retainedRuns'->'fullQualification'->>'runId'
    and target->'retainedRuns'->'original'->>'authorizationId'<>target->'retainedRuns'->'fullQualification'->>'authorizationId'
    and target->'retainedRuns'->'diagnostic'->>'runId'<>target->'retainedRuns'->'fullQualification'->>'runId'
    and target->'retainedRuns'->'diagnostic'->>'authorizationId'<>target->'retainedRuns'->'fullQualification'->>'authorizationId'
    and target->'retainedRuns'->'documentedCreate'->>'runId'<>target->'retainedRuns'->'fullQualification'->>'runId'
    and target->'retainedRuns'->'documentedCreate'->>'authorizationId'<>target->'retainedRuns'->'fullQualification'->>'authorizationId'
  ) is true
);

create or replace function public.managed_workspace_ai_accounting(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
 returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
 policy public.ai_credit_policy; run public.workspace_ai_runs; authz jsonb; state jsonb;
 attempts jsonb; attempt jsonb; tickets jsonb; ticket jsonb; observation jsonb; snapshot jsonb; functions jsonb;
 attempt_id text; observation_id text; session_id text; turn_id text; sequence_no integer;
 bound bigint; budget bigint; subtotal bigint; previous_estimate bigint; estimate bigint; observation_bound bigint:=0; retained bigint:=0;
 input_tokens bigint; cached_tokens bigint; output_tokens bigint; item jsonb; all_known boolean:=true;
 changed boolean:=false; latest_sequence integer; current_outcome text; admission_open boolean; is_exception boolean;
 diagnostic jsonb; predecessor public.workspace_ai_runs; is_diagnostic boolean:=false; prior_ok boolean:=false;
 pair jsonb; original_run public.workspace_ai_runs; diagnostic_run public.workspace_ai_runs;
 pair_role text; pair_ref jsonb; is_documented boolean:=false; pair_ok boolean:=false; is_create_only boolean:=false;
 is_qualification boolean:=false; triple jsonb; triple_ref jsonb; triple_role text; triple_ok boolean:=false;
 qualification_original public.workspace_ai_runs; qualification_diagnostic public.workspace_ai_runs; qualification_documented public.workspace_ai_runs;
 is_cancellation boolean:=false; four_ok boolean:=false; four jsonb; four_ref jsonb; four_role text;
 retained_original public.workspace_ai_runs; retained_diagnostic public.workspace_ai_runs; retained_documented public.workspace_ai_runs; retained_full public.workspace_ai_runs;
 cancellation_limits constant jsonb:='{"maximumCreates":1,"maximumUserInputs":0,"maximumFunctionOutputs":0,"maximumCancels":1,"maximumEventStreams":1,"maximumRootLists":1,"maximumSessionGets":0,"maximumHistoryGets":0,"maximumUsageGetsPerTurn":6,"maximumHttpRequests":10,"maximumAdmittedTurns":1,"maximumDeletes":0,"maximumPaginationRequests":0,"requestTimeoutMs":15000,"turnDeadlineMs":120000,"evaluationDeadlineMs":180000,"retries":0}'::jsonb;
 read_kind text; read_limit integer; read_tickets jsonb; qualification_limits constant jsonb:='{"maximumCreates":1,"maximumUserInputs":2,"maximumFunctionOutputs":1,"maximumCancels":1,"maximumEventStreams":4,"maximumRootLists":3,"maximumSessionGets":6,"maximumHistoryGets":5,"maximumUsageGetsPerTurn":6,"maximumHttpRequests":41,"maximumAdmittedTurns":3,"maximumDeletes":0,"maximumPaginationRequests":0,"requestTimeoutMs":15000,"turnDeadlineMs":120000,"evaluationDeadlineMs":360000,"retries":0}'::jsonb;
begin
 if p_id is null or p_org_id is null or p_actor_id is null or p_action is null
   or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>12000 then
   raise exception 'Invalid managed accounting request' using errcode='22023'; end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed accounting actor denied' using errcode='42501'; end if;
 -- Stop/correlation/expense repair survive revocation but never disclose run
 -- content. Root-usage tickets remain expense-only. Diagnostic session metadata
 -- tickets below independently require current read authority and no root ID.
 if p_action not in ('cancel','read_stop','bind','retrieve','observe','transport') then
   if not public.can_use_workspace_ai(p_org_id,p_actor_id) then
     raise exception 'Managed accounting access denied' using errcode='42501'; end if;
   perform public.guard_uploaded_document_organization(p_org_id);
 end if;
 -- Same serialization point and lock order as wallet/service-spend accounting.
 select * into policy from public.ai_credit_policy where id for update;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if found and (run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.task<>'managed_evaluation') then
   raise exception 'Managed operation identity conflict' using errcode='42501'; end if;
 -- Only a separately approved exact predecessor may coexist with this profile.
 -- The existing global policy lock serializes both rows; neither prior row nor
 -- its liability is ever updated here. No caller-supplied override is accepted.
 authz:=policy.managed_evaluation_authorization;
 diagnostic:=case when run.id is null then authz->'diagnostic' else run.target->'diagnostic' end;
 is_diagnostic:=case when run.id is null then coalesce(authz ? 'diagnostic',false) else run.target ? 'diagnostic' end;
 is_documented:=coalesce(case when run.id is null then authz->>'mode' else run.target->>'mode' end='synthetic_documented_create_once',false);
 is_qualification:=coalesce(case when run.id is null then authz->>'mode' else run.target->>'mode' end='synthetic_documented_qualification_once',false);
 is_cancellation:=coalesce(case when run.id is null then authz->>'mode' else run.target->>'mode' end='synthetic_cancellation_requalification_once',false);
 is_create_only:=is_diagnostic or is_documented;
 pair:=case when run.id is null then authz->'retainedPair' else run.target->'retainedPair' end;
 if is_documented then
   if is_diagnostic or jsonb_typeof(pair) is distinct from 'object'
     or pair->'acceptedAggregateUnknownExposure' is distinct from 'true'::jsonb
     or pair-array['original','diagnostic','acceptedAggregateUnknownExposure']<>'{}'::jsonb then
     raise exception 'Documented create pair authorization invalid'; end if;
   pair_ok:=true;
   foreach pair_role in array array['original','diagnostic'] loop
     pair_ref:=pair->pair_role;
     if jsonb_typeof(pair_ref) is distinct from 'object'
       or pair_ref-array['runId','authorizationId','configurationHash']<>'{}'::jsonb
       or nullif(trim(pair_ref->>'runId'),'') is null or nullif(trim(pair_ref->>'authorizationId'),'') is null
       or nullif(trim(pair_ref->>'configurationHash'),'') is null then
       raise exception 'Documented create pair reference invalid'; end if;
     select * into predecessor from public.workspace_ai_runs where id::text=pair_ref->>'runId' for update;
     pair_ok:=pair_ok and coalesce(predecessor.id<>p_id and predecessor.org_id=p_org_id and predecessor.actor_id=p_actor_id
       and predecessor.task='managed_evaluation' and predecessor.target->>'mode'='synthetic_one_test_exception'
       and predecessor.target->>'authorizationId'=pair_ref->>'authorizationId'
       and predecessor.target->>'authorizationId'<>coalesce(run.target->>'authorizationId',authz->>'id')
       and predecessor.request_hash=pair_ref->>'configurationHash'
       and predecessor.target->>'providerProjectId'=coalesce(run.target->>'providerProjectId',authz->>'providerProjectId')
       and predecessor.tariff->>'model'='gpt-6.1-sol' and predecessor.status='reconciling'
       and predecessor.provider_cost_state='unconfirmed' and predecessor.max_provider_microdollars is null
       and predecessor.settled_at is null and predecessor.charged_credits is null and predecessor.max_credits=0
       and predecessor.provider_response_id is null
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts'))=1
       and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'attempts') e where e.value->>'kind' is distinct from 'start')
       and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'functions')),false);
     if pair_role='original' then original_run:=predecessor; else diagnostic_run:=predecessor; end if;
   end loop;
   pair_ok:=pair_ok and coalesce(original_run.id<>diagnostic_run.id
     and original_run.target->>'authorizationId'<>diagnostic_run.target->>'authorizationId'
     and not original_run.target ? 'diagnostic'
     and diagnostic_run.target->'diagnostic'=jsonb_build_object('purpose','create_only',
       'retainedRunId',original_run.id::text,'retainedAuthorizationId',original_run.target->>'authorizationId',
       'retainedConfigurationHash',original_run.request_hash,'acceptedConcurrentUnknownExposure',true)
     -- Once ever, including rows later disposed of through a separately authorized process.
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id
       and r.target->>'mode'='synthetic_documented_create_once'
       and (r.target->'retainedPair'->'original'->>'runId'=original_run.id::text
         or r.target->'retainedPair'->'diagnostic'->>'runId'=diagnostic_run.id::text))
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id and r.id not in (original_run.id,diagnostic_run.id)
       and (r.settled_at is null or r.provider_cost_state='unconfirmed')),false);
 elsif pair is not null then
   raise exception 'Retained pair requires documented create mode';
 end if;
 -- Qualification is a fresh fixed three-turn operation. Never upgrade the
 -- prior create-only row or erase its stop, authorization, receipts or liability.
 triple:=case when run.id is null then authz->'retainedRuns' else run.target->'retainedRuns' end;
 if is_qualification then
   if is_diagnostic or jsonb_typeof(triple) is distinct from 'object'
     or triple-array['original','diagnostic','documentedCreate','acceptedAggregateUnknownExposure','acceptedPotentialConcurrentExpense']<>'{}'::jsonb
     or triple->'acceptedAggregateUnknownExposure' is distinct from 'true'::jsonb
     or triple->'acceptedPotentialConcurrentExpense' is distinct from 'true'::jsonb then
     raise exception 'Qualification retained authorization invalid'; end if;
   triple_ok:=true;
   foreach triple_role in array array['original','diagnostic','documentedCreate'] loop
     triple_ref:=triple->triple_role;
     if jsonb_typeof(triple_ref) is distinct from 'object'
       or (triple_ref-case when triple_role='documentedCreate' then array['runId','authorizationId','configurationHash','providerSessionId']
         else array['runId','authorizationId','configurationHash'] end)<>'{}'::jsonb
       or nullif(trim(triple_ref->>'runId'),'') is null or nullif(trim(triple_ref->>'authorizationId'),'') is null
       or nullif(trim(triple_ref->>'configurationHash'),'') is null
       or (triple_role='documentedCreate' and nullif(trim(triple_ref->>'providerSessionId'),'') is null) then
       raise exception 'Qualification retained reference invalid'; end if;
     select * into predecessor from public.workspace_ai_runs where id::text=triple_ref->>'runId' for update;
     triple_ok:=triple_ok and coalesce(predecessor.id<>p_id and predecessor.org_id=p_org_id and predecessor.actor_id=p_actor_id
       and predecessor.task='managed_evaluation'
       and predecessor.target->>'mode'=case when triple_role='documentedCreate' then 'synthetic_documented_create_once' else 'synthetic_one_test_exception' end
       and predecessor.target->>'authorizationId'=triple_ref->>'authorizationId'
       and predecessor.target->>'authorizationId'<>coalesce(run.target->>'authorizationId',authz->>'id')
       and predecessor.request_hash=triple_ref->>'configurationHash'
       and predecessor.target->>'providerProjectId'=coalesce(run.target->>'providerProjectId',authz->>'providerProjectId')
       and predecessor.tariff->>'model'='gpt-6.1-sol' and predecessor.status='reconciling'
       and predecessor.provider_cost_state='unconfirmed' and predecessor.max_provider_microdollars is null
       and predecessor.settled_at is null and predecessor.charged_credits is null and predecessor.max_credits=0
       and case when triple_role='documentedCreate' then predecessor.provider_response_id=triple_ref->>'providerSessionId'
         and predecessor.cancel_requested_at is not null else predecessor.provider_response_id is null end
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts'))=1
       and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'attempts') e where e.value->>'kind' is distinct from 'start')
       and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'functions')),false);
     if triple_role='original' then qualification_original:=predecessor;
     elsif triple_role='diagnostic' then qualification_diagnostic:=predecessor;
     else qualification_documented:=predecessor; end if;
   end loop;
   triple_ok:=triple_ok and coalesce(qualification_original.id<>qualification_diagnostic.id
     and qualification_original.id<>qualification_documented.id and qualification_diagnostic.id<>qualification_documented.id
     and qualification_original.target->>'authorizationId'<>qualification_diagnostic.target->>'authorizationId'
     and qualification_original.target->>'authorizationId'<>qualification_documented.target->>'authorizationId'
     and qualification_diagnostic.target->>'authorizationId'<>qualification_documented.target->>'authorizationId'
     and not qualification_original.target ? 'diagnostic'
     and qualification_diagnostic.target->'diagnostic'=jsonb_build_object('purpose','create_only',
       'retainedRunId',qualification_original.id::text,'retainedAuthorizationId',qualification_original.target->>'authorizationId',
       'retainedConfigurationHash',qualification_original.request_hash,'acceptedConcurrentUnknownExposure',true)
     and qualification_documented.target->'retainedPair'=jsonb_build_object('original',triple->'original','diagnostic',triple->'diagnostic',
       'acceptedAggregateUnknownExposure',true)
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id
       and r.target->>'mode'='synthetic_documented_qualification_once'
       and r.target->'retainedRuns'->'documentedCreate'->>'runId'=qualification_documented.id::text)
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id
       and r.id not in (qualification_original.id,qualification_diagnostic.id,qualification_documented.id)
       and (r.settled_at is null or r.provider_cost_state='unconfirmed')),false);
 elsif triple is not null and not is_cancellation then
   raise exception 'Retained triple requires qualification mode';
 end if;
 -- Four immutable, exact UTC PostgreSQL row snapshots. A new cancellation
 -- candidate can never serve as a predecessor or renew a consumed approval.
 four:=case when run.id is null then authz->'retainedRuns' else run.target->'retainedRuns' end;
 if is_cancellation then
   if is_diagnostic or jsonb_typeof(four) is distinct from 'object'
     or four-array['original','diagnostic','documentedCreate','fullQualification','acceptedAggregateUnknownExposure','acceptedPotentialConcurrentExpense']<>'{}'::jsonb
     or four->'acceptedAggregateUnknownExposure' is distinct from 'true'::jsonb
     or four->'acceptedPotentialConcurrentExpense' is distinct from 'true'::jsonb then
     raise exception 'Cancellation retained authorization invalid'; end if;
   four_ok:=true;
   foreach four_role in array array['original','diagnostic','documentedCreate','fullQualification'] loop
     four_ref:=four->four_role;
     if jsonb_typeof(four_ref) is distinct from 'object'
       or (four_ref-case when four_role in ('documentedCreate','fullQualification') then array['runId','authorizationId','configurationHash','providerSessionId','wholeRowSha256']
         else array['runId','authorizationId','configurationHash','wholeRowSha256'] end)<>'{}'::jsonb
       or nullif(trim(four_ref->>'runId'),'') is null or nullif(trim(four_ref->>'authorizationId'),'') is null
       or nullif(trim(four_ref->>'configurationHash'),'') is null
       or coalesce(four_ref->>'wholeRowSha256','') !~ '^[a-f0-9]{64}$'
       or (four_role in ('documentedCreate','fullQualification') and nullif(trim(four_ref->>'providerSessionId'),'') is null) then
       raise exception 'Cancellation retained reference invalid'; end if;
     select * into predecessor from public.workspace_ai_runs where id::text=four_ref->>'runId' for update;
     four_ok:=four_ok and coalesce(predecessor.id<>p_id and predecessor.org_id=p_org_id and predecessor.actor_id=p_actor_id
       and predecessor.task='managed_evaluation'
       and predecessor.target->>'mode'=case four_role when 'fullQualification' then 'synthetic_documented_qualification_once'
         when 'documentedCreate' then 'synthetic_documented_create_once' else 'synthetic_one_test_exception' end
       and predecessor.target->>'authorizationId'=four_ref->>'authorizationId'
       and predecessor.target->>'authorizationId'<>coalesce(run.target->>'authorizationId',authz->>'id')
       and predecessor.request_hash=four_ref->>'configurationHash'
       and encode(sha256(convert_to(to_jsonb(predecessor)::text,'UTF8')),'hex')=four_ref->>'wholeRowSha256'
       and predecessor.target->>'providerProjectId'=coalesce(run.target->>'providerProjectId',authz->>'providerProjectId')
       and predecessor.tariff->>'model'='gpt-6.1-sol' and predecessor.status='reconciling'
       and predecessor.provider_cost_state='unconfirmed' and predecessor.max_provider_microdollars is null
       and predecessor.settled_at is null and predecessor.charged_credits is null and predecessor.max_credits=0
       and case when four_role in ('documentedCreate','fullQualification') then predecessor.provider_response_id=four_ref->>'providerSessionId'
         and predecessor.cancel_requested_at is not null else predecessor.provider_response_id is null end
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts') e where e.value->>'kind'='start')=1
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts'))=case when four_role='fullQualification' then 3 else 1 end
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts') e where e.value->>'kind'='continue')=case when four_role='fullQualification' then 2 else 0 end
       and (select count(*) from jsonb_each(predecessor.usage->'managed'->'functions'))=case when four_role='fullQualification' then 1 else 0 end,false);
     case four_role when 'original' then retained_original:=predecessor; when 'diagnostic' then retained_diagnostic:=predecessor;
       when 'documentedCreate' then retained_documented:=predecessor; else retained_full:=predecessor; end case;
   end loop;
   four_ok:=four_ok and coalesce(
     (select count(distinct value->>'runId')=4 and count(distinct value->>'authorizationId')=4
       from jsonb_each(four-array['acceptedAggregateUnknownExposure','acceptedPotentialConcurrentExpense']))
     and not retained_original.target ? 'diagnostic'
     and retained_diagnostic.target->'diagnostic'=jsonb_build_object('purpose','create_only','retainedRunId',retained_original.id::text,
       'retainedAuthorizationId',retained_original.target->>'authorizationId','retainedConfigurationHash',retained_original.request_hash,'acceptedConcurrentUnknownExposure',true)
     and retained_documented.target->'retainedPair'=jsonb_build_object('original',(four->'original')-'wholeRowSha256',
       'diagnostic',(four->'diagnostic')-'wholeRowSha256','acceptedAggregateUnknownExposure',true)
     and retained_full.target->'retainedRuns'=jsonb_build_object('original',(four->'original')-'wholeRowSha256',
       'diagnostic',(four->'diagnostic')-'wholeRowSha256','documentedCreate',(four->'documentedCreate')-'wholeRowSha256',
       'acceptedAggregateUnknownExposure',true,'acceptedPotentialConcurrentExpense',true)
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id and r.target->>'mode'='synthetic_cancellation_requalification_once'
       and r.target->'retainedRuns'->'fullQualification'->>'runId'=retained_full.id::text)
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id
       and r.id not in (retained_original.id,retained_diagnostic.id,retained_documented.id,retained_full.id)
       and (r.settled_at is null or r.provider_cost_state='unconfirmed')),false);
 end if;
 if is_diagnostic then
   if jsonb_typeof(diagnostic) is distinct from 'object' or diagnostic->>'purpose' is distinct from 'create_only'
     or diagnostic->'acceptedConcurrentUnknownExposure' is distinct from 'true'::jsonb
     or diagnostic-array['purpose','retainedRunId','retainedAuthorizationId','retainedConfigurationHash','acceptedConcurrentUnknownExposure']<>'{}'::jsonb
     or nullif(trim(diagnostic->>'retainedRunId'),'') is null
     or nullif(trim(diagnostic->>'retainedAuthorizationId'),'') is null
     or nullif(trim(diagnostic->>'retainedConfigurationHash'),'') is null then
     raise exception 'Diagnostic predecessor authorization invalid'; end if;
   select * into predecessor from public.workspace_ai_runs where id::text=diagnostic->>'retainedRunId' for update;
   prior_ok:=coalesce(predecessor.id<>p_id and predecessor.org_id=p_org_id and predecessor.actor_id=p_actor_id
     and predecessor.task='managed_evaluation' and predecessor.target->>'mode'='synthetic_one_test_exception'
     and not predecessor.target ? 'diagnostic'
     and predecessor.target->>'authorizationId'=diagnostic->>'retainedAuthorizationId'
     and predecessor.target->>'authorizationId'<>coalesce(run.target->>'authorizationId',authz->>'id')
     and predecessor.request_hash=diagnostic->>'retainedConfigurationHash'
     and predecessor.target->>'providerProjectId'=coalesce(run.target->>'providerProjectId',authz->>'providerProjectId')
     and predecessor.tariff->>'model'='gpt-6.1-sol' and predecessor.status='reconciling'
     and predecessor.provider_cost_state='unconfirmed' and predecessor.max_provider_microdollars is null
     and predecessor.settled_at is null and predecessor.charged_credits is null and predecessor.max_credits=0
     and predecessor.provider_response_id is null
     and (select count(*) from jsonb_each(predecessor.usage->'managed'->'attempts'))=1
     and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'attempts') e where e.value->>'kind' is distinct from 'start')
     and not exists(select 1 from jsonb_each(predecessor.usage->'managed'->'functions'))
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id
       and r.target->'diagnostic'->>'retainedRunId'=predecessor.id::text)
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>p_id and r.id<>predecessor.id
       and (r.settled_at is null or r.provider_cost_state='unconfirmed')),false);
 end if;
 if p_action='reserve' then
   if not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'AI access denied' using errcode='42501'; end if;
   if run.id is not null then
     if run.request_hash is distinct from p_payload->>'configurationHash' or run.tariff is distinct from p_payload->'tariff'
       or run.target->'scope' is distinct from p_payload->'scope' then
       raise exception 'Managed reservation identity conflict'; end if;
     return jsonb_build_object('created',false,'dispatch',false,'run',to_jsonb(run));
   end if;
   authz:=policy.managed_evaluation_authorization;
   is_exception:=coalesce(authz->>'mode' in ('synthetic_one_test_exception','synthetic_documented_create_once','synthetic_documented_qualification_once','synthetic_cancellation_requalification_once'),false);
   if authz is null or authz->>'configurationHash' is distinct from p_payload->>'configurationHash'
     or authz->>'model' is distinct from 'gpt-6.1-sol'
     or authz->'accountQualified' is distinct from 'true'::jsonb or authz->'processingQualified' is distinct from 'true'::jsonb
     or nullif(trim(authz->>'id'),'') is null or authz->>'deadlineAt' is null
     or (authz ? 'mode' and authz->>'mode' is distinct from 'proven_bound' and not is_exception) then
     raise exception 'Managed evaluation not authorized or bounded'; end if;
   if is_cancellation and (not four_ok or authz->'limits' is distinct from cancellation_limits
     or authz->>'configurationHash' is distinct from '6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93'
     or authz->'scope'->>'configurationVersion' is distinct from 'm1a-cancellation-requalification-v1') then
     raise exception 'Cancellation retained conflict, configuration or limits'; end if;
   if is_qualification and (not triple_ok or authz->'limits' is distinct from qualification_limits) then
     raise exception 'Qualification retained conflict or limits'; end if;
   if is_documented and not pair_ok then raise exception 'Documented create pair conflict or backlog'; end if;
   if is_diagnostic and (not is_exception or not prior_ok) then raise exception 'Diagnostic predecessor conflict or backlog'; end if;
   if is_exception then
     if authz->'unknownExpenseAccepted' is distinct from 'true'::jsonb
       or nullif(trim(authz->>'approvalReference'),'') is null or length(authz->>'approvalReference')>200
       or authz->>'providerProjectId' is null or authz->>'providerProjectId' !~ '^proj_[A-Za-z0-9_-]{1,190}$'
       or authz->>'evaluationId' is distinct from p_id::text or authz->>'organizationId' is distinct from p_org_id::text
       or authz->>'actorId' is distinct from p_actor_id::text
       or authz->'maximumExposureMicrodollars' is distinct from 'null'::jsonb
       or authz->'boundEvidence' is distinct from 'null'::jsonb
       or (case when is_documented or is_qualification or is_cancellation then authz->'sessionSpendThresholdCents' is distinct from 'null'::jsonb
         or authz->'absentSessionThresholdAccepted' is distinct from 'true'::jsonb
         else authz->'sessionSpendThresholdCents' is distinct from '100'::jsonb end) then
       raise exception 'Managed exception identity or risk acceptance invalid'; end if;
     if jsonb_typeof(authz->'tariff') is distinct from 'object' or authz->'tariff' is distinct from p_payload->'tariff' then
       raise exception 'Managed exception tariff conflict'; end if;
   elsif nullif(trim(authz->>'boundEvidence'),'') is null
     or authz->>'maximumExposureMicrodollars' is null or authz->>'authorizedMicrodollars' is null then
     raise exception 'Managed evaluation not authorized or bounded';
   end if;
   if jsonb_typeof(p_payload->'scope') is distinct from 'object' or authz->'scope' is distinct from p_payload->'scope'
     or ((p_payload->'scope')-array['conversationId','configurationVersion','accessRevision'])<>'{}'::jsonb then
     raise exception 'Managed scope identity conflict'; end if;
   foreach attempt_id in array array['conversationId','configurationVersion','accessRevision'] loop
     if nullif(trim(p_payload->'scope'->>attempt_id),'') is null or length(p_payload->'scope'->>attempt_id)>200 then
       raise exception 'Invalid managed scope'; end if;
   end loop;
   if clock_timestamp()>=(authz->>'deadlineAt')::timestamptz
     or (authz->>'deadlineAt')::timestamptz>clock_timestamp()+(case when is_cancellation then interval '180 seconds' else interval '360 seconds' end) then
     raise exception 'Managed evaluation authorization exhausted'; end if;
   if not policy.enabled or ((public.workspace_ai_provider_exposure(null) is null
     or public.workspace_ai_provider_exposure(p_org_id) is null) and not ((is_diagnostic and prior_ok) or (is_documented and pair_ok) or (is_qualification and triple_ok) or (is_cancellation and four_ok))) then
     raise exception 'Managed evaluation exposure exhausted'; end if;
   if not is_exception then
     bound:=(authz->>'maximumExposureMicrodollars')::bigint; budget:=(authz->>'authorizedMicrodollars')::bigint;
     if bound<=0 or bound>2147483647 or budget<bound then raise exception 'Managed evaluation authorization exhausted'; end if;
     if policy.org_daily_provider_microdollars is null or bound>policy.max_run_microdollars
       or public.workspace_ai_provider_exposure(null)+bound>least(policy.daily_provider_microdollars,budget)
       or public.workspace_ai_provider_exposure(p_org_id)+bound>policy.org_daily_provider_microdollars then
       raise exception 'Managed evaluation exposure exhausted'; end if;
   end if;
   if exists(select 1 from public.workspace_ai_runs where (settled_at is null or provider_cost_state='unconfirmed')
       and (not is_diagnostic or id<>predecessor.id)
       and (not is_documented or id not in (original_run.id,diagnostic_run.id))
       and (not is_qualification or id not in (qualification_original.id,qualification_diagnostic.id,qualification_documented.id))
       and (not is_cancellation or id not in (retained_original.id,retained_diagnostic.id,retained_documented.id,retained_full.id)))
     or exists(select 1 from public.workspace_ai_runs where task='managed_evaluation' and target->>'authorizationId'=authz->>'id') then
     raise exception 'Managed evaluation concurrency or reconciliation backlog'; end if;
   if jsonb_typeof(p_payload->'tariff') is distinct from 'object'
     or p_payload->'tariff'->>'model' is distinct from authz->>'model'
     or nullif(trim(p_payload->'tariff'->>'version'),'') is null then raise exception 'Managed tariff identity conflict'; end if;
   foreach attempt_id in array array['inputMicrodollarsPerMillion','cachedMicrodollarsPerMillion','outputMicrodollarsPerMillion'] loop
     if jsonb_typeof(p_payload->'tariff'->attempt_id) is distinct from 'number'
       or (p_payload->'tariff'->>attempt_id)::numeric<0
       or (p_payload->'tariff'->>attempt_id)::numeric<>trunc((p_payload->'tariff'->>attempt_id)::numeric) then
       raise exception 'Invalid managed tariff'; end if;
   end loop;
   insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,
     max_provider_microdollars,status,provider_microdollars,provider_cost_state,usage)
   values(p_id,p_org_id,p_actor_id,p_payload->>'configurationHash','managed_evaluation',
     jsonb_build_object('authorizationId',authz->>'id','deadlineAt',authz->>'deadlineAt','boundEvidence',authz->>'boundEvidence','scope',p_payload->'scope')
       ||case when is_exception then jsonb_build_object('mode',authz->>'mode','evaluationId',p_id,'organizationId',p_org_id,'actorId',p_actor_id,
         'approvalReference',authz->>'approvalReference','providerProjectId',authz->>'providerProjectId','maximumExposureMicrodollars',null,
         'unknownExpenseAccepted',true,'sessionSpendThresholdCents',case when is_documented or is_qualification or is_cancellation then null else 100 end) else '{}'::jsonb end
       ||case when is_documented then jsonb_build_object('absentSessionThresholdAccepted',true,'retainedPair',pair) else '{}'::jsonb end
       ||case when is_qualification then jsonb_build_object('absentSessionThresholdAccepted',true,'retainedRuns',triple,'limits',qualification_limits) else '{}'::jsonb end
       ||case when is_cancellation then jsonb_build_object('absentSessionThresholdAccepted',true,'retainedRuns',four,'limits',cancellation_limits) else '{}'::jsonb end
       ||case when is_diagnostic then jsonb_build_object('diagnostic',diagnostic) else '{}'::jsonb end,
     'Synthetic managed evaluation',p_payload->'tariff',0,bound,'reconciling',case when is_exception then 0 else bound end,'unconfirmed',
     jsonb_build_object('managed',jsonb_build_object('attempts','{}'::jsonb,'functions','{}'::jsonb,'cancellations','{}'::jsonb,'tickets','{}'::jsonb,'nextSequence',0,
       'estimatedMicrodollars',null,'memberChargeCredits',0,'retainedExposureMicrodollars',bound,'observedHighWaterMicrodollars',0))) returning * into run;
   return jsonb_build_object('created',true,'dispatch',false,'run',to_jsonb(run));
 end if;
 if run.id is null then raise exception 'Managed operation not found'; end if;
 authz:=policy.managed_evaluation_authorization;
 is_exception:=coalesce(run.target->>'mode' in ('synthetic_one_test_exception','synthetic_documented_create_once','synthetic_documented_qualification_once','synthetic_cancellation_requalification_once'),false);
 admission_open:=coalesce(policy.enabled and public.can_use_workspace_ai(p_org_id,p_actor_id)
   and authz->>'model'='gpt-6.1-sol' and run.tariff->>'model'='gpt-6.1-sol'
   and run.cancel_requested_at is null and clock_timestamp()<(run.target->>'deadlineAt')::timestamptz
   and clock_timestamp()<(authz->>'deadlineAt')::timestamptz
   and authz->>'id'=run.target->>'authorizationId' and authz->>'configurationHash'=run.request_hash
   and (authz->'diagnostic') is not distinct from (run.target->'diagnostic')
   and authz->'scope'=run.target->'scope' and authz->'accountQualified'='true'::jsonb and authz->'processingQualified'='true'::jsonb
   and case when is_exception then
     authz->>'mode'=run.target->>'mode' and authz->'unknownExpenseAccepted'='true'::jsonb
     and authz->>'deadlineAt'=run.target->>'deadlineAt'
     and authz->>'evaluationId'=run.id::text and authz->>'organizationId'=run.org_id::text and authz->>'actorId'=run.actor_id::text
     and authz->>'approvalReference'=run.target->>'approvalReference' and authz->>'providerProjectId'=run.target->>'providerProjectId'
     and authz->'maximumExposureMicrodollars'='null'::jsonb and authz->'boundEvidence'='null'::jsonb
     and run.max_provider_microdollars is null
     and authz->'tariff'=run.tariff
     -- New profile has no session threshold. Old approvals retain their exact control.
     and case when is_cancellation then four_ok and authz->'retainedRuns'=four
       and authz->'limits'=cancellation_limits and run.target->'limits'=cancellation_limits
       and authz->'sessionSpendThresholdCents'='null'::jsonb and authz->'absentSessionThresholdAccepted'='true'::jsonb
       when is_qualification then triple_ok and authz->'retainedRuns'=triple
       and authz->'limits'=qualification_limits and run.target->'limits'=qualification_limits
       and authz->'sessionSpendThresholdCents'='null'::jsonb and authz->'absentSessionThresholdAccepted'='true'::jsonb
       when is_documented then pair_ok and authz->'retainedPair'=pair
       and authz->'sessionSpendThresholdCents'='null'::jsonb and authz->'absentSessionThresholdAccepted'='true'::jsonb
       else authz->'sessionSpendThresholdCents'='100'::jsonb and run.provider_microdollars<1000000 end
     and (not is_diagnostic or (prior_ok and authz->'diagnostic'=diagnostic))
     and not exists(select 1 from public.workspace_ai_runs r where r.id<>run.id
       and (not is_diagnostic or r.id<>predecessor.id)
       and (not is_documented or r.id not in (original_run.id,diagnostic_run.id))
       and (not is_qualification or r.id not in (qualification_original.id,qualification_diagnostic.id,qualification_documented.id))
       and (not is_cancellation or r.id not in (retained_original.id,retained_diagnostic.id,retained_documented.id,retained_full.id)) and (r.settled_at is null or r.provider_cost_state='unconfirmed'))
   else
     (not authz ? 'mode' or authz->>'mode'='proven_bound')
     and authz->>'maximumExposureMicrodollars'=run.max_provider_microdollars::text
     and run.provider_microdollars<=run.max_provider_microdollars
     and public.workspace_ai_provider_exposure(null) is not null and public.workspace_ai_provider_exposure(p_org_id) is not null
     and public.workspace_ai_provider_exposure(null)<=least(policy.daily_provider_microdollars,(authz->>'authorizedMicrodollars')::bigint)
     and public.workspace_ai_provider_exposure(p_org_id)<=policy.org_daily_provider_microdollars
   end,false);
 if p_action in ('read','read_stop') then
   return jsonb_build_object('admissionOpen',admission_open,'binding',(run.target->'scope')||jsonb_build_object('runId',run.id,'actorId',run.actor_id,'organizationId',run.org_id,
     'configurationHash',run.request_hash,'sessionId',run.provider_response_id),
     'authorization',jsonb_build_object('mode',coalesce(run.target->>'mode','proven_bound'),'id',run.target->>'authorizationId',
       'approvalReference',run.target->>'approvalReference','providerProjectId',run.target->>'providerProjectId','deadlineAt',run.target->>'deadlineAt')
       ||case when is_diagnostic then jsonb_build_object('diagnostic',diagnostic) else '{}'::jsonb end
       ||case when is_documented then jsonb_build_object('sessionSpendThresholdCents',null,'absentSessionThresholdAccepted',true,'retainedPair',pair) else '{}'::jsonb end
       ||case when is_qualification then jsonb_build_object('sessionSpendThresholdCents',null,'absentSessionThresholdAccepted',true,'retainedRuns',triple,'limits',qualification_limits) else '{}'::jsonb end
       ||case when is_cancellation then jsonb_build_object('sessionSpendThresholdCents',null,'absentSessionThresholdAccepted',true,'retainedRuns',four,'limits',cancellation_limits) else '{}'::jsonb end,
     'attempts',coalesce((select jsonb_agg(jsonb_build_object('attemptId',e.key,'kind',e.value->>'kind','payloadHash',e.value->>'payloadHash',
       'startedAt',e.value->>'startedAt','turnId',e.value->>'turnId','outcome',e.value->>'outcome') order by e.key)
       from jsonb_each(run.usage->'managed'->'attempts') e),'[]'::jsonb));
 end if;
 state:=run.usage->'managed'; attempts:=state->'attempts'; tickets:=state->'tickets'; functions:=state->'functions';
 if p_action='cancel' then
   attempt_id:=p_payload->>'attemptId';
   if attempt_id is not null then
     if (is_create_only or is_qualification or is_cancellation) and run.provider_response_id is null then raise exception 'Diagnostic cancellation requires saved session'; end if;
     if attempt_id !~ '^[a-zA-Z0-9_-]{1,100}$' or attempts ? attempt_id or functions ? attempt_id then raise exception 'Managed cancellation identity conflict'; end if;
     if not (state->'cancellations' ? attempt_id) then
       if (select count(*) from jsonb_object_keys(state->'cancellations'))>=(case when is_create_only or is_qualification or is_cancellation then 1 else 3 end) then raise exception 'Managed cancellation observation limit'; end if;
       state:=jsonb_set(state,array['cancellations',attempt_id],jsonb_build_object('kind','cancel'));
       changed:=run.provider_response_id is not null;
     end if;
   end if;
   update public.workspace_ai_runs set cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()),usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('dispatch',changed,'retainExposure',true);
 end if;
 -- Fixed full-qualification read budget. A ticket is consumed before GET/SSE;
 -- failed/lost fetches never refund it. Usage tickets remain separate below.
 if p_action='read_claim' then
   if not (is_qualification or is_cancellation) then raise exception 'Read budget requires qualification'; end if;
   if not coalesce(policy.enabled and authz->>'mode'=run.target->>'mode'
     and authz->>'id'=run.target->>'authorizationId' and authz->>'evaluationId'=run.id::text
     and authz->>'organizationId'=run.org_id::text and authz->>'actorId'=run.actor_id::text
     and authz->>'configurationHash'=run.request_hash and authz->'scope'=run.target->'scope'
     and authz->>'providerProjectId'=run.target->>'providerProjectId' and authz->>'approvalReference'=run.target->>'approvalReference'
     and authz->>'deadlineAt'=run.target->>'deadlineAt' and authz->'limits'=case when is_cancellation then cancellation_limits else qualification_limits end
     and authz->'retainedRuns'=case when is_cancellation then four else triple end and authz->'tariff'=run.tariff and authz->>'model'='gpt-6.1-sol'
     and authz->'accountQualified'='true'::jsonb and authz->'processingQualified'='true'::jsonb
     and authz->'unknownExpenseAccepted'='true'::jsonb and authz->'absentSessionThresholdAccepted'='true'::jsonb
     and authz->'sessionSpendThresholdCents'='null'::jsonb and authz->'maximumExposureMicrodollars'='null'::jsonb
     and authz->'boundEvidence'='null'::jsonb,false) then raise exception 'Qualification read authorization closed'; end if;
   read_kind:=p_payload->>'kind'; observation_id:=p_payload->>'observationId'; session_id:=p_payload->>'sessionId';
   if read_kind is null or read_kind not in ('events','root_list','session','history')
     or (p_payload-array['kind','sessionId','observationId'])<>'{}'::jsonb
     or observation_id is null or observation_id !~ '^[a-zA-Z0-9_-]{1,100}$'
     or session_id is null or run.provider_response_id is distinct from session_id then
     raise exception 'Qualification read identity conflict'; end if;
   if clock_timestamp()>=(run.target->>'deadlineAt')::timestamptz then raise exception 'Qualification read window closed'; end if;
   read_tickets:=coalesce(state->'readTickets','{}'::jsonb); ticket:=read_tickets->observation_id;
   if ticket is not null then
     if ticket->>'kind' is distinct from read_kind or ticket->>'sessionId' is distinct from session_id then
       raise exception 'Qualification read replay conflict'; end if;
     return jsonb_build_object('retrieve',false,'sequence',ticket->'sequence','retainExposure',true);
   end if;
   read_limit:=case when is_cancellation then case when read_kind in ('events','root_list') then 1 else 0 end
     else case read_kind when 'events' then 4 when 'root_list' then 3 when 'session' then 6 when 'history' then 5 end end;
   if (select count(*) from jsonb_each(read_tickets) t where t.value->>'kind'=read_kind)>=read_limit then
     return jsonb_build_object('retrieve',false,'reviewRequired',true,'retainExposure',true); end if;
   sequence_no:=(select count(*) from jsonb_object_keys(read_tickets))+1;
   ticket:=jsonb_build_object('kind',read_kind,'sessionId',session_id,'sequence',sequence_no,'startedAt',clock_timestamp());
   read_tickets:=jsonb_set(read_tickets,array[observation_id],ticket);
   state:=jsonb_set(state,array['readTickets'],read_tickets);
   update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('retrieve',true,'sequence',sequence_no,'retainExposure',true);
 end if;
 attempt_id:=p_payload->>'attemptId';
 if attempt_id is null or attempt_id !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'Invalid managed attempt identity'; end if;
 attempt:=attempts->attempt_id;
 if p_action='claim' then
   if p_payload->>'kind' is null or p_payload->>'kind' not in ('start','continue','function')
     or p_payload->>'payloadHash' is null or p_payload->>'payloadHash' !~ '^[a-f0-9]{64}$' then
     raise exception 'Managed dispatch identity required'; end if;
   if is_cancellation and p_payload->>'payloadHash' is distinct from run.request_hash then raise exception 'Cancellation request hash conflict'; end if;
   if (is_create_only or is_cancellation) and p_payload->>'kind'<>'start' then raise exception 'Diagnostic permits initial create only'; end if;
   if attempt is not null or functions ? attempt_id then
     item:=coalesce(attempt,functions->attempt_id);
     if item->>'payloadHash' is distinct from p_payload->>'payloadHash' or item->>'kind' is distinct from p_payload->>'kind' then
       raise exception 'Managed dispatch identity conflict'; end if;
     if p_payload->>'kind'='function' and (item->>'sessionId' is distinct from p_payload->>'sessionId'
       or item->>'turnId' is distinct from p_payload->>'turnId' or item->>'callId' is distinct from p_payload->>'callId') then
       raise exception 'Managed function correlation conflict'; end if;
     return jsonb_build_object('dispatch',false,'run',to_jsonb(run));
   end if;
   if not admission_open then raise exception 'Managed admission closed'; end if;
   if p_payload->>'kind'='function' then
     if (select count(*) from jsonb_object_keys(functions))>=(case when is_qualification then 1 else 3 end)
       or (select count(*) from jsonb_each(attempts) e where e.value->>'outcome'='running' and e.value->>'turnId' is not null)<>1
       or run.provider_response_id is null then raise exception 'Managed function limit or active turn'; end if;
     if p_payload->>'sessionId' is distinct from run.provider_response_id or nullif(p_payload->>'callId','') is null
       or length(p_payload->>'callId')>200 or not exists(select 1 from jsonb_each(attempts) e where e.value->>'outcome'='running' and e.value->>'turnId'=p_payload->>'turnId')
       or exists(select 1 from jsonb_each(functions) e where e.value->>'callId'=p_payload->>'callId' and e.value->>'turnId'=p_payload->>'turnId') then
       raise exception 'Managed function correlation conflict'; end if;
     state:=jsonb_set(state,array['functions',attempt_id],jsonb_build_object('kind','function','payloadHash',p_payload->>'payloadHash',
       'sessionId',p_payload->>'sessionId','turnId',p_payload->>'turnId','callId',p_payload->>'callId'));
     update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id returning * into run;
     return jsonb_build_object('dispatch',true,'run',to_jsonb(run));
   end if;
   if (select count(*) from jsonb_object_keys(attempts))>=(case when is_create_only or is_cancellation then 1 else 3 end)
     or exists(select 1 from jsonb_each(attempts) e where e.value->>'outcome' in ('running','failed','canceled')) then
     raise exception 'Managed attempt limit or active turn'; end if;
   if (p_payload->>'kind'='start' and attempts<>'{}'::jsonb)
     or (p_payload->>'kind'='continue' and (attempts='{}'::jsonb or run.provider_response_id is null)) then
     raise exception 'Managed session continuation required'; end if;
   attempt:=jsonb_build_object('kind',p_payload->>'kind','payloadHash',p_payload->>'payloadHash','outcome','running','turnId',null,'sequence',0,'usage',null,'estimatedMicrodollars',null,'startedAt',clock_timestamp());
   state:=jsonb_set(state,array['attempts',attempt_id],attempt);
   state:=jsonb_set(state,array['estimatedMicrodollars'],'null'::jsonb);
   update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id returning * into run;
   return jsonb_build_object('dispatch',true,'run',to_jsonb(run));
 end if;
 if p_action='transport' then
   item:=coalesce(attempt,functions->attempt_id,state->'cancellations'->attempt_id);
   if item is null or p_payload->>'state' is null or p_payload->>'state' not in ('accepted','unknown')
     or (p_payload->>'sessionId' is not null and run.provider_response_id is distinct from p_payload->>'sessionId')
     or length(coalesce(p_payload->>'requestId',''))>200 then raise exception 'Managed transport identity conflict'; end if;
   item:=item||jsonb_build_object('transport',jsonb_build_object('state',p_payload->>'state','sessionId',run.provider_response_id,
     'requestId',coalesce(p_payload->>'requestId',item->'transport'->>'requestId')));
   state:=jsonb_set(state,array[case when attempt is not null then 'attempts' when functions ? attempt_id then 'functions' else 'cancellations' end,attempt_id],item);
   update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('dispatch',false,'retainExposure',true);
 end if;
 if p_action='function_result' then
   if is_create_only or is_cancellation then raise exception 'Diagnostic forbids function results'; end if;
   if not admission_open then raise exception 'Managed admission closed'; end if;
   item:=functions->attempt_id;
   if item is null or item->>'sessionId' is distinct from p_payload->>'sessionId'
     or item->>'turnId' is distinct from p_payload->>'turnId' or item->>'callId' is distinct from p_payload->>'callId'
     or p_payload->>'output' is distinct from '{"fixture":"m1a-fixed-probe-v1","value":"synthetic-ok"}' then
     raise exception 'Managed function result identity conflict'; end if;
   if item ? 'output' and item->>'output' is distinct from p_payload->>'output' then raise exception 'Managed result replay conflict'; end if;
   state:=jsonb_set(state,array['functions',attempt_id,'output'],p_payload->'output');
   update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('output',p_payload->>'output');
 end if;
 if attempt is null then raise exception 'Managed attempt not admitted'; end if;
 session_id:=p_payload->>'sessionId'; turn_id:=p_payload->>'turnId';
 if p_action='bind' then
   if session_id is null or length(session_id) not between 1 and 200 or (turn_id is not null and length(turn_id) not between 1 and 200)
     or (run.provider_response_id is not null and run.provider_response_id<>session_id)
     or (attempt->>'turnId' is not null and turn_id is not null and attempt->>'turnId'<>turn_id)
     or exists(select 1 from jsonb_each(attempts) e where e.key<>attempt_id and e.value->>'turnId'=turn_id) then
     raise exception 'Managed provider correlation conflict'; end if;
   if turn_id is not null then state:=jsonb_set(state,array['attempts',attempt_id,'turnId'],to_jsonb(turn_id)); end if;
   update public.workspace_ai_runs set provider_response_id=session_id,usage=jsonb_build_object('managed',state) where id=p_id returning * into run;
   return jsonb_build_object('dispatch',false);
 end if;
 -- Rootless session-state GET tickets are NOT token-usage evidence. They use
 -- the same durable receipt map and never authorize a model/tool/history call.
 if p_action='retrieve' and p_payload->>'scope'='session_metadata' then
   if not is_create_only then raise exception 'Session metadata tickets require diagnostic authorization'; end if;
   if not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'Diagnostic metadata access denied' using errcode='42501'; end if;
   perform public.guard_uploaded_document_organization(p_org_id);
   if p_payload ? 'turnId' or attempt->>'kind' is distinct from 'start'
     or session_id is null or run.provider_response_id is distinct from session_id then
     raise exception 'Diagnostic metadata requires exact saved session without a root turn'; end if;
   if clock_timestamp()>=(run.target->>'deadlineAt')::timestamptz then raise exception 'Diagnostic metadata window closed'; end if;
   observation_id:=p_payload->>'observationId';
   if observation_id is null or observation_id !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'Invalid managed observation identity'; end if;
   ticket:=tickets->observation_id;
   if ticket is not null then
     if ticket->>'scope' is distinct from 'session_metadata' or ticket->>'attemptId' is distinct from attempt_id
       or ticket->>'sessionId' is distinct from session_id then raise exception 'Diagnostic metadata ticket identity conflict'; end if;
     return jsonb_build_object('retrieve',false,'sequence',ticket->'sequence','retainExposure',true);
   end if;
   if (select count(*) from jsonb_object_keys(tickets))>=2 then
     return jsonb_build_object('retrieve',false,'reviewRequired',true,'retainExposure',true); end if;
   sequence_no:=(state->>'nextSequence')::integer+1;
   ticket:=jsonb_build_object('scope','session_metadata','attemptId',attempt_id,'sessionId',session_id,'sequence',sequence_no,'startedAt',clock_timestamp());
   state:=jsonb_set(state,array['nextSequence'],to_jsonb(sequence_no));
   state:=jsonb_set(state,array['tickets',observation_id],ticket);
   update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('retrieve',true,'sequence',sequence_no,'retainExposure',true);
 end if;
 if is_create_only then raise exception 'Diagnostic forbids root usage retrieval and metadata usage promotion'; end if;
 if session_id is null or turn_id is null or run.provider_response_id is distinct from session_id or attempt->>'turnId' is distinct from turn_id then
   raise exception 'Managed provider identity conflict'; end if;
 observation_id:=p_payload->>'observationId';
 if observation_id is null or observation_id !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'Invalid managed observation identity'; end if;
 ticket:=tickets->observation_id;
 if ticket is not null and ticket->>'attemptId'<>attempt_id then raise exception 'Managed retrieval identity conflict'; end if;
 if p_action='retrieve' then
   if ticket is null then
     if (select count(*) from jsonb_each(tickets) e where e.value->>'attemptId'=attempt_id)>=6
       or (attempt->>'retrievalStartedAt' is not null and clock_timestamp()>=(attempt->>'retrievalStartedAt')::timestamptz+interval '60 seconds') then
       return jsonb_build_object('retrieve',false,'reviewRequired',true,'retainExposure',true);
     end if;
     sequence_no:=(state->>'nextSequence')::integer+1;
     ticket:=jsonb_build_object('attemptId',attempt_id,'sequence',sequence_no,'startedAt',clock_timestamp());
     state:=jsonb_set(state,array['nextSequence'],to_jsonb(sequence_no));
     state:=jsonb_set(state,array['tickets',observation_id],ticket);
     state:=jsonb_set(state,array['attempts',attempt_id,'retrievalStartedAt'],coalesce(attempt->'retrievalStartedAt',to_jsonb(clock_timestamp())));
     update public.workspace_ai_runs set usage=jsonb_build_object('managed',state) where id=p_id;
     return jsonb_build_object('retrieve',true,'sequence',sequence_no,'retainExposure',true);
   end if;
   return jsonb_build_object('retrieve',false,'sequence',ticket->'sequence','retainExposure',true);
 end if;
 if p_action<>'observe' or ticket is null then raise exception 'Managed observation lacks retrieval ticket'; end if;
 observation:=p_payload->'observation';
 if jsonb_typeof(observation) is distinct from 'object' or observation->>'provider' is distinct from 'openai'
   or observation->>'scope' is distinct from 'root_turn' or observation->>'model' is distinct from run.tariff->>'model'
   or observation->>'tariffVersion' is distinct from run.tariff->>'version'
   or observation->>'outcome' is null or observation->>'outcome' not in ('running','succeeded','failed','canceled')
   or observation->>'retrievedAt' is null then raise exception 'Managed observation identity conflict'; end if;
 if (observation->>'retrievedAt')::timestamptz<(ticket->>'startedAt')::timestamptz
   or (observation->>'retrievedAt')::timestamptz>clock_timestamp()+interval '1 minute' then raise exception 'Invalid managed retrieval time'; end if;
 item:=observation->'usage';
 if item is null then raise exception 'Managed usage must explicitly report unknown'; end if;
 if item<>'null'::jsonb then
   if jsonb_typeof(item)<>'object' then raise exception 'Invalid managed usage'; end if;
   foreach current_outcome in array array['inputTokens','cachedInputTokens','outputTokens'] loop
     if not item ? current_outcome or (item->current_outcome<>'null'::jsonb and
       (jsonb_typeof(item->current_outcome)<>'number' or (item->>current_outcome)::numeric<0
       or (item->>current_outcome)::numeric<>trunc((item->>current_outcome)::numeric))) then raise exception 'Invalid managed token count'; end if;
   end loop;
   input_tokens:=(item->>'inputTokens')::bigint; cached_tokens:=(item->>'cachedInputTokens')::bigint; output_tokens:=(item->>'outputTokens')::bigint;
   if cached_tokens>input_tokens then raise exception 'Invalid managed cached usage'; end if;
   observation_bound:=ceil(((coalesce(input_tokens,cached_tokens,0)-coalesce(cached_tokens,0))::numeric*(run.tariff->>'inputMicrodollarsPerMillion')::numeric
     +coalesce(cached_tokens,0)::numeric*(run.tariff->>'cachedMicrodollarsPerMillion')::numeric
     +coalesce(output_tokens,0)::numeric*(run.tariff->>'outputMicrodollarsPerMillion')::numeric)/1000000)::bigint;
   if input_tokens is not null and cached_tokens is not null and output_tokens is not null then
     estimate:=ceil(((input_tokens-cached_tokens)::numeric*(run.tariff->>'inputMicrodollarsPerMillion')::numeric
       +cached_tokens::numeric*(run.tariff->>'cachedMicrodollarsPerMillion')::numeric
       +output_tokens::numeric*(run.tariff->>'outputMicrodollarsPerMillion')::numeric)/1000000)::bigint;
   end if;
   item:=jsonb_build_object('inputTokens',input_tokens,'cachedInputTokens',cached_tokens,'outputTokens',output_tokens);
 end if;
 snapshot:=jsonb_build_object('provider','openai','scope','root_turn','model',observation->>'model','tariffVersion',observation->>'tariffVersion',
   'retrievedAt',observation->>'retrievedAt','outcome',observation->>'outcome','usage',item);
 if ticket ? 'observation' then
   if ticket->'observation'<>snapshot then raise exception 'Managed observation replay conflict'; end if;
   return jsonb_build_object('changed',false,'estimateDeltaMicrodollars',0,'retainExposure',true);
 end if;
 state:=jsonb_set(state,array['tickets',observation_id,'observation'],snapshot);
 -- Even an older retrieval can reveal exposure above the reserved bound. It
 -- cannot overwrite the current estimate, but its liability is not erased.
 attempt:=attempt||jsonb_build_object('retainedExposureMicrodollars',greatest(coalesce((attempt->>'retainedExposureMicrodollars')::bigint,0),observation_bound));
 state:=jsonb_set(state,array['attempts',attempt_id],attempt);
 sequence_no:=(ticket->>'sequence')::integer; latest_sequence:=(attempt->>'sequence')::integer;
 if sequence_no>latest_sequence then
   if attempt->>'outcome'<>'running' and attempt->>'outcome'<>observation->>'outcome' then raise exception 'Managed terminal outcome conflict'; end if;
   previous_estimate:=(state->>'estimatedMicrodollars')::bigint;
   attempt:=attempt||jsonb_build_object('sequence',sequence_no,'usage',item,'outcome',observation->>'outcome','estimatedMicrodollars',estimate);
   state:=jsonb_set(state,array['attempts',attempt_id],attempt); subtotal:=0;
   for item in select value from jsonb_each(state->'attempts') loop
     if item->>'estimatedMicrodollars' is null then all_known:=false;
     else subtotal:=subtotal+(item->>'estimatedMicrodollars')::bigint; end if;
   end loop;
   state:=jsonb_set(state,array['estimatedMicrodollars'],case when all_known then to_jsonb(subtotal) else 'null'::jsonb end);
   state:=jsonb_set(state,array['estimateDeltaMicrodollars'],case when all_known and previous_estimate is not null then to_jsonb(subtotal-previous_estimate) else 'null'::jsonb end);
   changed:=true;
 end if;
 for item in select value from jsonb_each(state->'attempts') loop
   retained:=retained+coalesce((item->>'retainedExposureMicrodollars')::bigint,0);
 end loop;
 state:=state||jsonb_build_object('observedHighWaterMicrodollars',greatest(coalesce((state->>'observedHighWaterMicrodollars')::bigint,0),retained),
   'retainedExposureMicrodollars',case when run.max_provider_microdollars is null then null else greatest(run.provider_microdollars,retained,run.max_provider_microdollars) end);
 update public.workspace_ai_runs set usage=jsonb_build_object('managed',state),
   provider_microdollars=greatest(provider_microdollars,retained,max_provider_microdollars)
 where id=p_id returning * into run;
 if run.provider_microdollars>run.max_provider_microdollars then update public.ai_credit_policy set enabled=false where id; end if;
 return jsonb_build_object('changed',changed,'estimateDeltaMicrodollars',case when changed then state->'estimateDeltaMicrodollars' else '0'::jsonb end,'retainExposure',true);
end $$;
commit;
