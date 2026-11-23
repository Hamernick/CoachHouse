-- Exercise the same database functions used by paid invoice ingestion and the sidebar.
begin;
set local time zone 'America/Los_Angeles';
do $$
declare
  paid_start constant timestamptz := '2024-01-31 13:45:00+00';
  paid_end constant timestamptz := '2025-01-31 13:45:00+00';
  boundary record;
begin
  for boundary in select * from (values
    ('2024-01-31 13:45:00+00'::timestamptz, '2024-01-31 13:45:00+00'::timestamptz, '2024-02-29 13:45:00+00'::timestamptz),
    ('2024-02-29 13:44:59+00', '2024-01-31 13:45:00+00', '2024-02-29 13:45:00+00'),
    ('2024-02-29 13:45:00+00', '2024-02-29 13:45:00+00', '2024-03-31 13:45:00+00'),
    ('2024-03-31 13:45:00+00', '2024-03-31 13:45:00+00', '2024-04-30 13:45:00+00'),
    ('2025-01-31 13:44:59+00', '2024-12-31 13:45:00+00', '2025-01-31 13:45:00+00')
  ) as cases(at_time, starts, ends)
  loop
    perform public.assert_ai((select period_start=boundary.starts and period_end=boundary.ends
      from public.ai_credit_installment(paid_start, paid_end, boundary.at_time)),
      'UTC anniversary clamps to month end without losing the original day or time');
  end loop;
  perform public.assert_ai(not exists(select 1 from public.ai_credit_installment(paid_start, paid_end, paid_end)
    where period_start is not null), 'no installment at the exclusive paid-through boundary');
  perform public.assert_ai(not exists(select 1 from public.ai_credit_installment(paid_start, paid_end, paid_start - interval '1 second')
    where period_start is not null), 'no installment before the paid period starts');
end $$;

set local time zone 'UTC';
do $$
declare
  org constant uuid := '00000000-0000-0000-0000-000000000001';
  member_id constant uuid := '00000000-0000-0000-0000-000000000002';
  anchor timestamptz := date_trunc('second', now()) - interval '2 months 2 days';
  current_start timestamptz;
  current_end timestamptz;
  previous_start timestamptz;
  prior_lot uuid;
  current_lot uuid;
  held_run uuid := gen_random_uuid();
  limits jsonb;
  account jsonb;
