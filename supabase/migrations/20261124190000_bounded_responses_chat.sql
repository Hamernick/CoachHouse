-- A paid Responses turn owns the existing credit reservation and result receipt.
-- No production profile is installed by this migration.
begin;
alter table public.ai_credit_policy add column bounded_responses_profile jsonb
  check (jsonb_typeof(bounded_responses_profile)='object');

create unique index workspace_ai_bounded_response_unique on public.workspace_ai_runs(provider_response_id)
 where target->>'runtime'='bounded_responses_chat' and provider_response_id is not null;

-- Keep legacy receipt and run writers from assuming that a lost response can be
-- retried or settled. Organization closure can still durably request Stop and
-- retire content that has independently passed its measured-settlement checks.
create function public.guard_workspace_bounded_chat() returns trigger
language plpgsql security definer set search_path='' as $$
declare run_id uuid; bounded boolean;
begin
 if tg_table_name='workspace_ai_result_receipts' then
   run_id:=new.run_id;
   select target->>'runtime'='bounded_responses_chat' into bounded from public.workspace_ai_runs where id=run_id;
 else
   run_id:=new.id;
   bounded:=new.target->>'runtime'='bounded_responses_chat';
   if tg_op='UPDATE' then
     bounded:=coalesce(bounded,false) or coalesce(old.target->>'runtime'='bounded_responses_chat',false);
     if bounded and old.cancel_requested_at is null and new.cancel_requested_at is not null
       and (to_jsonb(new)-'cancel_requested_at')=(to_jsonb(old)-'cancel_requested_at') then return new;end if;
     if bounded and to_jsonb(new)->>'content_retired_at' is not null then
       if public.closure_ai_run_projection_allowed(to_jsonb(old),to_jsonb(new)) then return new;end if;
     end if;
   end if;
 end if;
 if bounded and current_setting('coach_house.bounded_responses_run',true) is distinct from run_id::text then
   raise exception 'Bounded Responses command required' using errcode='42501';end if;
 return new;
end $$;
revoke all on function public.guard_workspace_bounded_chat() from public,anon,authenticated,service_role;
create trigger workspace_ai_bounded_chat_guard before insert or update on public.workspace_ai_runs
 for each row execute function public.guard_workspace_bounded_chat();
create trigger workspace_ai_bounded_receipt_guard before insert on public.workspace_ai_result_receipts
 for each row execute function public.guard_workspace_bounded_chat();

-- Background creation may resolve after the normal age-based recovery window.
-- Only the original provider receipt or explicit accounting disposition may
-- resolve its exposure. Keep the installed legacy branches and privileges.
do $$
declare definition text; needle text:='and r.target->>''runtime'' is distinct from ''managed_chat'' and (';
begin
 definition:=pg_get_functiondef('public.recover_workspace_ai_runs(uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
   raise exception 'Unexpected legacy AI recovery definition';end if;
 execute replace(definition,needle,
   'and r.target->>''runtime'' is distinct from ''managed_chat'' and r.target->>''runtime'' is distinct from ''bounded_responses_chat'' and (');
end $$;

-- Deploy-time project/mode must match both the application pin and the locked
-- policy row. Every other financial and metering term is fixed here.
create function public.workspace_bounded_chat_profile(p_project text,p_mode text) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id','responses-plain-gpt5mini-v1','mode',p_mode,'providerProjectId',p_project,
   'maxInputTokens',272000,'maxOutputTokens',2048,'maximumProviderExposureMicrodollars',72096,'maxCredits',15,
   'tariff',jsonb_build_object('version','responses-plain-gpt5mini-v1','model','gpt-5-mini-2025-08-07',
   'inputMicrodollarsPerMillion',250000,'cachedMicrodollarsPerMillion',25000,'outputMicrodollarsPerMillion',2000000,
   'microdollarsPerCredit',5000))
$$;
revoke all on function public.workspace_bounded_chat_profile(text,text) from public,anon,authenticated,service_role;

