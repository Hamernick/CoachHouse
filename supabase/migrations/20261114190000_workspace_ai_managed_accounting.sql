-- Default closed. One existing run/reservation identity holds the ENTIRE session
-- bound; best-effort usage never converts it to measured expense or wallet funds.
begin;
alter table public.ai_credit_policy add column managed_evaluation_authorization jsonb;
comment on column public.ai_credit_policy.managed_evaluation_authorization is
 'Trusted operator configuration only: id, configurationHash, model, authorizedMicrodollars, maximumExposureMicrodollars, boundEvidence, deadlineAt, accountQualified, processingQualified. NULL disables admission. A spend_control threshold is not boundEvidence.';

-- Preserve the installed task set (including research) when adding this task.
do $$ declare definition text; begin
 select pg_get_constraintdef(oid) into definition from pg_constraint
 where conrelid='public.workspace_ai_runs'::regclass and conname='workspace_ai_runs_task_check';
 if definition is null then raise exception 'Missing AI task constraint'; end if;
 alter table public.workspace_ai_runs drop constraint workspace_ai_runs_task_check;
 execute 'alter table public.workspace_ai_runs add constraint workspace_ai_runs_task_check check (task=''managed_evaluation'' or ('
   ||substring(definition from 7)||'))';
end $$;
alter table public.workspace_ai_runs drop constraint workspace_ai_runs_max_credits_check;
alter table public.workspace_ai_runs add constraint workspace_ai_runs_max_credits_check
 check ((task='managed_evaluation' and max_credits=0) or (task<>'managed_evaluation' and max_credits>0));

-- Legacy terminal recovery must not interpret a revisable managed snapshot as
-- an immutable final bill. Preserve every legacy branch exactly.
do $$ declare definition text; needle text; begin
 definition:=pg_get_functiondef('public.recover_workspace_ai_runs(uuid)'::regprocedure);
 needle:='where (p_org_id is null or r.org_id=p_org_id) and (';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
   raise exception 'Unexpected legacy AI recovery definition'; end if;
 execute replace(definition,needle,'where r.task<>''managed_evaluation'' and (p_org_id is null or r.org_id=p_org_id) and (');
end $$;

create function public.guard_managed_workspace_ai_accounting() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if old.task='managed_evaluation' then
   if new.task<>old.task or new.target is distinct from old.target or new.tariff is distinct from old.tariff
     or new.max_credits<>0 or new.max_provider_microdollars<>old.max_provider_microdollars
     or new.provider_cost_state<>'unconfirmed' or new.settled_at is not null
     or new.charged_credits is not null or new.provider_microdollars<old.provider_microdollars
     or new.provider_microdollars is null then
     raise exception 'Managed exposure requires authorized accounting disposition' using errcode='42501';
   end if;
 end if;
 return new;
end $$;
create trigger managed_workspace_ai_accounting before update on public.workspace_ai_runs
 for each row execute function public.guard_managed_workspace_ai_accounting();
revoke all on function public.guard_managed_workspace_ai_accounting() from public,anon,authenticated,service_role;

