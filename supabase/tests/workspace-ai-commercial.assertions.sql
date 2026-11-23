-- Disposable PostgreSQL fixture. No Stripe or model credentials are used.
begin;
select set_config('request.jwt.claim.role','service_role',true);
create function pg_temp.commercial_admit(run_id uuid, actor uuid) returns jsonb language plpgsql as $$
declare org constant uuid:='00000000-0000-0000-0000-000000000001'; profile jsonb;
begin
 select managed_commercial_profile into profile from public.ai_credit_policy where id;
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',actor)::text,true);
 return public.workspace_ai_managed_chat_admit_locked(run_id,org,actor,
   (profile-'mode')||jsonb_build_object('generationEnabled',true,'memberBillingEnabled',true,'maxCredits',10,
   'inputHash',repeat('a',64),'prompt','The preserved draft','target',jsonb_build_object('runtime','managed_chat',
   'kind','particle_research','mode','new_objective','userId',actor,'organizationId',org,'canvasId',null,'revision',0,
   'conversation',jsonb_build_object('id',run_id,'parentId',null,'turn',1,'draftRevision',0))));
end $$;
do $$
declare owner_id constant uuid:='00000000-0000-0000-0000-000000000001';
 fixture_member constant uuid:='00000000-0000-0000-0000-000000000002';
 order_id constant uuid:='71000001-0000-4000-8000-000000000001';
 resumed_id constant uuid:='71000001-0000-4000-8000-000000000002';
 cancel_id constant uuid:='71000001-0000-4000-8000-000000000003';
 seed_id constant uuid:='71000001-0000-4000-8000-000000000004';
 included_id uuid; result jsonb; terminal jsonb; rates jsonb:=jsonb_build_object('version','fixture-v1','model','gpt-6.1-sol',
   'inputMicrodollarsPerMillion',1000000,'cachedMicrodollarsPerMillion',100000,'outputMicrodollarsPerMillion',2000000,'microdollarsPerCredit',1000);