create function public.manage_workspace_bounded_chat(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' set coach_house.bounded_responses_run='' as $$
declare
 run public.workspace_ai_runs; parent public.workspace_ai_runs; policy public.ai_credit_policy;
 profile jsonb; binding jsonb; target jsonb; conversation jsonb; result jsonb; terminal_usage jsonb;
 actorless boolean; paid_period boolean; claim_authorized boolean:=true; claimed boolean:=false; previous_mode text; reason text; stored_status text; proposal text;
 response_id text:=p_payload->>'providerResponseId'; project_id text; stripe_mode text;
 request_hash text:=p_payload->>'requestHash'; nonce text:=p_payload->>'correlationNonce';
 chat_root_id uuid; parent_id uuid; turn_no integer; input_count integer; cached_count integer; output_count integer;
 cost bigint; charge integer; token_key text; state jsonb:=jsonb_build_object('runId',p_id);
begin
 if auth.role() is distinct from 'service_role' or current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Bounded chat service required' using errcode='42501';end if;
 if p_action is null or p_action not in ('reserve','claim','bind','unknown','stop','read_recovery','settle')
   or p_id is null or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>20000 then
   raise exception 'Invalid bounded chat command' using errcode='22023';end if;
 actorless:=p_action in ('read_recovery','settle');
 if actorless then
   if p_org_id is not null or p_actor_id is not null then
     raise exception 'Invalid provider recovery scope' using errcode='22023';end if;
 elsif p_org_id is null or p_actor_id is null or p_actor_id is distinct from public.organization_activity_actor_id() then
   raise exception 'Bounded chat actor denied' using errcode='42501';
 end if;
 select * into run from public.workspace_ai_runs where id=p_id;
 if p_action<>'reserve' and (run.id is null or run.target->>'runtime' is distinct from 'bounded_responses_chat') then
   if p_action='stop' or actorless then return state||jsonb_build_object('state','not_bounded');end if;
   raise exception 'Bounded chat run unavailable' using errcode='42501';
 end if;
 if not actorless and run.id is not null and (run.org_id<>p_org_id or run.actor_id<>p_actor_id) then
   raise exception 'Bounded chat owner denied' using errcode='42501';end if;

 -- Identical lock order to canonical credit admission. The actor access check
 -- also locks the organization and canvas before generation may disclose text.
 if p_action in ('reserve','claim') then
   target:=case when p_action='reserve' then p_payload->'target' else run.target end;
   begin
     perform public.assert_workspace_ai_admission(p_org_id,p_actor_id,target);
   exception when insufficient_privilege then
     if p_action='reserve' then raise;end if;
     claim_authorized:=false;
     perform 1 from public.organizations where user_id=p_org_id for share;
   end;
 elsif run.id is not null then
   perform 1 from public.organizations where user_id=run.org_id for share;
 end if;
 select * into policy from public.ai_credit_policy where id for update;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 perform set_config('coach_house.bounded_responses_run',p_id::text,true);
 if p_action='reserve' then
   if jsonb_typeof(target) is distinct from 'object'
     or target-array['runtime','kind','mode','organizationId','userId','canvasId','revision','conversation']<>'{}'
     or target->>'runtime' is distinct from 'bounded_responses_chat' or target->>'kind' is distinct from 'particle_research'
     or target->>'mode' is distinct from 'new_objective' or target->>'organizationId' is distinct from p_org_id::text
     or target->>'userId' is distinct from p_actor_id::text or jsonb_typeof(target->'revision') is distinct from 'number'
     or target->>'revision' !~ '^[0-9]{1,10}$'
     or request_hash is null or request_hash !~ '^[a-f0-9]{64}$'
     or nonce is null or nonce !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
     or jsonb_typeof(p_payload->'prompt') is distinct from 'string'
     or length(trim(p_payload->>'prompt')) not between 1 and 2000 then
     raise exception 'Invalid bounded chat identity' using errcode='22023';end if;
   if run.id is not null then
     if run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.request_hash is distinct from request_hash
       or run.target is distinct from target or run.prompt is distinct from p_payload->>'prompt'
       or run.usage#>'{boundedResponses,profile}' is distinct from p_payload->'profile' then
       raise exception 'Bounded chat reservation identity conflict' using errcode='40001';end if;
     return state||jsonb_build_object('state','existing','dispatch',false,'status',run.status);
   end if;
   conversation:=target->'conversation';
   if jsonb_typeof(conversation) is distinct from 'object'
     or conversation-array['id','parentId','turn','draftRevision']<>'{}'
     or not(conversation ? 'parentId') or conversation->'draftRevision' is distinct from '0'::jsonb
     or jsonb_typeof(conversation->'turn') is distinct from 'number'
     or conversation->>'turn' !~ '^(1[0-2]|[1-9])$' or conversation->>'id' is null then
     raise exception 'Invalid bounded chat conversation' using errcode='22023';end if;
   chat_root_id:=(conversation->>'id')::uuid; parent_id:=(conversation->>'parentId')::uuid; turn_no:=(conversation->>'turn')::integer;
   if parent_id is null then
     if chat_root_id<>p_id or turn_no<>1 then raise exception 'Bounded chat root conflict' using errcode='40001';end if;
   else
     select * into parent from public.workspace_ai_runs where id=parent_id for share;
     if parent.id is null or parent.org_id<>p_org_id or parent.actor_id<>p_actor_id or parent.settled_at is null
       or parent.target->>'runtime' is distinct from 'bounded_responses_chat'
       or parent.target#>>'{conversation,id}' is distinct from chat_root_id::text
       or (parent.target#>>'{conversation,turn}')::integer+1<>turn_no
       or parent.target->'revision' is distinct from target->'revision'
       or parent.target->'canvasId' is distinct from target->'canvasId'
       or exists(select 1 from public.workspace_research_chats chat where chat.root_id=chat_root_id and chat.deleted_at is not null)
       or exists(select 1 from public.workspace_ai_runs child where child.org_id=p_org_id and child.actor_id=p_actor_id
           and child.target->>'runtime'='bounded_responses_chat' and child.target#>>'{conversation,parentId}'=parent_id::text) then
       raise exception 'Bounded chat conversation changed' using errcode='40001';end if;
   end if;

   profile:=policy.bounded_responses_profile; stripe_mode:=profile->>'mode'; project_id:=profile->>'providerProjectId';
   if not coalesce(policy.enabled,false) or stripe_mode is null or stripe_mode not in ('test','live') or project_id is null
     or project_id !~ '^proj_[A-Za-z0-9_-]{1,120}$'
     or profile is distinct from public.workspace_bounded_chat_profile(project_id,stripe_mode)
     or profile is distinct from p_payload->'profile' or not public.ai_credit_mode_isolated(p_org_id,stripe_mode) then
     return state||jsonb_build_object('state','denied','reason','ai_disabled','dispatch',false);end if;
   if (parent_id is not null and parent.usage#>>'{boundedResponses,profile,providerProjectId}' is distinct from project_id)
     or (parent_id is not null and parent.usage#>>'{boundedResponses,profile,mode}' is distinct from stripe_mode) then
     raise exception 'Bounded chat provider scope changed' using errcode='40001';end if;
   if public.workspace_ai_provider_exposure(null) is null or public.workspace_ai_provider_exposure(p_org_id) is null then
     return state||jsonb_build_object('state','denied','reason','provider_exposure_unknown','dispatch',false);end if;
   perform public.refresh_ai_credit_allowance(p_org_id,stripe_mode);
   paid_period:=public.has_current_paid_ai_period(p_org_id,stripe_mode);
   if not paid_period and not exists(select 1 from public.ai_credit_purchase_orders o
     where o.org_id=p_org_id and o.mode=stripe_mode and o.paid_at is not null and not public.ai_credit_lot_restricted(o.lot_id)) then
     return state||jsonb_build_object('state','denied','reason','ai_disabled','dispatch',false);end if;
   if p_actor_id<>p_org_id and not exists(select 1 from public.ai_credit_member_limits where org_id=p_org_id and member_id=p_actor_id) then
     return state||jsonb_build_object('state','denied','reason','usage_limit','dispatch',false);end if;
   previous_mode:=current_setting('coach_house.ai_purchase_only_mode',true);
   if not paid_period then perform set_config('coach_house.ai_purchase_only_mode',stripe_mode,true);end if;
   begin
     result:=public.reserve_workspace_ai_research_run(p_id,p_org_id,p_actor_id,request_hash,target,p_payload->>'prompt',
       profile->'tariff',(profile->>'maxCredits')::integer,(profile->>'maximumProviderExposureMicrodollars')::integer);
   exception when raise_exception then
     reason:=case sqlerrm
       when 'Not enough AI credits' then 'credits_unavailable'
       when 'An AI request is already running' then 'capacity_busy'
       when 'AI provider exposure is unknown' then 'provider_exposure_unknown'
       when 'AI is not enabled for this organization' then 'ai_disabled'
       when 'AI provider safety limits are not configured' then 'ai_disabled'
       when 'AI request exceeds limits' then 'ai_disabled'
       when 'AI daily service limit reached' then 'usage_limit'
       when 'Organization daily AI service limit reached' then 'usage_limit'
       when 'AI daily member limit reached' then 'usage_limit'
       when 'AI hourly request limit reached' then 'usage_limit'
       when 'Organization monthly AI credit limit reached' then 'usage_limit'
       when 'Your monthly AI credit limit reached' then 'usage_limit' end;
     if reason is null then raise;end if;
   end;
   if not paid_period then perform set_config('coach_house.ai_purchase_only_mode',coalesce(previous_mode,''),true);end if;
   if reason is not null then return state||jsonb_build_object('state','denied','reason',reason,'dispatch',false);end if;
   if result->'created' is distinct from 'true'::jsonb then raise exception 'Bounded chat reserve was not created';end if;
   update public.workspace_ai_runs set usage=jsonb_build_object('boundedResponses',jsonb_build_object(
     'profile',profile,'correlationNonce',nonce,'dispatched',false)) where id=p_id;
   return state||jsonb_build_object('state','reserved','dispatch',false,'status','reserved');
 end if;

 -- The preliminary read cannot authorize a changed/retired run.
 if run.id is null or run.target->>'runtime' is distinct from 'bounded_responses_chat' then
   if p_action='stop' or actorless then return state||jsonb_build_object('state','not_bounded');end if;
   raise exception 'Bounded chat run unavailable' using errcode='42501';
 end if;
 binding:=run.usage->'boundedResponses'; profile:=binding->'profile'; stripe_mode:=profile->>'mode';
 state:=state||jsonb_build_object('status',run.status,'providerResponseId',run.provider_response_id);
 if p_action='stop' then
   state:=state||jsonb_build_object('providerProjectId',profile->>'providerProjectId');
   if run.settled_at is not null then return state||jsonb_build_object('state','existing');end if;
   if run.status='reserved' then
     update public.workspace_ai_runs set cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()) where id=p_id;
     perform public.settle_workspace_ai_run(p_id,'canceled',0,0,null,run.usage,null);
     return state||jsonb_build_object('state','stopped','status','canceled');
   end if;
   update public.workspace_ai_runs set cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()) where id=p_id;
   return state||jsonb_build_object('state','stopped');
 end if;
 if p_action in ('claim','bind','unknown') and run.request_hash is distinct from request_hash then
   raise exception 'Bounded chat request hash changed' using errcode='40001';end if;
 if p_action='claim' then
   if run.status<>'reserved' or binding->'dispatched' is distinct from 'false'::jsonb then
     return state||jsonb_build_object('state','existing','dispatch',false);end if;
   if not claim_authorized or not coalesce(policy.enabled,false) or policy.bounded_responses_profile is distinct from profile
     or exists (select 1 from public.workspace_research_chats chat
       where chat.root_id=(run.target#>>'{conversation,id}')::uuid and chat.deleted_at is not null)
     or not public.ai_credit_mode_isolated(run.org_id,stripe_mode)
     or public.workspace_ai_provider_exposure(null) is null or public.workspace_ai_provider_exposure(run.org_id) is null
     or public.workspace_ai_provider_exposure(null)>policy.daily_provider_microdollars
     or policy.org_daily_provider_microdollars is null
     or public.workspace_ai_provider_exposure(run.org_id)>policy.org_daily_provider_microdollars
     or exists(select 1 from public.ai_credit_reservations r where r.run_id=p_id and public.ai_credit_lot_restricted(r.lot_id))
     or (not public.has_current_paid_ai_period(run.org_id,stripe_mode) and exists(
       select 1 from public.ai_credit_reservations r where r.run_id=p_id
         and not public.is_settled_ai_purchase(r.lot_id,run.org_id,stripe_mode)
         and not exists(select 1 from public.ai_credit_allowance_grants g join public.ai_credit_subscription_bindings b using(mode,subscription_id)
           where g.lot_id=r.lot_id and b.org_id=run.org_id and b.mode=stripe_mode
             and g.period_start<=run.created_at and run.created_at<g.period_end and g.period_end<=now())))
     or exists(select 1 from public.ai_credit_wallets w where w.org_id=run.org_id
         and public.workspace_ai_monthly_usage(run.org_id)>w.monthly_credit_limit)
     or exists(select 1 from public.ai_credit_member_limits l where l.org_id=run.org_id and l.member_id=run.actor_id
         and public.workspace_ai_monthly_usage(run.org_id,run.actor_id)>l.monthly_credit_limit)
     or (run.actor_id<>run.org_id and not exists(select 1 from public.ai_credit_member_limits where org_id=run.org_id and member_id=run.actor_id)) then
     claimed:=false;
   else
     claimed:=public.claim_workspace_ai_run(p_id,p_actor_id);
   end if;
   if not claimed then
     perform public.settle_workspace_ai_run(p_id,'canceled',0,0,null,run.usage,null);
     return state||jsonb_build_object('state','denied','status','canceled','reason','admission_closed','dispatch',false);
   end if;
   update public.workspace_ai_runs set usage=jsonb_set(usage,'{boundedResponses,dispatched}','true'),
     provider_cost_state='unconfirmed' where id=p_id;
   return state||jsonb_build_object('state','claimed','status','running','dispatch',true);
 end if;
 if binding->'dispatched' is distinct from 'true'::jsonb then
   if actorless then return state||jsonb_build_object('state','denied','reason','receipt_mismatch');end if;
   raise exception 'Bounded chat input not claimed' using errcode='42501';
 end if;
 if p_action='unknown' then
   if run.settled_at is not null then return state||jsonb_build_object('state','existing');end if;
   update public.workspace_ai_runs set status='reconciling' where id=p_id;
   return state||jsonb_build_object('state','pending','status','reconciling');
 end if;
 if response_id is null or response_id !~ '^resp_[A-Za-z0-9_-]{1,190}$'
   or (run.provider_response_id is not null and run.provider_response_id is distinct from response_id)
   or (actorless and (profile->>'providerProjectId' is distinct from p_payload->>'providerProjectId'
     or run.request_hash is distinct from request_hash or binding->>'correlationNonce' is distinct from nonce)) then
   return state||jsonb_build_object('state','denied','reason','receipt_mismatch');
 end if;
 if p_action='bind' then
   if run.settled_at is not null then return state||jsonb_build_object('state','existing');end if;
   perform public.correlate_workspace_ai_response(p_id,response_id);
   return state||jsonb_build_object('state','bound','providerResponseId',response_id);
 end if;
 if run.settled_at is not null then
   return state||jsonb_build_object('state','settled','credits',run.charged_credits);
 end if;
 if p_action='read_recovery' then
   return state||jsonb_build_object('state','pending');
 end if;

 -- The server already verified the provider event and retrieved this ID in the
 -- pinned project. No supplied dollar amount, tariff or credit debit is trusted.
 stored_status:=p_payload->>'providerStatus';
 if stored_status is null or stored_status not in ('completed','failed','cancelled','canceled','incomplete') then
   return state||jsonb_build_object('state','pending');end if;
 perform public.correlate_workspace_ai_response(p_id,response_id);
 foreach token_key in array array['inputTokens','cachedInputTokens','outputTokens'] loop
   if jsonb_typeof(p_payload->token_key) is distinct from 'number'
     or (p_payload->>token_key) !~ '^[0-9]{1,9}$' then
     update public.workspace_ai_runs set status='reconciling' where id=p_id;
     return state||jsonb_build_object('state','pending','status','reconciling','providerResponseId',response_id);
   end if;
 end loop;
 input_count:=(p_payload->>'inputTokens')::integer; cached_count:=(p_payload->>'cachedInputTokens')::integer;
 output_count:=(p_payload->>'outputTokens')::integer;
 if cached_count>input_count then
   update public.workspace_ai_runs set status='reconciling' where id=p_id;
   return state||jsonb_build_object('state','pending','status','reconciling','providerResponseId',response_id);
 end if;
 cost:=ceil(((input_count-cached_count)*(run.tariff->>'inputMicrodollarsPerMillion')::numeric
   +cached_count*(run.tariff->>'cachedMicrodollarsPerMillion')::numeric
   +output_count*(run.tariff->>'outputMicrodollarsPerMillion')::numeric)/1000000);
 if input_count>(profile->>'maxInputTokens')::integer or output_count>(profile->>'maxOutputTokens')::integer
   or cost>run.max_provider_microdollars then
   update public.workspace_ai_runs set status='reconciling',provider_microdollars=greatest(provider_microdollars,cost) where id=p_id;
   update public.ai_credit_policy set bounded_responses_profile=null where id;
   return state||jsonb_build_object('state','pending','status','reconciling','reason','provider_bound_exceeded','providerResponseId',response_id);
 end if;
 if run.cancel_requested_at is not null or stored_status in ('cancelled','canceled') then
   stored_status:='canceled';
 elsif stored_status='completed' and jsonb_typeof(p_payload->'outputText')='string'
   and length(trim(p_payload->>'outputText')) between 1 and 1500
   and public.can_read_workspace_ai(run.org_id,run.actor_id)
   and public.workspace_canvas_actor_can(run.org_id,coalesce(run.target->>'canvasId','default'),run.actor_id,'view')
   and not exists(select 1 from public.workspace_research_chats chat
       where chat.root_id=(run.target#>>'{conversation,id}')::uuid and chat.deleted_at is not null) then
   stored_status:='succeeded';
   proposal:=jsonb_build_object('responseKind','answer','title','Answer','summary',p_payload->>'outputText',
     'items','[]'::jsonb,'decisions','[]'::jsonb,'removeReferences','[]'::jsonb,'questions','[]'::jsonb,'sources','[]'::jsonb,
     'dependencies',jsonb_build_object('version',1,'contextFingerprint',run.request_hash,'records','[]'::jsonb),
     'runId',p_id,'target',run.target-array['runtime','kind','userId','conversation'])::text;
 else
   stored_status:='failed';
 end if;
 charge:=case when stored_status='succeeded' then ceil(cost/(run.tariff->>'microdollarsPerCredit')::numeric) else 0 end;
 terminal_usage:=run.usage||jsonb_build_object('input',input_count,'cachedInput',cached_count,'output',output_count);
 perform public.record_workspace_ai_result(p_id,stored_status,cost,charge,proposal,terminal_usage,response_id);
 perform public.settle_workspace_ai_run(p_id,stored_status,cost,charge,proposal,terminal_usage,response_id);
 return state||jsonb_build_object('state','settled','status',stored_status,'credits',charge,'providerResponseId',response_id);
end $$;
revoke all on function public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
