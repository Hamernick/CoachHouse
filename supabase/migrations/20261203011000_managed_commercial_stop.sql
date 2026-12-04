-- Recover an already claimed funded Stop from its original provider root.
begin;
create or replace function public.manage_workspace_ai_managed_stop(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; root_id uuid; parent_id uuid; identity jsonb; stage jsonb; commercial jsonb; config_hash text;
 project_id text; session_id text; root_turn_id text; proof jsonb; result jsonb;
 usage_check jsonb; check_id uuid; prior_check jsonb; late boolean; settled_reply jsonb;
 usage_value jsonb; sequence_no bigint; field text; observed_at timestamptz; stop_requested_at timestamptz;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
   or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed Stop actor denied' using errcode='42501';end if;
 if p_action is null or p_action not in ('read','finalize') or p_id is null or p_org_id is null
   or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>8192
   or (p_action='read' and p_payload<>'{}'::jsonb) then
   raise exception 'Invalid managed Stop command' using errcode='22023';end if;
 select * into run from public.workspace_ai_runs where id=p_id and org_id=p_org_id and actor_id=p_actor_id;
 if not found or run.target->>'runtime' is distinct from 'managed_chat' then
   raise exception 'Managed Stop owner denied' using errcode='42501';end if;
 settled_reply:=jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
 late:=run.settled_at is not null;
 if late and (run.status is distinct from 'canceled' or run.charged_credits is distinct from 0
   or run.provider_cost_state is distinct from 'unconfirmed'
   or run.usage#>>'{managed,stopReconciliation,commercialConfigurationHash}' is null
   or (p_action='finalize' and not (p_payload ? 'usageCheckId'))) then return settled_reply; end if;
 if run.cancel_requested_at is null then
   if p_action='read' then return jsonb_build_object('state','not_requested','runId',run.id);end if;
   raise exception 'Managed Stop was not requested' using errcode='42501';end if;
 stage:=run.usage#>'{managed,accounting,staging}';
 commercial:=run.usage#>'{managed,accounting,commercialProfile}';
 config_hash:=commercial->>'configurationHash';
 if commercial is not null then
   if stage is not null or config_hash is null or config_hash !~ '^[a-f0-9]{64}$'
     or config_hash is distinct from run.usage#>>'{managed,binding,identity,configurationHash}'
     or run.max_credits<=0 or run.max_provider_microdollars is null or run.max_provider_microdollars<=0
     or commercial->'maximumProviderExposureMicrodollars' is distinct from to_jsonb(run.max_provider_microdollars)
     or commercial->'tariff' is distinct from run.tariff then
     return jsonb_build_object('state','unknown','runId',p_id,'reason','accounting_unavailable');
   end if;
   if p_action='finalize' and p_payload->>'commercialConfigurationHash' is distinct from config_hash then
     raise exception 'Managed Stop commercial profile changed' using errcode='42501';
   end if;
   -- The service matches its provider project and plain-agent definition to the
   -- original frozen hash before retrieving the root. The hash also covers
   -- historical funded records whose profile did not store a project name.
   project_id:=p_payload->>'providerProjectId';
   p_payload:=p_payload-'commercialConfigurationHash';
 else
   project_id:=stage->>'providerProjectId';
 end if;
 session_id:=run.provider_response_id;
 root_turn_id:=run.usage#>>'{managed,binding,rootTurnId}';
 if (commercial is null and (stage->>'environment' is distinct from 'staging' or run.max_credits<>0 or run.max_provider_microdollars is not null))
   or ((commercial is null or p_action='finalize') and (project_id is null or project_id !~ '^proj_[A-Za-z0-9_-]{1,190}$'))
   or session_id is null or length(session_id) not between 1 and 200
   or root_turn_id is null or length(root_turn_id) not between 1 and 200
   or run.provider_cost_state is distinct from 'unconfirmed' or run.proposal is not null
   or jsonb_typeof(run.usage#>'{managed,dispatch,cancel}') is distinct from 'object'
   or run.usage#>>'{managed,dispatch,cancel,operationId}' is null then
   return jsonb_build_object('state','unknown','runId',p_id,'reason','accounting_unavailable');end if;
 if late then
   proof:=run.usage#>'{managed,stopReconciliation}';
   if proof->>'providerSessionId' is distinct from session_id or proof->>'rootTurnId' is distinct from root_turn_id
     or proof->>'commercialConfigurationHash' is distinct from config_hash then return settled_reply; end if;
   if p_action='read' then
     -- An explicit reopen may claim one metadata read. Space and bound attempts
     -- even when the provider is unavailable. Provider exposure stays reserved.
     select usage#>'{managed,accounting,stopUsageCheck}' into prior_check from public.workspace_ai_runs where id=p_id for update;
     if coalesce((prior_check->>'attempt')::int,0)>=6 or
       coalesce((prior_check->>'claimedAt')::timestamptz,run.settled_at)>clock_timestamp()-interval '1 minute'
       then return settled_reply; end if;
     check_id:=gen_random_uuid();
     usage_check:=jsonb_build_object('id',check_id,'attempt',coalesce((prior_check->>'attempt')::int,0)+1,'claimedAt',clock_timestamp());
     update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting,stopUsageCheck}',usage_check) where id=p_id;
   else
     if proof->>'providerProjectId' is distinct from project_id or proof->>'providerStatus' is distinct from p_payload->>'providerStatus'
       or proof->'providerCompletedAt' is distinct from p_payload->'providerCompletedAt' then
       raise exception 'Managed Stop terminal identity changed' using errcode='42501'; end if;
     check_id:=(p_payload->>'usageCheckId')::uuid;
     p_payload:=p_payload-'usageCheckId';
   end if;
 end if;
 if p_action='read' then
   return jsonb_build_object('runId',p_id,'providerSessionId',session_id,'rootTurnId',root_turn_id,
     'stopRequestedAt',run.cancel_requested_at) || case when commercial is null then
       jsonb_build_object('state','pending','providerProjectId',project_id)
     else jsonb_strip_nulls(jsonb_build_object('state','commercial_pending','configurationHash',config_hash,'usageCheckId',check_id)) end;
 end if;
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Managed Stop requires read committed' using errcode='40001';end if;
 if p_payload-array['providerProjectId','providerSessionId','rootTurnId','providerStatus','providerRequestId','observedAt','providerCompletedAt','usage']<>'{}'::jsonb
   or not(p_payload ?& array['providerProjectId','providerSessionId','rootTurnId','providerStatus','providerRequestId','observedAt','providerCompletedAt','usage'])
   or jsonb_typeof(p_payload->'providerProjectId') is distinct from 'string'
   or jsonb_typeof(p_payload->'providerSessionId') is distinct from 'string'
   or jsonb_typeof(p_payload->'rootTurnId') is distinct from 'string'
   or p_payload->>'providerProjectId' is distinct from project_id
   or p_payload->>'providerSessionId' is distinct from session_id
   or p_payload->>'rootTurnId' is distinct from root_turn_id
   or p_payload->>'providerStatus' is null or p_payload->>'providerStatus' not in ('completed','failed','cancelled')
   or jsonb_typeof(p_payload->'observedAt') is distinct from 'string'
   or not(jsonb_typeof(p_payload->'providerRequestId') in ('string','null'))
   or (p_payload->>'providerRequestId' is not null and (length(p_payload->>'providerRequestId') not between 1 and 200
     or p_payload->>'providerRequestId' !~ '^[A-Za-z0-9_-]+$'))
   or jsonb_typeof(p_payload->'providerCompletedAt') not in ('number','null') then
   raise exception 'Managed Stop provider evidence denied' using errcode='42501';end if;
 if p_payload->'providerCompletedAt'<>'null'::jsonb and ((p_payload->>'providerCompletedAt')::numeric<0
   or (p_payload->>'providerCompletedAt')::numeric>9007199254740991
   or trunc((p_payload->>'providerCompletedAt')::numeric)<>(p_payload->>'providerCompletedAt')::numeric) then
   raise exception 'Managed Stop provider time invalid' using errcode='22023';end if;
 observed_at:=(p_payload->>'observedAt')::timestamptz;
 if observed_at<run.cancel_requested_at or observed_at>clock_timestamp()+interval '5 minutes' then
   raise exception 'Managed Stop observation time invalid' using errcode='22023';end if;
 usage_value:=p_payload->'usage';
 if usage_value<>'null'::jsonb then
   if jsonb_typeof(usage_value) is distinct from 'object'
     or usage_value-array['inputTokens','cachedInputTokens','outputTokens']<>'{}'::jsonb
     or not(usage_value ?& array['inputTokens','cachedInputTokens','outputTokens']) then
     raise exception 'Managed Stop root usage invalid' using errcode='22023';end if;
   foreach field in array array['inputTokens','cachedInputTokens','outputTokens'] loop
     if jsonb_typeof(usage_value->field) not in ('number','null') or (usage_value->field<>'null'::jsonb and (
       (usage_value->>field)::numeric<0 or (usage_value->>field)::numeric>9007199254740991
       or trunc((usage_value->>field)::numeric)<>(usage_value->>field)::numeric)) then
       raise exception 'Managed Stop root token count invalid' using errcode='22023';end if;
   end loop;
   if (usage_value->>'cachedInputTokens')::numeric>(usage_value->>'inputTokens')::numeric then
     raise exception 'Managed Stop cached tokens invalid' using errcode='22023';end if;
 end if;
 -- Same canonical lock order. No live generation, source, membership, closure
 -- or staging-policy readiness gate may prevent an owned expense stop.
 root_id:=(run.target#>>'{conversation,id}')::uuid;parent_id:=(run.target#>>'{conversation,parentId}')::uuid;
 stop_requested_at:=run.cancel_requested_at;
 perform 1 from public.ai_credit_policy where id for update;
 perform 1 from public.workspace_ai_runs where id=root_id for update;
 if parent_id is not null then perform 1 from public.workspace_ai_runs where id=parent_id for update;end if;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if late then
   usage_check:=run.usage#>'{managed,accounting,stopUsageCheck}';
   if check_id is null or usage_check->>'id' is distinct from check_id::text or usage_check ? 'appliedAt' then
     return settled_reply;
   end if;
   identity:=run.usage#>'{managed,binding,identity}';
   sequence_no:=coalesce((run.usage#>>'{managed,accounting,observationSequence}')::bigint,0)+1;
   -- A missing follow-up reading supplies no replacement for a prior snapshot.
   if usage_value<>'null'::jsonb and usage_value is distinct from run.usage#>'{managed,accounting,usage}' then
     result:=public.manage_workspace_ai_conversation('usage',p_id,p_org_id,p_actor_id,identity||jsonb_build_object(
       'providerSessionId',session_id,'rootTurnId',root_turn_id,'usage',usage_value,'observationSequence',sequence_no));
     if result->>'state' is distinct from 'known' then raise exception 'Managed Stop usage not recorded'; end if;
   end if;
   update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting,stopUsageCheck}',usage_check||
     jsonb_build_object('appliedAt',observed_at)) where id=p_id;
   return settled_reply;
 end if;
 if run.settled_at is not null then
   return jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
 end if;
 if run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.cancel_requested_at is distinct from stop_requested_at
   or run.provider_response_id is distinct from session_id or run.usage#>>'{managed,binding,rootTurnId}' is distinct from root_turn_id
   or run.usage#>'{managed,accounting,staging}' is distinct from stage
   or run.usage#>'{managed,accounting,commercialProfile}' is distinct from commercial
   or (commercial is null and (run.max_credits<>0 or run.max_provider_microdollars is not null))
   or run.charged_credits is not null
   or run.proposal is not null or run.status not in ('running','reconciling')
   or run.provider_cost_state is distinct from 'unconfirmed'
   or exists(select 1 from public.workspace_ai_result_receipts where run_id=p_id) then
   raise exception 'Managed Stop binding changed' using errcode='40001';end if;
 identity:=run.usage#>'{managed,binding,identity}';
 if jsonb_typeof(identity) is distinct from 'object' or identity->>'runId' is distinct from p_id::text
   or identity->>'organizationId' is distinct from p_org_id::text or identity->>'actorId' is distinct from p_actor_id::text then
   raise exception 'Managed Stop identity unavailable' using errcode='42501';end if;
 sequence_no:=coalesce((run.usage#>>'{managed,accounting,observationSequence}')::bigint,0)+1;
 -- Keep the fresh ROOT snapshot verbatim. Cached counts can be revised, so
 -- fieldwise MAX or session aggregate counters would invent provider usage.
 -- The existing helper preserves GREATEST(prior HWM, snapshot estimate).
 result:=public.manage_workspace_ai_conversation('result',p_id,p_org_id,p_actor_id,identity||jsonb_build_object(
   'outcome','canceled','replyKind',null,'replyText',null,'providerSessionId',session_id,'rootTurnId',root_turn_id,
   'usage',usage_value,'observationSequence',sequence_no));
 if result->>'state' is distinct from 'recorded' then raise exception 'Managed Stop result not recorded';end if;
 proof:=p_payload||case when commercial is null then '{}'::jsonb else jsonb_build_object('commercialConfigurationHash',config_hash) end||jsonb_build_object('version',1,'applicationOutcome','canceled','userStopRequestedAt',stop_requested_at,
   'observationSequence',sequence_no);
 update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,stopReconciliation}',proof)
   where id=p_id;
 select * into run from public.workspace_ai_runs where id=p_id;
 return jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
end $$;
revoke all on function public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
