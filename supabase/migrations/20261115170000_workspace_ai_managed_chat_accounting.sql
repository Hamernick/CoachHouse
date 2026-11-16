-- Production chat remains OFF. Only P01's authorized conversation transaction
-- calls these private helpers. No synthetic authorization or wallet is granted.
begin;
create function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare policy public.ai_credit_policy; existing public.workspace_ai_runs; result jsonb; reason text; maximum bigint; field text;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed chat actor denied' using errcode='42501'; end if;
 -- P01 already holds organization/closure, policy, root and parent locks.
 select * into policy from public.ai_credit_policy where id for update;
 if p_payload->'generationEnabled' is distinct from 'true'::jsonb or not policy.enabled
   or p_payload->'memberBillingEnabled' is distinct from 'false'::jsonb then
   return jsonb_build_object('state','denied','runId',p_id,'reason','ai_disabled'); end if;
 if jsonb_typeof(p_payload->'maximumProviderExposureMicrodollars') is distinct from 'number'
   or nullif(trim(p_payload->>'boundEvidence'),'') is null then
   return jsonb_build_object('state','denied','runId',p_id,'reason','provider_exposure_unbounded'); end if;
 maximum:=(p_payload->>'maximumProviderExposureMicrodollars')::bigint;
 if maximum<=0 or maximum>2147483647 or (p_payload->>'maximumProviderExposureMicrodollars')::numeric<>maximum then
   return jsonb_build_object('state','denied','runId',p_id,'reason','provider_exposure_unbounded'); end if;
 if jsonb_typeof(p_payload->'tariff') is distinct from 'object' or nullif(trim(p_payload->'tariff'->>'version'),'') is null
   or nullif(trim(p_payload->'tariff'->>'model'),'') is null then raise exception 'Managed chat tariff invalid'; end if;
 foreach field in array array['inputMicrodollarsPerMillion','cachedMicrodollarsPerMillion','outputMicrodollarsPerMillion','microdollarsPerCredit'] loop
   if jsonb_typeof(p_payload->'tariff'->field) is distinct from 'number' or (p_payload->'tariff'->>field)::numeric<0
     or (p_payload->'tariff'->>field)::numeric<>trunc((p_payload->'tariff'->>field)::numeric)
     or (field='microdollarsPerCredit' and (p_payload->'tariff'->>field)::numeric=0) then raise exception 'Managed chat tariff invalid'; end if;
 end loop;
 if p_payload->'target'->>'runtime' is distinct from 'managed_chat' then raise exception 'Managed chat runtime invalid'; end if;
 select * into existing from public.workspace_ai_runs where id=p_id for update;
 if found then
   if existing.org_id<>p_org_id or existing.actor_id<>p_actor_id or existing.task<>'plan'
     or existing.target->>'runtime' is distinct from 'managed_chat'
     or existing.request_hash is distinct from p_payload->>'inputHash'
     or existing.target is distinct from p_payload->'target' or existing.tariff is distinct from p_payload->'tariff' then
     raise exception 'Managed chat reservation identity conflict'; end if;
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);
 end if;
 if public.workspace_ai_provider_exposure(null) is null or public.workspace_ai_provider_exposure(p_org_id) is null then
   return jsonb_build_object('state','denied','runId',p_id,'reason','provider_exposure_unknown'); end if;
 begin
   result:=public.reserve_workspace_ai_research_run(p_id,p_org_id,p_actor_id,p_payload->>'inputHash',p_payload->'target',
     p_payload->>'prompt',p_payload->'tariff',(p_payload->>'maxCredits')::integer,maximum::integer);
 exception when raise_exception then
   reason:=case sqlerrm when 'Not enough AI credits' then 'credits_unavailable'
     when 'AI daily service limit reached' then 'usage_limit' when 'Organization daily AI service limit reached' then 'usage_limit'
     when 'AI daily member limit reached' then 'usage_limit' when 'AI hourly request limit reached' then 'usage_limit'
     when 'Organization monthly AI credit limit reached' then 'usage_limit' when 'Your monthly AI credit limit reached' then 'usage_limit'
     when 'An AI request is already running' then 'capacity_busy' when 'AI is not enabled for this organization' then 'ai_disabled'
     when 'AI provider safety limits are not configured' then 'ai_disabled' when 'AI provider exposure is unknown' then 'provider_exposure_unknown' end;
   if reason is null then raise; end if;
   return jsonb_build_object('state','denied','runId',p_id,'reason',reason);
 end;
 if result->'created' is distinct from 'true'::jsonb then return jsonb_build_object('state','existing','runId',p_id,'dispatch',false); end if;
 -- P01 owns binding keys. Finance owns only dispatch/accounting projections.
 update public.workspace_ai_runs set usage=coalesce(usage,'{}'::jsonb)||jsonb_build_object('managed',
   coalesce(usage->'managed','{}'::jsonb)||jsonb_build_object('dispatch','{}'::jsonb,'accounting',jsonb_build_object(
     'memberBilling','disabled','estimatedMicrodollars',null,'observedHighWaterMicrodollars',0,'providerCostState','unconfirmed',
     'boundEvidence',p_payload->>'boundEvidence'))),provider_cost_state='unconfirmed' where id=p_id;
 return jsonb_build_object('state','reserved','runId',p_id,'created',true,'dispatch',false);