begin
 update public.ai_credit_policy set enabled=true, daily_provider_microdollars=1000000, org_daily_provider_microdollars=1000000,
   managed_commercial_profile=jsonb_build_object('mode','test','boundEvidence','disposable intercepted fixture',
   'configurationHash',repeat('b',64),'maximumProviderExposureMicrodollars',10000,'sessionSpendLimitCents',1,'tariff',rates);
 insert into public.ai_credit_wallets(org_id,enabled) values(owner_id,true);
 insert into public.ai_credit_packs(key,mode,price_id,credits,amount,currency,enabled)
 values('commercial-test','test','price_fixture',1000,1000,'usd',true),('wrong-test','test','price_wrong',100,1000,'usd',true);
 perform public.assert_ai(pg_temp.commercial_admit(resumed_id,owner_id)->>'reason'='ai_disabled','wallet alone does not enable paid use');
 result:=public.read_ai_credit_purchases(owner_id,owner_id,'test');
 perform public.assert_ai(jsonb_array_length(result->'packs')=1 and result->'packs'->0->>'key'='wrong-test','ineligible owner sees only legacy settings pack');
 begin
   perform public.prepare_ai_credit_purchase(order_id,owner_id,owner_id,'commercial-test','test','http://localhost/workspace');
   raise exception 'ineligible purchase accepted';
 exception when insufficient_privilege then null; end;
 insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
 values(owner_id,'sub_commercial','cus_commercial','active','{"stripe_mode":"test"}');
 insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
 values('commercial-month','test','price_fixture_month','Verified current month',1,2000,'usd',true);
 perform public.bind_ai_credit_subscription(owner_id,owner_id,'test','sub_commercial','cus_commercial',gen_random_uuid());
 included_id:=public.grant_ai_credit_allowance('test','sub_commercial','cus_commercial','commercial-month','in_commercial',
   now()-interval '1 day',now()+interval '29 days');
 insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
   status,charged_credits,provider_microdollars,provider_cost_state,settled_at,proposal)
 values(seed_id,owner_id,owner_id,repeat('c',64),'document','{}','Previous usage',rates,1,1,'succeeded',1,1,'measured',now(),'Previous result');
 insert into public.ai_credit_entries(run_id,lot_id,credits) values(seed_id,included_id,1);
 perform public.assert_ai(pg_temp.commercial_admit(resumed_id,owner_id)->>'reason'='credits_unavailable','exhausted owner denied before reservation');
 perform public.assert_ai(not exists(select 1 from public.workspace_ai_runs where id=resumed_id),'exhaustion creates no run');
 result:=public.read_ai_credit_purchases(owner_id,owner_id,'test');
 perform public.assert_ai(result->'canPurchase'='true' and (result->'packs') @> '[{"key":"commercial-test","credits":1000,"amount":1000,"currency":"usd"}]' and jsonb_array_length(result->'packs')=2,'eligible owner sees exact pack plus legacy settings pack');
 perform public.assert_ai(public.read_ai_credit_purchases(owner_id,fixture_member,'test')->'canPurchase'='false','member cannot purchase');
 perform public.prepare_ai_credit_purchase(order_id,owner_id,owner_id,'commercial-test','test','http://localhost/workspace');
 perform public.bind_ai_credit_checkout(order_id,'cs_commercial');
 perform public.assert_ai(pg_temp.commercial_admit(resumed_id,owner_id)->>'reason'='credits_unavailable','checkout alone adds no credits');
 perform public.fulfill_ai_credit_purchase(order_id,'cs_commercial','pi_commercial','test',1000,'usd');
 perform public.fulfill_ai_credit_purchase(order_id,'cs_commercial','pi_commercial','test',1000,'usd');
 perform public.assert_ai((select count(*)=1 and sum(credits)=1000 from public.ai_credit_lots
   where operation_key='stripe-credit:test:pi_commercial'),'one verified payment credits 1000 once');
 perform public.assert_ai(pg_temp.commercial_admit(gen_random_uuid(),fixture_member)->>'reason'='usage_limit','unallocated member remains capped');
 insert into public.ai_credit_member_limits(org_id,member_id,monthly_credit_limit) values(owner_id,fixture_member,2)
   on conflict(org_id,member_id) do update set monthly_credit_limit=2;
 perform public.assert_ai(pg_temp.commercial_admit(gen_random_uuid(),fixture_member)->>'reason'='usage_limit','explicit member cap still binds');
 perform public.assert_ai(pg_temp.commercial_admit(resumed_id,owner_id)->>'state'='reserved','owner resumes same draft after verified refill');
 perform public.assert_ai(pg_temp.commercial_admit(resumed_id,owner_id)->>'state'='existing','replayed reservation cannot redispatch');
 perform public.assert_ai((select sum(r.credits)=10 from public.ai_credit_reservations r where r.run_id=resumed_id::uuid),'ten credits held before dispatch');
 perform public.assert_ai((select prompt='The preserved draft' from public.workspace_ai_runs where id=resumed_id),'same prompt is durable');
 perform public.assert_ai(public.workspace_ai_managed_chat_claim_locked(resumed_id,owner_id,owner_id,
   jsonb_build_object('kind','start','providerSessionId',null,'inputHash',repeat('a',64)))->>'state'='claimed','reserved input receives one dispatch claim');
 update public.workspace_ai_runs set provider_response_id='fixture-session',proposal='fixture answer',
   usage=jsonb_set(usage,'{managed,binding}',jsonb_build_object('rootTurnId','fixture-root')) where id=resumed_id;
 terminal:=jsonb_build_object('outcome','succeeded','replyKind','answer','replyText','fixture answer','providerSessionId','fixture-session',
   'rootTurnId','fixture-root','observationSequence',1,'usage',null);
 perform public.assert_ai(public.workspace_ai_managed_chat_record_locked(resumed_id,owner_id,owner_id,terminal)->>'memberBilling'='pending_usage',
   'missing usage retains hold');
 perform public.assert_ai((select settled_at is null and charged_credits is null from public.workspace_ai_runs where id=resumed_id),'unknown usage never releases hold');
 terminal:=terminal||jsonb_build_object('operation','usage','observationSequence',2,'usage',jsonb_build_object('inputTokens',1500,'cachedInputTokens',0,'outputTokens',500));
 perform public.assert_ai(public.workspace_ai_managed_chat_record_locked(resumed_id,owner_id,owner_id,terminal)->>'memberBilling'='settled','completed usage settles from held lots');
 perform public.workspace_ai_managed_chat_record_locked(resumed_id,owner_id,owner_id,terminal);
 perform public.assert_ai((select charged_credits=3 and provider_cost_state='unconfirmed' from public.workspace_ai_runs where id=resumed_id),'tariff rounds once; estimated provider cost stays unconfirmed');
 perform public.assert_ai((select count(*)=1 and sum(e.credits)=3 from public.ai_credit_entries e where e.run_id=resumed_id::uuid),'duplicate settlement cannot duplicate debit');
 perform public.assert_ai(pg_temp.commercial_admit(cancel_id,owner_id)->>'state'='reserved','second draft admitted');
 perform public.assert_ai(public.workspace_ai_managed_chat_claim_locked(cancel_id,owner_id,owner_id,
   jsonb_build_object('kind','start','providerSessionId',null,'inputHash',repeat('a',64)))->>'state'='claimed','reserved input receives one dispatch claim');
 update public.workspace_ai_runs set provider_response_id='fixture-session-cancel',
   usage=jsonb_set(usage,'{managed,binding}',jsonb_build_object('rootTurnId','fixture-cancel')) where id=cancel_id;
 terminal:=jsonb_build_object('outcome','canceled','replyKind',null,'replyText',null,'providerSessionId','fixture-session-cancel',
   'rootTurnId','fixture-cancel','observationSequence',1,'usage',null);
 perform public.assert_ai(public.workspace_ai_managed_chat_record_locked(cancel_id,owner_id,owner_id,terminal)->>'memberBilling'='zero','canceled turn releases hold at zero');
 perform public.assert_ai(pg_temp.commercial_admit('71000001-0000-4000-8000-000000000005',owner_id)->>'state'='reserved','funded but unclaimed turn');
 perform public.record_ai_credit_payment_restriction(order_id,'pi_commercial','test','refund','re_commercial','succeeded',1000,'usd','verified-refund-fixture',12);
 perform public.assert_ai(public.workspace_ai_managed_chat_claim_locked('71000001-0000-4000-8000-000000000005',owner_id,owner_id,
   jsonb_build_object('kind','start','providerSessionId',null,'inputHash',repeat('a',64)))->>'state'='denied','refund before dispatch revokes unclaimed allocation');
 perform public.assert_ai((select charged_credits=0 and settled_at is not null from public.workspace_ai_runs where id='71000001-0000-4000-8000-000000000005'),
   'revoked unused reservation releases at zero charge');
 perform public.assert_ai(pg_temp.commercial_admit(gen_random_uuid(),owner_id)->>'reason'='credits_unavailable','refunded lot cannot be used again');
 update public.subscriptions set status='canceled' where stripe_subscription_id='sub_commercial';
 perform public.assert_ai(pg_temp.commercial_admit(gen_random_uuid(),owner_id)->>'reason'='ai_disabled','lost eligibility blocks spend despite a balance');
 perform public.assert_ai((select credits=1000 from public.ai_credit_lots where operation_key='stripe-credit:test:pi_commercial'),'lost eligibility preserves purchased value');
end $$;
rollback;
