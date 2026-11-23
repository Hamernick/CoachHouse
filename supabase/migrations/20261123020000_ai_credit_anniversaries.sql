-- A paid invoice establishes one bounded term. Only its current installment
-- becomes a spendable lot; unused past installments never accumulate.
begin;
create table public.verified_ai_credit_periods (
  mode text not null,
  subscription_id text not null,
  period_start timestamptz not null,
  period_end timestamptz not null check(period_end>period_start),
  invoice_id text not null check(invoice_id like 'in_%'),
  rule_key text not null references public.ai_credit_allowance_rules(key),
  primary key(mode,invoice_id),
  unique(mode,subscription_id,period_start),
  foreign key(mode,subscription_id) references public.ai_credit_subscription_bindings(mode,subscription_id)
);
alter table public.verified_ai_credit_periods enable row level security;
revoke all on public.verified_ai_credit_periods from public,anon,authenticated,service_role;
create trigger verified_ai_credit_period_immutable before update or delete on public.verified_ai_credit_periods
  for each row execute function public.ai_credit_immutable();

-- Historical grants were one-to-one with monthly invoices.
insert into public.verified_ai_credit_periods
  select mode,subscription_id,period_start,period_end,invoice_id,rule_key from public.ai_credit_allowance_grants;
alter table public.ai_credit_allowance_grants drop constraint ai_credit_allowance_grants_mode_invoice_id_key;

create function public.ai_credit_installment(p_start timestamptz,p_end timestamptz,p_at timestamptz)
returns table(period_start timestamptz,period_end timestamptz)
language sql immutable strict set search_path='' set timezone='UTC' as $$
  -- Offset from the original anchor, so Jan 31 -> Feb 28 -> Mar 31.
  select case when p_end-p_start<=interval '32 days' then p_start else p_start+make_interval(months=>n) end,
    case when p_end-p_start<=interval '32 days' or n=11 then p_end
         else least(p_end,p_start+make_interval(months=>n+1)) end
  from generate_series(0,11) n
  where p_start<=p_at and p_at<p_end and (n=0 or p_end-p_start>interval '32 days')
    and p_start+make_interval(months=>n)<=p_at
  order by n desc limit 1
$$;

create function public.refresh_ai_credit_allowance(p_org_id uuid,p_mode text)
returns uuid language plpgsql security definer set search_path='' as $$
declare term public.verified_ai_credit_periods; installment record; lot uuid; lot_key text;
begin
  select t.* into term from public.verified_ai_credit_periods t
    join public.ai_credit_subscription_bindings b using(mode,subscription_id)
    join public.subscriptions s on s.user_id=b.owner_id and s.stripe_subscription_id=b.subscription_id
      and s.stripe_customer_id=b.customer_id and s.metadata->>'stripe_mode'=b.mode
    where b.org_id=p_org_id and b.mode=p_mode and s.status in ('active','canceled')
      and t.period_start<=now() and now()<t.period_end;
  if not found then return null; end if;
  select * into strict installment from public.ai_credit_installment(term.period_start,term.period_end,now());
  select lot_id into lot from public.ai_credit_allowance_grants
    where mode=p_mode and subscription_id=term.subscription_id and period_start=installment.period_start;
  if found then return lot; end if;

  if public.guard_organization_closure(p_org_id,true) then return null; end if;
  perform 1 from public.ai_credit_policy where id for update;
  select lot_id into lot from public.ai_credit_allowance_grants
    where mode=p_mode and subscription_id=term.subscription_id and period_start=installment.period_start;
  if found then return lot; end if;
  lot_key:='stripe-allowance:'||p_mode||':'||term.subscription_id||':'||term.invoice_id;
  if term.period_end-term.period_start>interval '32 days' then
    lot_key:=lot_key||':'||extract(epoch from installment.period_start)::bigint;
  end if;
  insert into public.ai_credit_lots(org_id,operation_key,kind,credits,expires_at)
    values(p_org_id,lot_key,'included',1000,installment.period_end) returning id into lot;
  insert into public.ai_credit_allowance_grants(mode,subscription_id,period_start,period_end,invoice_id,rule_key,lot_id)
    values(p_mode,term.subscription_id,installment.period_start,installment.period_end,term.invoice_id,term.rule_key,lot);
  return lot;
end $$;