end $$;

create function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; managed jsonb; claims jsonb; kind text; operation_id text;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed chat actor denied' using errcode='42501'; end if;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if not found or run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.task<>'plan' or run.target->>'runtime' is distinct from 'managed_chat' then
   raise exception 'Managed chat run denied' using errcode='42501'; end if;
 managed:=coalesce(run.usage->'managed','{}'::jsonb); claims:=coalesce(managed->'dispatch','{}'::jsonb); kind:=p_payload->>'kind';
 if kind='cancel' then
   if run.status in ('succeeded','failed','canceled') and run.settled_at is not null then
     return jsonb_build_object('state','existing','runId',p_id,'dispatch',false); end if;
   operation_id:=p_payload->>'operationId';
   if operation_id is null or operation_id !~ '^[a-fA-F0-9-]{36}$' then raise exception 'Managed chat stop identity invalid'; end if;
   update public.workspace_ai_runs set cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()) where id=p_id;
   if claims ? 'cancel' then return jsonb_build_object('state','existing','runId',p_id,'dispatch',false); end if;
   if run.provider_response_id is null then return jsonb_build_object('state','unbound','runId',p_id,'dispatch',false); end if;
   claims:=claims||jsonb_build_object('cancel',jsonb_build_object('operationId',operation_id,'claimedAt',clock_timestamp()));
   managed:=managed||jsonb_build_object('dispatch',claims);
   update public.workspace_ai_runs set usage=coalesce(usage,'{}'::jsonb)||jsonb_build_object('managed',managed) where id=p_id;
   return jsonb_build_object('state','claimed','runId',p_id,'dispatch',true,'providerSessionId',run.provider_response_id);
 end if;
 if kind is null or kind not in ('start','continue') or p_payload->>'inputHash' is distinct from run.request_hash
   or (kind='start' and p_payload->>'providerSessionId' is not null)
   or (kind='continue' and (p_payload->>'providerSessionId' is null or run.provider_response_id is distinct from p_payload->>'providerSessionId')) then
   raise exception 'Managed chat claim identity conflict'; end if;
 if claims ? 'input' then
   if claims->'input'->>'kind' is distinct from kind or claims->'input'->>'inputHash' is distinct from p_payload->>'inputHash' then
     raise exception 'Managed chat claim replay conflict'; end if;
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);
 end if;
 if run.status<>'reserved' or run.cancel_requested_at is not null or not public.can_use_workspace_ai(p_org_id,p_actor_id)
   or not exists(select 1 from public.ai_credit_policy where id and enabled)
   or not exists(select 1 from public.ai_credit_wallets where org_id=p_org_id and enabled)
   or run.max_provider_microdollars is null or public.workspace_ai_provider_exposure(null) is null then
   return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed'); end if;
 claims:=claims||jsonb_build_object('input',jsonb_build_object('kind',kind,'inputHash',run.request_hash,'claimedAt',clock_timestamp()));
 managed:=managed||jsonb_build_object('dispatch',claims);
 update public.workspace_ai_runs set status='running',usage=coalesce(usage,'{}'::jsonb)||jsonb_build_object('managed',managed) where id=p_id;
 return jsonb_build_object('state','claimed','runId',p_id,'dispatch',true);