begin
  -- Seed an existing annual payment and its previous installment. The current
  -- installment has no webhook: reading the account must materialize it once.
  select period_start, period_end into strict current_start, current_end
    from public.ai_credit_installment(anchor,anchor+interval '1 year',now());
  select period_start into strict previous_start from public.ai_credit_installment(
    anchor,anchor+interval '1 year',current_start-interval '1 second');
  update public.ai_credit_policy set enabled=true, managed_commercial_profile='{"mode":"test"}' where id;
  insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
    values(org,'sub_anniversary','cus_anniversary','active','{"stripe_mode":"test"}');
  insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
    values('annual-fixture','test','price_annual','Annual fixture',1000,24000,'usd',true);
  perform public.bind_ai_credit_subscription(org,org,'test','sub_anniversary','cus_anniversary',gen_random_uuid());
  insert into public.verified_ai_credit_periods(mode,subscription_id,period_start,period_end,invoice_id,rule_key)
    values('test','sub_anniversary',anchor,anchor+interval '1 year','in_annual','annual-fixture');
  insert into public.ai_credit_lots(org_id,operation_key,kind,credits,expires_at)
    values(org,'stripe-allowance:test:sub_anniversary:in_annual:'||extract(epoch from previous_start)::bigint,
      'included',1000,current_start) returning id into prior_lot;
  insert into public.ai_credit_allowance_grants(mode,subscription_id,period_start,period_end,invoice_id,rule_key,lot_id)
    values('test','sub_anniversary',previous_start,current_start,'in_annual','annual-fixture',prior_lot);
  insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
    status,created_at,settled_at,charged_credits,provider_microdollars,proposal)
  values(held_run,org,member_id,repeat('1',64),'plan','{"runtime":"managed_chat"}','Prior hold','{}',13,100,'reconciling',previous_start,null,null,null,null),
    (gen_random_uuid(),org,member_id,repeat('2',64),'document','{}','Prior charge','{}',7,100,'succeeded',previous_start,current_start-interval '1 second',7,1,'done'),
    (gen_random_uuid(),org,member_id,repeat('3',64),'document','{}','Current charge','{}',5,100,'succeeded',current_start,current_start,5,1,'done');
  insert into public.ai_credit_reservations(run_id,lot_id,credits) values(held_run,prior_lot,13);
  update public.subscriptions set status='canceled' where stripe_subscription_id='sub_anniversary';
  account := public.read_workspace_ai_account(org,member_id);
  perform public.assert_ai((select count(*)=1 from jsonb_array_elements(account->'lots') l
    where l->>'kind'='included' and l->>'expired'='false' and l->>'credits'='1000'),
    'paid-through member sees exactly one current 1000-credit installment after cancellation');
  select lot_id into strict current_lot from public.ai_credit_allowance_grants
    where invoice_id='in_annual' and period_start=current_start and period_end=current_end;
  perform public.assert_ai(current_lot=public.refresh_ai_credit_allowance(org,'test'),'same-period refresh reuses lot');
  perform public.assert_ai(current_lot=public.grant_ai_credit_allowance('test','sub_anniversary','cus_anniversary',
    'annual-fixture','in_annual',anchor,anchor+interval '1 year'),'annual invoice replay returns current installment');
  perform public.assert_ai((select count(*)=2 from public.ai_credit_allowance_grants where invoice_id='in_annual'),
    'annual payment credited only previous and current installments');
  perform public.assert_ai((select credits=13 from public.ai_credit_reservations where lot_id=prior_lot and run_id=held_run),
    'unsettled reservation remains on its original expired lot');
  perform public.assert_ai(public.workspace_ai_monthly_usage(org,member_id)=18, 'member cap counts current settlement and prior pending hold');
  limits := public.read_ai_credit_limits(org,org);
  perform public.assert_ai((limits->>'resetsAt')::timestamptz=current_end
    and (limits#>>'{organization,used}')::integer=18 and (limits#>>'{organization,reserved}')::integer=13,
    'limit UI uses same anniversary and pending total as enforcement');
  perform public.assert_ai((select (value->>'used')::int=18 and (value->>'reserved')::int=13
    from jsonb_array_elements(limits->'members') where value->>'memberId'=member_id::text),'member UI displays correct anniversary amounts');
end $$;
rollback;

-- Invoice ingestion on both subscription cadences, including an existing
-- monthly-style grant made before the verified-period migration.
begin;
set local time zone 'UTC';
do $$
declare
  item record;
  org constant uuid := '00000000-0000-0000-0000-000000000001';
  annual_org constant uuid := '00000000-0000-0000-0000-000000000004';
  anchor timestamptz := date_trunc('second',now()) - interval '1 day';
  lot uuid;
  prior_lot uuid;
begin
  insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
    values('monthly-1000','test','price_monthly','Monthly',1000,2000,'usd',true),
          ('annual-1000','test','price_annual','Annual',1000,24000,'usd',true);
  for item in select * from (values
    (org,'sub_monthly','cus_monthly','monthly-1000','in_monthly',anchor+interval '1 month'),
    (annual_org,'sub_annual','cus_annual','annual-1000','in_annual',anchor+interval '1 year')
  ) as cases(org_id,sub,customer,rule,invoice,paid_end)
  loop
    insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
      values(item.org_id,item.sub,item.customer,'active','{"stripe_mode":"test"}');
    perform public.bind_ai_credit_subscription(item.org_id,item.org_id,'test',item.sub,item.customer,gen_random_uuid());
    if item.org_id=org then
      insert into public.ai_credit_lots(org_id,operation_key,kind,credits,expires_at)
        values(org,'stripe-allowance:test:sub_monthly:in_previous','included',500,anchor) returning id into prior_lot;
      insert into public.ai_credit_allowance_grants(mode,subscription_id,period_start,period_end,invoice_id,rule_key,lot_id)
        values('test',item.sub,anchor-interval '1 month',anchor,'in_previous',item.rule,prior_lot);
    end if;
    lot := public.grant_ai_credit_allowance('test',item.sub,item.customer,item.rule,item.invoice,anchor,item.paid_end);
    perform public.assert_ai(lot=public.grant_ai_credit_allowance('test',item.sub,item.customer,item.rule,item.invoice,anchor,item.paid_end),
      'replaying paid invoice returns original lot');
    perform public.assert_ai((select count(*)=1 and min(credits)=1000 and min(expires_at)=anchor+interval '1 month'
      from public.ai_credit_lots where org_id=item.org_id and expires_at>now()),'one expiring month of credits per current paid invoice');
  end loop;
  perform public.assert_ai((select credits=500 and expires_at=anchor from public.ai_credit_lots where id=prior_lot),
    'new monthly grant preserves legacy lot value and expiry');
end $$;
rollback;
