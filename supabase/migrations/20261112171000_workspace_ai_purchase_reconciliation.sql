-- Local time does not prove that an outstanding Checkout Session was unpaid.
-- Preserve immutable orders and the existing signed-payment fulfillment ledger.
begin;
alter table public.ai_credit_purchase_orders add column checkout_expired_at timestamptz;

-- Preserve the public closure guard by replacing only its delegated purchase owner.
create or replace function public.prepare_ai_credit_purchase_before_closure(p_id uuid,p_org_id uuid,p_actor_id uuid,p_pack text,p_mode text,p_return_url text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pack public.ai_credit_packs; purchase public.ai_credit_purchase_orders;
begin
  if p_org_id<>p_actor_id or not public.can_use_workspace_ai(p_org_id,p_actor_id) then
    raise exception 'Only the organization owner can buy credits' using errcode='42501'; end if;
  perform 1 from public.ai_credit_wallets where org_id=p_org_id and enabled for update;
  if not found or not exists(select 1 from public.ai_credit_policy where id and enabled) then raise exception 'AI is not enabled for this organization'; end if;
  if exists(select 1 from public.ai_credit_refill_attempts a join public.ai_credit_purchase_orders o on o.id=a.id
    where a.id=p_id or (o.org_id=p_org_id and o.mode=p_mode and a.state not in ('succeeded','failed','canceled'))) then
    raise exception 'Resolve the pending auto-refill before buying credits'; end if;
  select * into purchase from public.ai_credit_purchase_orders where id=p_id;
  if found then
    if purchase.org_id<>p_org_id or purchase.actor_id<>p_actor_id or purchase.pack_key<>p_pack or purchase.mode<>p_mode then raise exception 'Purchase identity conflict'; end if;
    return to_jsonb(purchase);
  end if;
  select * into pack from public.ai_credit_packs where key=p_pack and mode=p_mode and enabled;
  if not found then raise exception 'This credit pack is unavailable'; end if;
  -- Multiple clicks/tabs reuse a single pending order. Never start another charge
  -- to work around an uncertain network outcome.
  select * into purchase from public.ai_credit_purchase_orders where org_id=p_org_id and mode=p_mode
    and paid_at is null and checkout_expired_at is null and not exists(select 1 from public.ai_credit_refill_attempts a where a.id=ai_credit_purchase_orders.id) order by created_at desc limit 1;
  if found then
    if purchase.pack_key<>p_pack then raise exception 'Finish the pending credit purchase before choosing another pack'; end if;
    return to_jsonb(purchase);
  end if;
  insert into public.ai_credit_purchase_orders(id,org_id,actor_id,pack_key,mode,price_id,credits,amount,currency,return_url)
    values(p_id,p_org_id,p_actor_id,pack.key,pack.mode,pack.price_id,pack.credits,pack.amount,pack.currency,p_return_url)
    returning * into purchase;
  return to_jsonb(purchase);
end $$;

create or replace function public.read_ai_credit_purchases(p_org_id uuid,p_actor_id uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare packs jsonb; orders jsonb;
begin
  if not public.can_read_workspace_ai(p_org_id,p_actor_id) then raise exception 'AI access denied' using errcode='42501'; end if;
  if p_org_id<>p_actor_id then return jsonb_build_object('canPurchase',false,'packs','[]'::jsonb,'orders','[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('key',key,'credits',credits,'amount',amount,'currency',currency) order by amount),'[]')
    into packs from public.ai_credit_packs where enabled and mode=p_mode
    and exists(select 1 from public.ai_credit_wallets w join public.ai_credit_policy p on p.id where w.org_id=p_org_id and w.enabled and p.enabled);
  select coalesce(jsonb_agg(to_jsonb(o)),'[]') into orders from (
    select id,pack_key "packKey",credits,amount,currency,created_at,public.ai_credit_purchase_payment_issue(id) "paymentIssue",case when paid_at is not null then 'paid'
      when checkout_expired_at is not null then 'expired' else 'pending' end status
    from public.ai_credit_purchase_orders o where org_id=p_org_id and mode=p_mode and (o.paid_at is not null or not exists(select 1 from public.ai_credit_refill_attempts a where a.id=o.id)) order by (paid_at is null and checkout_expired_at is null) desc, created_at desc limit 10
  ) o;
  return jsonb_build_object('canPurchase',true,'packs',packs,'orders',orders,
    'organizationName',coalesce((select nullif(profile->>'name','') from public.organizations where user_id=p_org_id),'this organization'));
end $$;

-- Called only after the server retrieves the bound Stripe session and verifies
-- that it is expired/unpaid. Delayed payments still use the existing fulfillment
-- transaction and take precedence over this presentation/retry marker.
create function public.expire_ai_credit_purchase(p_id uuid,p_session text,p_mode text)
returns void language plpgsql security definer set search_path='' as $$
declare purchase public.ai_credit_purchase_orders;
begin
  select * into purchase from public.ai_credit_purchase_orders where id=p_id for update;
  if not found then raise exception 'Purchase unavailable'; end if;
  if purchase.mode is distinct from p_mode or p_session is null or p_session not like 'cs_%'
    or (purchase.checkout_session_id is not null and purchase.checkout_session_id<>p_session)
    or exists(select 1 from public.ai_credit_refill_attempts where id=p_id)
    then raise exception 'Checkout identity conflict'; end if;
  if purchase.paid_at is not null then return; end if;
  update public.ai_credit_purchase_orders set checkout_session_id=p_session,
    checkout_expired_at=coalesce(checkout_expired_at,now()) where id=p_id;
end $$;
revoke all on function public.prepare_ai_credit_purchase_before_closure(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.expire_ai_credit_purchase(uuid,text,text) from public,anon,authenticated;
grant execute on function public.expire_ai_credit_purchase(uuid,text,text) to service_role;
commit;