end $$;

create function public.workspace_ai_managed_chat_record_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; managed jsonb; accounting jsonb; usage_value jsonb; receipt jsonb; prior_receipt jsonb;
 outcome text; field text; sequence_no bigint; previous_sequence bigint; estimate bigint; observed bigint:=0; member_state text;
 input_tokens bigint; cached_tokens bigint; output_tokens bigint; rates jsonb; usage_only boolean:=false;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed chat actor denied' using errcode='42501'; end if;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if not found or run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.task<>'plan' or run.target->>'runtime' is distinct from 'managed_chat' then
   raise exception 'Managed chat result denied' using errcode='42501'; end if;
 usage_only:=coalesce(p_payload->>'operation'='usage',false);
 if usage_only then
   select result into prior_receipt from public.workspace_ai_result_receipts where run_id=p_id;
   if not found or prior_receipt->>'runtime' is distinct from 'managed_chat' then raise exception 'Managed chat terminal receipt required for repair'; end if;
   outcome:=prior_receipt->>'status';
 else outcome:=p_payload->>'outcome'; end if;
 usage_value:=p_payload->'usage'; sequence_no:=(p_payload->>'observationSequence')::bigint;
 if outcome is null or outcome not in ('succeeded','failed','canceled') or sequence_no is null or sequence_no<1
   or run.provider_response_id is null or p_payload->>'providerSessionId' is distinct from run.provider_response_id
   or nullif(p_payload->>'rootTurnId','') is null or usage_value is null
   or (not usage_only and outcome='succeeded' and (p_payload->>'replyKind' is null or p_payload->>'replyKind' not in ('answer','clarify') or nullif(trim(p_payload->>'replyText'),'') is null
     or length(p_payload->>'replyText')>1500 or nullif(run.proposal,'') is null))
   or (not usage_only and outcome<>'succeeded' and (p_payload->>'replyKind' is not null or p_payload->>'replyText' is not null)) then
   raise exception 'Managed chat result identity invalid'; end if;
 managed:=coalesce(run.usage->'managed','{}'::jsonb); accounting:=coalesce(managed->'accounting','{}'::jsonb);
 if managed->'binding'->>'rootTurnId' is distinct from p_payload->>'rootTurnId' then raise exception 'Managed chat root binding conflict'; end if;
 if not (managed->'dispatch' ? 'input') then raise exception 'Managed chat input not claimed'; end if;
 -- One immutable terminal identity; revisable usage is stored separately below.
 receipt:=case when usage_only then prior_receipt else jsonb_build_object('runtime','managed_chat','status',outcome,'replyKind',p_payload->>'replyKind',
   'replySha256',case when p_payload->>'replyText' is null then null else encode(sha256(convert_to(p_payload->>'replyText','UTF8')),'hex') end,
   'providerSessionId',run.provider_response_id,'rootTurnId',p_payload->>'rootTurnId') end;
 select result into prior_receipt from public.workspace_ai_result_receipts where run_id=p_id;
 if found and prior_receipt is distinct from receipt then raise exception 'Managed chat terminal replay conflict'; end if;
 if usage_value<>'null'::jsonb then
   if jsonb_typeof(usage_value)<>'object' or usage_value-array['inputTokens','cachedInputTokens','outputTokens']<>'{}'::jsonb then
     raise exception 'Managed chat usage invalid'; end if;
   foreach field in array array['inputTokens','cachedInputTokens','outputTokens'] loop
     if not usage_value ? field or (usage_value->field<>'null'::jsonb and (jsonb_typeof(usage_value->field)<>'number'
       or (usage_value->>field)::numeric<0 or (usage_value->>field)::numeric>9007199254740991
       or (usage_value->>field)::numeric<>trunc((usage_value->>field)::numeric))) then raise exception 'Managed chat token count invalid'; end if;
   end loop;
   input_tokens:=(usage_value->>'inputTokens')::bigint; cached_tokens:=(usage_value->>'cachedInputTokens')::bigint; output_tokens:=(usage_value->>'outputTokens')::bigint;
   if cached_tokens>input_tokens then raise exception 'Managed chat cached usage invalid'; end if;
   rates:=run.tariff;
   observed:=ceil(((coalesce(input_tokens,cached_tokens,0)-coalesce(cached_tokens,0))::numeric*(rates->>'inputMicrodollarsPerMillion')::numeric
     +coalesce(cached_tokens,0)::numeric*(rates->>'cachedMicrodollarsPerMillion')::numeric
     +coalesce(output_tokens,0)::numeric*(rates->>'outputMicrodollarsPerMillion')::numeric)/1000000)::bigint;
   if input_tokens is not null and cached_tokens is not null and output_tokens is not null then estimate:=observed; end if;
 end if;
 previous_sequence:=coalesce((accounting->>'observationSequence')::bigint,0);
 if sequence_no=previous_sequence and accounting->'usage' is distinct from usage_value then raise exception 'Managed chat usage replay conflict'; end if;
 if prior_receipt is null then insert into public.workspace_ai_result_receipts(run_id,result) values(p_id,receipt); end if;
 member_state:=case when outcome='succeeded' then 'disabled' else 'zero' end;
 if sequence_no>previous_sequence then accounting:=accounting||jsonb_build_object('observationSequence',sequence_no,'usage',usage_value,'estimatedMicrodollars',estimate); end if;
 accounting:=accounting||jsonb_build_object('memberBilling',member_state,'providerCostState','unconfirmed',
   'observedHighWaterMicrodollars',greatest(coalesce((accounting->>'observedHighWaterMicrodollars')::bigint,0),observed));
 managed:=managed||jsonb_build_object('accounting',accounting);
 -- Member billing is disabled. Release only its reservation; unconfirmed
 -- provider expense retains the original bound across periods via exposure().
 update public.workspace_ai_runs set status=outcome,charged_credits=0,settled_at=coalesce(settled_at,clock_timestamp()),
   provider_cost_state='unconfirmed',provider_microdollars=greatest(coalesce(provider_microdollars,0),observed),
   usage=coalesce(usage,'{}'::jsonb)||jsonb_build_object('managed',managed) where id=p_id;
 if observed>run.max_provider_microdollars then update public.ai_credit_policy set enabled=false where id; end if;
 return jsonb_build_object('state','recorded','runId',p_id,'memberBilling',member_state,'providerCostState','unconfirmed');
end $$;
revoke all on function public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb),public.workspace_ai_managed_chat_record_locked(uuid,uuid,uuid,jsonb)
 from public,anon,authenticated,service_role;

-- Preserve the installed recovery function and all legacy branches/ACLs.
do $$ declare definition text; needle text; begin
 definition:=pg_get_functiondef('public.recover_workspace_ai_runs(uuid)'::regprocedure);
 needle:='where r.task<>''managed_evaluation'' and (p_org_id is null or r.org_id=p_org_id) and (';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Unexpected legacy recovery definition'; end if;
 execute replace(definition,needle,'where r.task<>''managed_evaluation'' and r.target->>''runtime'' is distinct from ''managed_chat'' and (p_org_id is null or r.org_id=p_org_id) and (');
end $$;
commit;
