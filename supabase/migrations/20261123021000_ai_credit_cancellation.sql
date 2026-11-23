-- A prepaid invoice covers its verified interval. After it ends, managed chat
-- can still spend a settled, unrestricted purchase in the same Stripe mode.
begin;

create function public.ai_credit_mode_isolated(p_org_id uuid,p_mode text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(p_mode in ('test','live'),false) and not exists (
   select 1 from public.ai_credit_lots lot where lot.org_id=p_org_id
     and split_part(lot.operation_key,':',1) in ('stripe-credit','stripe-allowance')
     and split_part(lot.operation_key,':',2)=case p_mode when 'test' then 'live' else 'test' end
     and (lot.expires_at is null or lot.expires_at>now())
     and lot.credits>(select coalesce(sum(e.credits),0) from public.ai_credit_entries e where e.lot_id=lot.id))
$$;

create or replace function public.has_current_paid_ai_period(p_org_id uuid,p_mode text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.ai_credit_mode_isolated(p_org_id,p_mode) and exists (
   select 1 from public.ai_credit_subscription_bindings b
   join public.subscriptions s on s.user_id=b.owner_id and s.stripe_subscription_id=b.subscription_id
     and s.stripe_customer_id=b.customer_id and s.metadata->>'stripe_mode'=b.mode
   where b.org_id=p_org_id and b.mode=p_mode and s.status in ('active','canceled')
     and exists(select 1 from public.verified_ai_credit_periods p
       where p.subscription_id=b.subscription_id and p.mode=b.mode and p.period_start<=now() and now()<p.period_end))
$$;

create function public.is_settled_ai_purchase(p_lot_id uuid,p_org_id uuid,p_mode text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ai_credit_purchase_orders o
   where o.lot_id=p_lot_id and o.org_id=p_org_id and o.mode=p_mode and o.paid_at is not null)
$$;

revoke all on function public.ai_credit_mode_isolated(uuid,text),public.is_settled_ai_purchase(uuid,uuid,text)
  from public,anon,authenticated,service_role;

-- Restrict only the nested allocation for a purchased-only managed turn.
-- All existing closure, policy, cap, concurrency and payment-hold checks stay
-- in the original reservation chain (including intervening migrations).
do $$
declare
 definition text:=pg_get_functiondef('public.reserve_workspace_ai_run_service_limits(uuid,uuid,uuid,text,jsonb,text,jsonb,integer,integer)'::regprocedure);
 needle constant text:='and not public.ai_credit_lot_restricted(l.id)';
begin
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
   raise exception 'Unexpected credit allocation definition'; end if;
 execute replace(definition,needle,needle||
   $filter$
      and (nullif(current_setting('coach_house.ai_purchase_only_mode',true),'') is null
        or public.is_settled_ai_purchase(l.id,p_org_id,current_setting('coach_house.ai_purchase_only_mode',true)))$filter$);
end $$;

create or replace function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare profile jsonb; result jsonb; paid_period boolean; previous_mode text;
begin
 if p_payload->'memberBillingEnabled' is distinct from 'true'::jsonb then
   return public.workspace_ai_managed_chat_admit_before_commercial(p_id,p_org_id,p_actor_id,p_payload);
 end if;
 select managed_commercial_profile into profile from public.ai_credit_policy where id for update;
 if profile is null or p_payload->>'sessionSpendLimitCents' is null or p_payload ? 'staging' or profile->>'mode' not in ('test','live')
   or profile->>'configurationHash' is distinct from p_payload->>'configurationHash'
   or profile->>'boundEvidence' is distinct from p_payload->>'boundEvidence'
   or profile->'maximumProviderExposureMicrodollars' is distinct from p_payload->'maximumProviderExposureMicrodollars'
   or profile->'sessionSpendLimitCents' is distinct from p_payload->'sessionSpendLimitCents'
   or profile->'tariff' is distinct from p_payload->'tariff'
   or (p_payload->>'sessionSpendLimitCents')::numeric not between 1 and (p_payload->>'maximumProviderExposureMicrodollars')::numeric/10000
   or (p_payload->>'maxCredits')::integer not between 1 and 125
   or (p_payload->>'maxCredits')::integer is distinct from
      ceil((p_payload->>'maximumProviderExposureMicrodollars')::numeric / (p_payload->'tariff'->>'microdollarsPerCredit')::numeric)
   or not public.ai_credit_mode_isolated(p_org_id,profile->>'mode') then
   return jsonb_build_object('state','denied','runId',p_id,'reason','ai_disabled');
 end if;
 perform public.refresh_ai_credit_allowance(p_org_id,profile->>'mode');
 paid_period:=public.has_current_paid_ai_period(p_org_id,profile->>'mode');
 if not paid_period and not exists(select 1 from public.ai_credit_purchase_orders o
   where o.org_id=p_org_id and o.mode=profile->>'mode' and o.paid_at is not null and not public.ai_credit_lot_restricted(o.lot_id)) then
   return jsonb_build_object('state','denied','runId',p_id,'reason','ai_disabled');
 end if;
 if p_actor_id<>p_org_id and not exists(select 1 from public.ai_credit_member_limits
   where org_id=p_org_id and member_id=p_actor_id) then
   return jsonb_build_object('state','denied','runId',p_id,'reason','usage_limit');
 end if;
 if p_payload->>'parentRunId' is not null and not exists(select 1 from public.workspace_ai_runs parent
   where parent.id=(p_payload->>'parentRunId')::uuid and parent.org_id=p_org_id and parent.actor_id=p_actor_id
     and parent.usage#>'{managed,accounting,commercialProfile}'=profile) then
   return jsonb_build_object('state','denied','runId',p_id,'reason','ai_disabled');
 end if;
 -- Reuse the same locked, finite-risk admission and lot allocation as the
 -- original unpaid qualification. Its staging exception is unreachable here.
 if not paid_period then
   previous_mode:=current_setting('coach_house.ai_purchase_only_mode',true);
   perform set_config('coach_house.ai_purchase_only_mode',profile->>'mode',true);
 end if;
 result:=public.workspace_ai_managed_chat_admit_before_commercial(p_id,p_org_id,p_actor_id,
   jsonb_set(p_payload,'{memberBillingEnabled}','false'));
 if not paid_period then perform set_config('coach_house.ai_purchase_only_mode',coalesce(previous_mode,''),true); end if;
 if result->>'state'='reserved' then
   update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting}',
     (usage#>'{managed,accounting}') || jsonb_build_object('commercialProfile',profile,'memberBilling','pending_usage')) where id=p_id;
 end if;
 return result;
end $$;

create or replace function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; profile jsonb; current_profile jsonb; result jsonb; closed boolean;
begin
 select managed_commercial_profile into current_profile from public.ai_credit_policy where id for update;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 profile:=run.usage#>'{managed,accounting,commercialProfile}';
 if profile is null then return public.workspace_ai_managed_chat_claim_before_commercial(p_id,p_org_id,p_actor_id,p_payload); end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or run.org_id<>p_org_id or run.actor_id<>p_actor_id then raise exception 'Managed chat actor denied' using errcode='42501'; end if;
 if p_payload->>'kind'='cancel' and run.status in ('succeeded','failed','canceled') then
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);
 end if;
 if p_payload->>'kind'='cancel' and run.status='reserved' and not ((run.usage#>'{managed,dispatch}') ? 'input') then
   if p_payload->>'operationId' is null or p_payload->>'operationId' !~ '^[a-fA-F0-9-]{36}$' then raise exception 'Managed chat stop identity invalid'; end if;
   update public.workspace_ai_runs set status='canceled',cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()),
     charged_credits=0,provider_microdollars=0,provider_cost_state='measured',settled_at=clock_timestamp(),
     usage=jsonb_set(usage,'{managed,accounting,memberBilling}','"zero"') where id=p_id;
   return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);
 end if;
 if p_payload->>'kind' in ('start','continue') and run.status='reserved' and not ((run.usage#>'{managed,dispatch}') ? 'input') then
   -- A continuation already references its existing session, but until its
   -- input is claimed this turn cannot have generated any provider expense.
   closed:=profile is distinct from current_profile or not public.ai_credit_mode_isolated(p_org_id,profile->>'mode')
     or (not public.has_current_paid_ai_period(p_org_id,profile->>'mode') and exists (
       select 1 from public.ai_credit_reservations r where r.run_id=p_id
         and not public.is_settled_ai_purchase(r.lot_id,p_org_id,profile->>'mode')
         and not exists(select 1 from public.ai_credit_allowance_grants g
           join public.ai_credit_subscription_bindings b using(mode,subscription_id)
           where g.lot_id=r.lot_id and b.org_id=p_org_id and b.mode=profile->>'mode'
             and g.period_start<=run.created_at and run.created_at<g.period_end and g.period_end<=now())))
     or exists(select 1 from public.ai_credit_reservations r where r.run_id=p_id and public.ai_credit_lot_restricted(r.lot_id))
     or exists(select 1 from public.ai_credit_wallets w where w.org_id=p_org_id
       and public.workspace_ai_monthly_usage(p_org_id)>w.monthly_credit_limit)
     or exists(select 1 from public.ai_credit_member_limits l where l.org_id=p_org_id and l.member_id=p_actor_id
       and public.workspace_ai_monthly_usage(p_org_id,p_actor_id)>l.monthly_credit_limit)
     or (p_actor_id<>p_org_id and not exists(select 1 from public.ai_credit_member_limits where org_id=p_org_id and member_id=p_actor_id));
   if closed then result:=jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed');
   else result:=public.workspace_ai_managed_chat_claim_before_commercial(p_id,p_org_id,p_actor_id,p_payload); end if;
   if result->>'state'='denied' then
     update public.workspace_ai_runs set status='failed',charged_credits=0,provider_microdollars=0,provider_cost_state='measured',settled_at=clock_timestamp(),
       usage=jsonb_set(usage,'{managed,accounting,memberBilling}','"zero"') where id=p_id;
   end if;
   return result;
 end if;
 return public.workspace_ai_managed_chat_claim_before_commercial(p_id,p_org_id,p_actor_id,p_payload);
end $$;

commit;