create function public.managed_workspace_ai_accounting(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare
 policy public.ai_credit_policy; run public.workspace_ai_runs; authz jsonb; state jsonb;
 attempts jsonb; attempt jsonb; tickets jsonb; ticket jsonb; observation jsonb; snapshot jsonb; functions jsonb;
 attempt_id text; observation_id text; session_id text; turn_id text; sequence_no integer;
 bound bigint; budget bigint; subtotal bigint; previous_estimate bigint; estimate bigint; observation_bound bigint:=0; retained bigint:=0;
 input_tokens bigint; cached_tokens bigint; output_tokens bigint; item jsonb; all_known boolean:=true;
 changed boolean:=false; latest_sequence integer; current_outcome text; admission_open boolean;
begin
 if p_id is null or p_org_id is null or p_actor_id is null or p_action is null
   or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>12000 then
   raise exception 'Invalid managed accounting request' using errcode='22023'; end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed accounting actor denied' using errcode='42501'; end if;
 -- Stop/correlation/expense repair survive revocation but never disclose run
 -- content. "retrieve" allocates a bounded token-usage-only ticket for an
 -- already correlated turn; it never authorizes text/history retrieval.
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
 if p_action='reserve' then
   if not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'AI access denied' using errcode='42501'; end if;
   if run.id is not null then
     if run.request_hash is distinct from p_payload->>'configurationHash' or run.tariff is distinct from p_payload->'tariff'
       or run.target->'scope' is distinct from p_payload->'scope' then
       raise exception 'Managed reservation identity conflict'; end if;
     return jsonb_build_object('created',false,'dispatch',false,'run',to_jsonb(run));
   end if;
   authz:=policy.managed_evaluation_authorization;
   if authz is null or authz->>'configurationHash' is distinct from p_payload->>'configurationHash'
     or authz->>'model' is distinct from 'gpt-6-astra'
     or authz->>'accountQualified' is distinct from 'true' or authz->>'processingQualified' is distinct from 'true'
     or nullif(trim(authz->>'id'),'') is null or nullif(trim(authz->>'boundEvidence'),'') is null
     or authz->>'maximumExposureMicrodollars' is null or authz->>'authorizedMicrodollars' is null
     or authz->>'deadlineAt' is null then raise exception 'Managed evaluation not authorized or bounded'; end if;
   if jsonb_typeof(p_payload->'scope') is distinct from 'object' or authz->'scope' is distinct from p_payload->'scope'
     or ((p_payload->'scope')-array['conversationId','configurationVersion','accessRevision'])<>'{}'::jsonb then
     raise exception 'Managed scope identity conflict'; end if;
   foreach attempt_id in array array['conversationId','configurationVersion','accessRevision'] loop
     if nullif(trim(p_payload->'scope'->>attempt_id),'') is null or length(p_payload->'scope'->>attempt_id)>200 then
       raise exception 'Invalid managed scope'; end if;
   end loop;
   bound:=(authz->>'maximumExposureMicrodollars')::bigint; budget:=(authz->>'authorizedMicrodollars')::bigint;
   if bound<=0 or bound>2147483647 or budget<bound or clock_timestamp()>=(authz->>'deadlineAt')::timestamptz
     or (authz->>'deadlineAt')::timestamptz>clock_timestamp()+interval '360 seconds' then
     raise exception 'Managed evaluation authorization exhausted'; end if;
   if not policy.enabled or policy.org_daily_provider_microdollars is null or bound>policy.max_run_microdollars
     or public.workspace_ai_provider_exposure(null)+bound>least(policy.daily_provider_microdollars,budget)
     or public.workspace_ai_provider_exposure(p_org_id)+bound>policy.org_daily_provider_microdollars then
     raise exception 'Managed evaluation exposure exhausted'; end if;
   if exists(select 1 from public.workspace_ai_runs where settled_at is null or provider_cost_state='unconfirmed')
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
     jsonb_build_object('authorizationId',authz->>'id','deadlineAt',authz->>'deadlineAt','boundEvidence',authz->>'boundEvidence','scope',p_payload->'scope'),
     'Synthetic managed evaluation',p_payload->'tariff',0,bound,'reconciling',bound,'unconfirmed',
     jsonb_build_object('managed',jsonb_build_object('attempts','{}'::jsonb,'functions','{}'::jsonb,'cancellations','{}'::jsonb,'tickets','{}'::jsonb,'nextSequence',0,
       'estimatedMicrodollars',null,'memberChargeCredits',0))) returning * into run;
   return jsonb_build_object('created',true,'dispatch',false,'run',to_jsonb(run));
 end if;
 if run.id is null then raise exception 'Managed operation not found'; end if;
 authz:=policy.managed_evaluation_authorization;
 admission_open:=coalesce(policy.enabled and public.can_use_workspace_ai(p_org_id,p_actor_id)
   and run.cancel_requested_at is null and clock_timestamp()<(run.target->>'deadlineAt')::timestamptz
   and clock_timestamp()<(authz->>'deadlineAt')::timestamptz
   and authz->>'id'=run.target->>'authorizationId' and authz->>'configurationHash'=run.request_hash
   and authz->'scope'=run.target->'scope' and authz->>'accountQualified'='true' and authz->>'processingQualified'='true'
   and authz->>'maximumExposureMicrodollars'=run.max_provider_microdollars::text
   and run.provider_microdollars<=run.max_provider_microdollars
   and public.workspace_ai_provider_exposure(null)<=least(policy.daily_provider_microdollars,(authz->>'authorizedMicrodollars')::bigint)
   and public.workspace_ai_provider_exposure(p_org_id)<=policy.org_daily_provider_microdollars,false);
 if p_action in ('read','read_stop') then
   return jsonb_build_object('admissionOpen',admission_open,'binding',(run.target->'scope')||jsonb_build_object('runId',run.id,'actorId',run.actor_id,'organizationId',run.org_id,
     'configurationHash',run.request_hash,'sessionId',run.provider_response_id));
 end if;
 state:=run.usage->'managed'; attempts:=state->'attempts'; tickets:=state->'tickets'; functions:=state->'functions';
 if p_action='cancel' then
   attempt_id:=p_payload->>'attemptId';
   if attempt_id is not null then
     if attempt_id !~ '^[a-zA-Z0-9_-]{1,100}$' or attempts ? attempt_id or functions ? attempt_id then raise exception 'Managed cancellation identity conflict'; end if;
     if not (state->'cancellations' ? attempt_id) then
       if (select count(*) from jsonb_object_keys(state->'cancellations'))>=3 then raise exception 'Managed cancellation observation limit'; end if;
       state:=jsonb_set(state,array['cancellations',attempt_id],jsonb_build_object('kind','cancel'));
       changed:=run.provider_response_id is not null;
     end if;
   end if;
   update public.workspace_ai_runs set cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()),usage=jsonb_build_object('managed',state) where id=p_id;
   return jsonb_build_object('dispatch',changed,'retainExposure',true);
 end if;
 attempt_id:=p_payload->>'attemptId';
 if attempt_id is null or attempt_id !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'Invalid managed attempt identity'; end if;
 attempt:=attempts->attempt_id;
 if p_action='claim' then
   if p_payload->>'kind' is null or p_payload->>'kind' not in ('start','continue','function')
     or p_payload->>'payloadHash' is null or p_payload->>'payloadHash' !~ '^[a-f0-9]{64}$' then
     raise exception 'Managed dispatch identity required'; end if;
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
     if (select count(*) from jsonb_object_keys(functions))>=3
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
   if (select count(*) from jsonb_object_keys(attempts))>=3
     or exists(select 1 from jsonb_each(attempts) e where e.value->>'outcome' in ('running','failed','canceled')) then
     raise exception 'Managed attempt limit or active turn'; end if;
   if (p_payload->>'kind'='start' and attempts<>'{}'::jsonb)
     or (p_payload->>'kind'='continue' and (attempts='{}'::jsonb or run.provider_response_id is null)) then
     raise exception 'Managed session continuation required'; end if;
   attempt:=jsonb_build_object('kind',p_payload->>'kind','payloadHash',p_payload->>'payloadHash','outcome','running','turnId',null,'sequence',0,'usage',null,'estimatedMicrodollars',null);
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
 update public.workspace_ai_runs set usage=jsonb_build_object('managed',state),
   provider_microdollars=greatest(provider_microdollars,retained,max_provider_microdollars)
 where id=p_id returning * into run;
 if run.provider_microdollars>run.max_provider_microdollars then update public.ai_credit_policy set enabled=false where id; end if;
 return jsonb_build_object('changed',changed,'estimateDeltaMicrodollars',case when changed then state->'estimateDeltaMicrodollars' else '0'::jsonb end,'retainExposure',true);
end $$;
revoke all on function public.managed_workspace_ai_accounting(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.managed_workspace_ai_accounting(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