create or replace function public.grant_ai_credit_allowance(p_mode text,p_subscription text,p_customer text,p_rule_key text,p_invoice text,p_start timestamptz,p_end timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare binding public.ai_credit_subscription_bindings; prior public.verified_ai_credit_periods; lot uuid;
begin
  select * into binding from public.ai_credit_subscription_bindings where mode=p_mode and subscription_id=p_subscription;
  if not found or binding.customer_id is distinct from p_customer then raise exception 'Subscription assignment mismatch'; end if;
  -- Match the organization-then-policy lock order used by wallet reads.
  perform 1 from public.organizations where user_id=binding.org_id for share;
  perform 1 from public.ai_credit_policy where id for update;
  select * into prior from public.verified_ai_credit_periods where mode=p_mode
    and (invoice_id=p_invoice or (subscription_id=p_subscription and period_start=p_start));
  if found then
    if (prior.subscription_id,prior.invoice_id,prior.period_start,prior.period_end) is distinct from
       (p_subscription,p_invoice,p_start,p_end) then raise exception 'Allowance grant identity conflict'; end if;
    if now()>=p_start and now()<p_end then return public.refresh_ai_credit_allowance(binding.org_id,p_mode); end if;
    select lot_id into lot from public.ai_credit_allowance_grants where mode=p_mode and invoice_id=p_invoice order by period_start desc limit 1;
    return lot;
  end if;
  if not exists(select 1 from public.ai_credit_allowance_rules where key=p_rule_key and mode=p_mode and enabled and credits=1000)
    or not exists(select 1 from public.subscriptions where user_id=binding.owner_id and stripe_subscription_id=p_subscription
      and stripe_customer_id=p_customer and status in ('active','canceled') and metadata->>'stripe_mode'=p_mode)
    then raise exception 'Verified active allowance required'; end if;
  if p_start is null or p_end is null or p_start>now() or p_end<=now()
    or not (p_end-p_start between interval '27 days' and interval '32 days'
         or p_end-p_start between interval '365 days' and interval '366 days')
    then raise exception 'Current paid monthly or annual entitlement required'; end if;
  if exists(select 1 from public.verified_ai_credit_periods where mode=p_mode and subscription_id=p_subscription
    and period_start<p_end and period_end>p_start) then raise exception 'Overlapping allowance period'; end if;
  perform public.guard_uploaded_document_organization(binding.org_id);
  insert into public.verified_ai_credit_periods(mode,subscription_id,period_start,period_end,invoice_id,rule_key)
    values(p_mode,p_subscription,p_start,p_end,p_invoice,p_rule_key);
  return public.refresh_ai_credit_allowance(binding.org_id,p_mode);
end $$;

-- Admission and the sidebar read the same current lot even in a month with no
-- Stripe event. Keep the original reader's closure, recovery and actor checks.
alter function public.read_workspace_ai_account(uuid,uuid) rename to read_workspace_ai_account_before_installments;
create function public.read_workspace_ai_account(p_org_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not public.can_read_workspace_ai(p_org_id,p_actor_id) then raise exception 'AI access denied' using errcode='42501'; end if;
  perform public.refresh_ai_credit_allowance(p_org_id,b.mode) from public.ai_credit_subscription_bindings b where b.org_id=p_org_id;
  return public.read_workspace_ai_account_before_installments(p_org_id,p_actor_id);
end $$;
revoke all on function public.read_workspace_ai_account_before_installments(uuid,uuid),public.read_workspace_ai_account(uuid,uuid),
  public.refresh_ai_credit_allowance(uuid,text),public.ai_credit_installment(timestamptz,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.read_workspace_ai_account(uuid,uuid) to service_role;

-- The owner settings panel and invoice handler can request the allowance
-- independently of the wallet. Refresh only after their existing owner check.
do $$
declare definition text:=pg_get_functiondef('public.read_ai_credit_allowance_setup(uuid,uuid,text)'::regprocedure);
  marker text:='  select coalesce(jsonb_agg(to_jsonb(r)';
begin
  if strpos(definition,marker)=0 then raise exception 'Unexpected allowance setup reader'; end if;
  execute replace(definition,marker,'  perform public.refresh_ai_credit_allowance(p_org_id,p_mode);' || chr(10) || marker);
end $$;

-- Non-subscription wallets retain the calendar-based fallback. Use this same
-- window for admission, organization/member displays and the advertised reset.
create function public.ai_credit_cap_window(p_org_id uuid)
returns table(period_start timestamptz,period_end timestamptz)
language sql stable security definer set search_path='' set timezone='UTC' as $$
  select coalesce(i.period_start,date_trunc('month',now())),coalesce(i.period_end,date_trunc('month',now())+interval '1 month')
  from (select 1) anchor left join lateral (
    select w.* from public.ai_credit_subscription_bindings b join public.verified_ai_credit_periods t using(mode,subscription_id)
    cross join lateral public.ai_credit_installment(t.period_start,t.period_end,now()) w
    where b.org_id=p_org_id order by (b.mode=(select managed_commercial_profile->>'mode' from public.ai_credit_policy where id)) desc nulls last,
      t.period_start desc,b.mode limit 1
  ) i on true
$$;
revoke all on function public.ai_credit_cap_window(uuid) from public,anon,authenticated,service_role;
-- Keep each existing reader's authorization, return shape and reservation
-- accounting; replace only the shared calendar boundaries in those definitions.
do $$
declare signature text; definition text; old_start text:='date_trunc(''month'',now() at time zone ''UTC'') at time zone ''UTC''';
  old_end text:='(date_trunc(''month'',now() at time zone ''UTC'')+interval ''1 month'') at time zone ''UTC''';
begin
  foreach signature in array array['workspace_ai_monthly_usage(uuid,uuid)','read_ai_credit_limits(uuid,uuid)'] loop
    definition:=pg_get_functiondef(('public.'||signature)::regprocedure);
    if strpos(definition,old_start)=0 then raise exception 'Unexpected monthly cap reader %',signature; end if;
    execute replace(definition,old_start,'(select period_start from public.ai_credit_cap_window(p_org_id))');
  end loop;
  definition:=pg_get_functiondef('public.read_ai_credit_limits_before_member_defaults(uuid,uuid)'::regprocedure);
  if strpos(definition,old_end)=0 then raise exception 'Unexpected cap reset reader'; end if;
  execute replace(definition,old_end,'(select period_end from public.ai_credit_cap_window(p_org_id))');
end $$;
commit;
