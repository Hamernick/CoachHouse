-- Ownership-only reconciliation after an explicit Stop. Provider terminal facts
-- remain private; application cancellation publishes no answer and forgives no
-- provider liability or consumed allowance. No provider request is made by SQL.
begin;
create function public.guard_workspace_ai_managed_stop_proof() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.usage#>'{managed,stopReconciliation}' is not null then
   if tg_op='DELETE' or new.usage#>'{managed,stopReconciliation}' is distinct from old.usage#>'{managed,stopReconciliation}' then
     raise exception 'Managed Stop provider evidence is immutable' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger workspace_ai_managed_stop_proof_guard before update or delete on public.workspace_ai_runs
 for each row execute function public.guard_workspace_ai_managed_stop_proof();
revoke all on function public.guard_workspace_ai_managed_stop_proof() from public,anon,authenticated,service_role;

create function public.manage_workspace_ai_managed_stop(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; root_id uuid; parent_id uuid; identity jsonb; stage jsonb;
 project_id text; session_id text; root_turn_id text; proof jsonb; result jsonb;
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
 if run.settled_at is not null then
   return jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
 end if;
 if run.cancel_requested_at is null then
   if p_action='read' then return jsonb_build_object('state','not_requested','runId',run.id);end if;
   raise exception 'Managed Stop was not requested' using errcode='42501';end if;
 stage:=run.usage#>'{managed,accounting,staging}';
 project_id:=stage->>'providerProjectId';session_id:=run.provider_response_id;
 root_turn_id:=run.usage#>>'{managed,binding,rootTurnId}';
 if stage->>'environment' is distinct from 'staging' or project_id is null or project_id !~ '^proj_[A-Za-z0-9_-]{1,190}$'
   or session_id is null or length(session_id) not between 1 and 200
   or root_turn_id is null or length(root_turn_id) not between 1 and 200
   or run.max_credits<>0 or run.max_provider_microdollars is not null
   or run.provider_cost_state is distinct from 'unconfirmed' or run.proposal is not null
   or jsonb_typeof(run.usage#>'{managed,dispatch,cancel}') is distinct from 'object'
   or run.usage#>>'{managed,dispatch,cancel,operationId}' is null then
   return jsonb_build_object('state','unknown','runId',p_id,'reason','accounting_unavailable');end if;
 if p_action='read' then
   return jsonb_build_object('state','pending','runId',p_id,'providerProjectId',project_id,
     'providerSessionId',session_id,'rootTurnId',root_turn_id,'stopRequestedAt',run.cancel_requested_at);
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
 if run.settled_at is not null then
   return jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
 end if;
 if run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.cancel_requested_at is distinct from stop_requested_at
   or run.provider_response_id is distinct from session_id or run.usage#>>'{managed,binding,rootTurnId}' is distinct from root_turn_id
   or run.usage#>>'{managed,accounting,staging,providerProjectId}' is distinct from project_id
   or run.max_credits<>0 or run.max_provider_microdollars is not null or run.charged_credits is not null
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
 proof:=p_payload||jsonb_build_object('version',1,'applicationOutcome','canceled','userStopRequestedAt',stop_requested_at,
   'observationSequence',sequence_no);
 update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,stopReconciliation}',proof)
   where id=p_id;
 select * into run from public.workspace_ai_runs where id=p_id;
 return jsonb_build_object('state','settled','runId',run.id,'status',run.status,'memberChargedCredits',run.charged_credits);
end $$;
revoke all on function public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_managed_stop(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
