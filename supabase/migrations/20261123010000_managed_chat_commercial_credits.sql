-- Sales and commercial generation stay closed until a qualified policy, verified
-- subscription, exact Stripe pack and enabled wallet have been installed.
begin;
alter table public.ai_credit_policy add column managed_commercial_profile jsonb
  check (jsonb_typeof(managed_commercial_profile) = 'object');

create function public.has_current_paid_ai_period(p_org_id uuid,p_mode text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.ai_credit_subscription_bindings b
   join public.subscriptions s on s.user_id=b.owner_id and s.stripe_subscription_id=b.subscription_id
     and s.stripe_customer_id=b.customer_id and s.metadata->>'stripe_mode'=b.mode
   join public.ai_credit_allowance_grants g on g.subscription_id=b.subscription_id and g.mode=b.mode
   where b.org_id=p_org_id and b.mode=p_mode and s.status='active'
     and g.period_start<=now() and now()<g.period_end)
 and not exists (
   select 1 from public.ai_credit_lots lot where lot.org_id=p_org_id
     and split_part(lot.operation_key,':',1) in ('stripe-credit','stripe-allowance')
     and split_part(lot.operation_key,':',2)=case p_mode when 'test' then 'live' when 'live' then 'test' end
     and (lot.expires_at is null or lot.expires_at>now())
     and lot.credits>(select coalesce(sum(e.credits),0) from public.ai_credit_entries e where e.lot_id=lot.id))
$$;
revoke all on function public.has_current_paid_ai_period(uuid,text) from public,anon,authenticated,service_role;

alter function public.read_ai_credit_purchases(uuid,uuid,text) rename to read_ai_credit_purchases_before_commercial;
create function public.read_ai_credit_purchases(p_org_id uuid,p_actor_id uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; packs jsonb; eligible boolean;
begin
 result:=public.read_ai_credit_purchases_before_commercial(p_org_id,p_actor_id,p_mode);
 eligible:=p_org_id=p_actor_id and public.can_use_workspace_ai(p_org_id,p_actor_id)
   and public.has_current_paid_ai_period(p_org_id,p_mode);
 select coalesce(jsonb_agg(pack),'[]'::jsonb) into packs from jsonb_array_elements(result->'packs') pack
   where eligible or not (pack @> '{"credits":1000,"amount":1000,"currency":"usd"}');
 return result||jsonb_build_object('packs',packs,'canPurchase',p_org_id=p_actor_id and
   (jsonb_array_length(packs)>0 or exists(select 1 from jsonb_array_elements(result->'orders') ord where ord->>'status'='pending'
     and (eligible or not (ord @> '{"credits":1000,"amount":1000,"currency":"usd"}')))));
end $$;

alter function public.prepare_ai_credit_purchase(uuid,uuid,uuid,text,text,text) rename to prepare_ai_credit_purchase_before_commercial;
create function public.prepare_ai_credit_purchase(p_id uuid,p_org_id uuid,p_actor_id uuid,p_pack text,p_mode text,p_return_url text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare purchase jsonb;
begin
 purchase:=public.prepare_ai_credit_purchase_before_commercial(p_id,p_org_id,p_actor_id,p_pack,p_mode,p_return_url);
 -- Legacy settings packs retain their existing permissions and terms. The
 -- self-service commercial offer requires a verified, current paid period.
 if purchase @> '{"credits":1000,"amount":1000,"currency":"usd"}' and not public.has_current_paid_ai_period(p_org_id,p_mode)
   then raise exception 'An eligible paid organization owner is required' using errcode='42501'; end if;
 return purchase;
end $$;
revoke all on function public.read_ai_credit_purchases_before_commercial(uuid,uuid,text),
 public.prepare_ai_credit_purchase_before_commercial(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.read_ai_credit_purchases(uuid,uuid,text),
 public.prepare_ai_credit_purchase(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.read_ai_credit_purchases(uuid,uuid,text),
 public.prepare_ai_credit_purchase(uuid,uuid,uuid,text,text,text) to service_role;

alter function public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb) rename to workspace_ai_managed_chat_admit_before_commercial;
create function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare profile jsonb; result jsonb;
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
   or not public.has_current_paid_ai_period(p_org_id,profile->>'mode') then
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
 result:=public.workspace_ai_managed_chat_admit_before_commercial(p_id,p_org_id,p_actor_id,
   jsonb_set(p_payload,'{memberBillingEnabled}','false'));
 if result->>'state'='reserved' then
   update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting}',
     (usage#>'{managed,accounting}') || jsonb_build_object('commercialProfile',profile,'memberBilling','pending_usage')) where id=p_id;
 end if;
 return result;
end $$;

alter function public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb) rename to workspace_ai_managed_chat_claim_before_commercial;
create function public.workspace_ai_managed_chat_claim_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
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
   closed:=profile is distinct from current_profile or not public.has_current_paid_ai_period(p_org_id,profile->>'mode')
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

alter function public.workspace_ai_managed_chat_record_locked(uuid,uuid,uuid,jsonb) rename to workspace_ai_managed_chat_record_before_commercial;
create function public.workspace_ai_managed_chat_record_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior public.workspace_ai_runs; run public.workspace_ai_runs; result jsonb; accounting jsonb;
 charge integer; remaining integer; allocation record; debit integer; member_state text; settled timestamptz;
begin
 select * into prior from public.workspace_ai_runs where id=p_id for update;
 -- Retain the existing authorized result, message, revision, observation and
 -- provider-liability owner. Everything below is in its transaction.
 result:=public.workspace_ai_managed_chat_record_before_commercial(p_id,p_org_id,p_actor_id,p_payload);
 if prior.usage#>'{managed,accounting,commercialProfile}' is null then return result; end if;
 select * into strict run from public.workspace_ai_runs where id=p_id;
 accounting:=run.usage#>'{managed,accounting}';
 if prior.settled_at is not null then
   charge:=prior.charged_credits; settled:=prior.settled_at;
   member_state:=prior.usage#>>'{managed,accounting,memberBilling}';
 elsif run.status in ('failed','canceled') then
   charge:=0; settled:=run.settled_at; member_state:='zero';
 elsif accounting->>'estimatedMicrodollars' is null or (accounting->>'estimatedMicrodollars')::numeric>run.max_provider_microdollars then
   charge:=null; settled:=null; member_state:='pending_usage';
 else
   charge:=ceil((accounting->>'estimatedMicrodollars')::numeric/(run.tariff->>'microdollarsPerCredit')::numeric);
   remaining:=charge;
   for allocation in select r.* from public.ai_credit_reservations r join public.ai_credit_lots l on l.id=r.lot_id
     where r.run_id=p_id order by l.expires_at asc nulls last,l.created_at,l.id loop
     debit:=least(remaining,allocation.credits);
     if debit>0 then insert into public.ai_credit_entries(run_id,lot_id,credits) values(p_id,allocation.lot_id,debit); end if;
     remaining:=remaining-debit;
   end loop;
   if remaining<>0 then raise exception 'AI reservation mismatch'; end if;
   settled:=run.settled_at; member_state:='settled';
 end if;
 update public.workspace_ai_runs set charged_credits=charge,settled_at=settled,
   usage=jsonb_set(usage,'{managed,accounting,memberBilling}',to_jsonb(member_state)) where id=p_id;
 return result||jsonb_build_object('memberBilling',member_state);
end $$;
revoke all on function public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_record_locked(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_claim_locked(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_claim_before_commercial(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_admit_before_commercial(uuid,uuid,uuid,jsonb),
 public.workspace_ai_managed_chat_record_before_commercial(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
