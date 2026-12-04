-- Scoped managed-finance fixture. Synthetic data and a fixture-only cap are
-- applied in one disposable transaction. The fixture rolls back all records.
begin;
set local timezone='UTC';
do $$begin
 if current_database()<>'workspace_sharing_fixture_m1c_native_20261116'
  or current_setting('coach_house.fixture',true) is distinct from 'm1c-native-20261116'
  or exists(select 1 from public.workspace_ai_runs)
  or exists(select 1 from public.ai_credit_policy where enabled or managed_commercial_profile is not null)
 then raise exception 'Wrong or occupied disposable fixture'; end if;
end$$;
create temporary table r7_assertions(label text primary key);
grant all on r7_assertions to service_role;
create function pg_temp.require(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Requirement 7 assertion: %',label;end if;
 insert into r7_assertions values(label);
end$$;
create function pg_temp.owner_id() returns uuid language sql immutable as $$
 select 'a7300000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.run_id() returns uuid language sql immutable as $$
 select 'b7300000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.identity(id uuid) returns jsonb language sql immutable as $$
 select jsonb_build_object('conversationId',id,'parentRunId',null,'turn',1,'draftRevision',0,
 'configurationHash',repeat('7',64),'inputHash',repeat('b',64),'accessRevision',repeat('a',64)) $$;
create function pg_temp.rates() returns jsonb language sql immutable as $$
 select '{"version":"synthetic-r7-gpt-6.1-sol","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":2000000,
 "cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":10000000,"microdollarsPerCredit":5000}'::jsonb $$;
create function pg_temp.reserve_payload(id uuid,cap boolean) returns jsonb language sql immutable as $$
 select pg_temp.identity(id)||jsonb_build_object('conversation',
 '{"prompt":"Synthetic qualification prompt","canvasId":null,"targetRevision":0}'::jsonb,
 'generationEnabled',true,'memberBillingEnabled',true,'tariff',pg_temp.rates(),'sessionSpendLimitCents',1,
 'maximumProviderExposureMicrodollars',case when cap then 50000 else null end,
 'boundEvidence',case when cap then 'synthetic-r7-only' else null end,'maxCredits',case when cap then 10 else 0 end) $$;
create function pg_temp.call(action text,payload jsonb default '{}',id uuid default pg_temp.run_id()) returns jsonb language sql as $$
 select public.manage_workspace_ai_conversation(action,id,pg_temp.owner_id(),pg_temp.owner_id(),payload) $$;
create function pg_temp.stop_read() returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_stop('read',pg_temp.run_id(),pg_temp.owner_id(),pg_temp.owner_id(),'{}') $$;
create function pg_temp.proof(seq integer,snapshot jsonb) returns jsonb language sql immutable as $$
 select jsonb_build_object('providerSessionId','synthetic-r7-session','rootTurnId','synthetic-r7-root',
 'observationSequence',seq,'usage',snapshot) $$;
create function pg_temp.usage_cached() returns jsonb language sql immutable as $$
 select '{"inputTokens":1000,"cachedInputTokens":1000,"outputTokens":100}'::jsonb $$;
create function pg_temp.usage_revised() returns jsonb language sql immutable as $$
 select '{"inputTokens":1000,"cachedInputTokens":0,"outputTokens":100}'::jsonb $$;
create function pg_temp.ledger() returns jsonb language sql stable as $$
 select jsonb_build_object('available',wallet.credits-wallet.debited-wallet.active_hold,
 'credits',wallet.credits,'rebilled',wallet.debited,'activeHold',wallet.active_hold,
 'allocationRows',(select count(*) from public.ai_credit_reservations where run_id=pg_temp.run_id()),
 'recordedAllocation',(select coalesce(sum(credits),0) from public.ai_credit_reservations where run_id=pg_temp.run_id()),
 'debitRows',(select count(*) from public.ai_credit_entries where run_id=pg_temp.run_id()),
 'runRows',(select count(*) from public.workspace_ai_runs where org_id=pg_temp.owner_id()),
 'receiptRows',(select count(*) from public.workspace_ai_result_receipts where run_id=pg_temp.run_id()),
 'walletBalance',(select credits from public.ai_credit_lots where org_id=pg_temp.owner_id()))
 from (select
  coalesce((select sum(l.credits) from public.ai_credit_lots l where l.org_id=pg_temp.owner_id()),0) credits,
  coalesce((select sum(e.credits) from public.ai_credit_entries e join public.ai_credit_lots l on l.id=e.lot_id
   where l.org_id=pg_temp.owner_id()),0) debited,
  coalesce((select sum(a.credits) from public.ai_credit_reservations a join public.workspace_ai_runs r on r.id=a.run_id
   where r.org_id=pg_temp.owner_id() and r.settled_at is null),0) active_hold) wallet $$;

-- Fixture ownership and verified included grant. No fake provider identity is
-- inserted into a run directly. Reserve, claim, bind and Stop are real RPCs.
insert into auth.users(id) values(pg_temp.owner_id());
insert into public.profiles(id) values(pg_temp.owner_id());
insert into public.organizations(user_id) values(pg_temp.owner_id());
insert into public.ai_credit_wallets(org_id,enabled) values(pg_temp.owner_id(),true);
insert into public.organization_workspace_boards(org_id,state) values(pg_temp.owner_id(),'{}');
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values(pg_temp.owner_id(),'default',false);
insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
 values(pg_temp.owner_id(),'sub_r7_local','cus_r7_local','active','{"stripe_mode":"test","plan_tier":"organization"}');
insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
 values('r7-local','test','price_r7_local','Synthetic fixture month',1000,2000,'usd',true);
update public.ai_credit_policy set enabled=true,daily_provider_microdollars=1000000,org_daily_provider_microdollars=1000000 where id;

set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local request.headers='{"x-coach-house-actor-id":"a7300000-0000-4000-8000-000000000001"}';
set local role service_role;
select pg_temp.require(current_user='service_role' and not (select rolsuper from pg_roles where rolname=current_user)
 and auth.uid() is null,'actual service role, non-superuser, no authenticated UID');
select pg_temp.require(public.bind_ai_credit_subscription(pg_temp.owner_id(),pg_temp.owner_id(),'test','sub_r7_local','cus_r7_local',
 'c7300000-0000-4000-8000-000000000001') is not null,'synthetic subscription bound through existing RPC');
select pg_temp.require(public.grant_ai_credit_allowance('test','sub_r7_local','cus_r7_local','r7-local','in_r7_local',
 now()-interval '14 days',now()+interval '16 days') is not null,'fixture carries a current verified 1,000-credit lot');
select pg_temp.require((select enabled from public.ai_credit_policy where id),'generation globally enabled in disposable fixture');
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload(pg_temp.run_id(),false))->>'reason'='ai_disabled',
 'no qualified finite profile denies funded reserve');
select pg_temp.require(pg_temp.ledger() @> '{"available":1000,"activeHold":0,"runRows":0,"allocationRows":0,"debitRows":0,"receiptRows":0}',
 'unqualified reserve leaves wallet and identities untouched');
select jsonb_build_object('stage','no-qualified-bound','ledger',pg_temp.ledger());

reset role;
update public.ai_credit_policy set managed_commercial_profile=jsonb_build_object('mode','test','configurationHash',repeat('7',64),
 'boundEvidence','synthetic-r7-only','maximumProviderExposureMicrodollars',50000,'sessionSpendLimitCents',1,'tariff',pg_temp.rates()) where id;
set local role service_role;
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload(pg_temp.run_id(),false))->>'reason'='ai_disabled',
 'configured fixture profile cannot be borrowed by an unbounded quote');
select pg_temp.require(pg_temp.ledger() @> '{"available":1000,"activeHold":0,"runRows":0,"allocationRows":0,"debitRows":0,"receiptRows":0}',
 'unbounded quote makes zero writes even with matching fixture profile hash');
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload(pg_temp.run_id(),true))->>'state'='reserved',
 'qualified synthetic profile allows one reservation');
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload(pg_temp.run_id(),true))->>'state'='existing',
 'same run identity reuses its existing reservation');
select pg_temp.require(pg_temp.ledger() @> '{"available":990,"activeHold":10,"recordedAllocation":10,"allocationRows":1,"runRows":1,"debitRows":0,"receiptRows":0}',
 'reservation holds 10 without debiting');
select pg_temp.require(pg_temp.call('claim',pg_temp.identity(pg_temp.run_id())||'{"kind":"start","providerSessionId":null}')->>'state'='claimed',
 'only original request is claimed for dispatch');
select pg_temp.require(pg_temp.call('bind',pg_temp.identity(pg_temp.run_id())||
 '{"transport":"unknown","providerSessionId":null,"rootTurnId":null,"providerRequestId":null}')->>'state'='recorded',
 'lost response recorded as unknown, without observing provider identity');
select pg_temp.require(pg_temp.call('read_stop')->>'state'='managed','Stop can locate owner run without source context');
select pg_temp.require(pg_temp.call('cancel','{"operationId":"c7300000-0000-4000-8000-000000000002"}') @> '{"state":"unbound","dispatch":false}',
 'Stop with no session records intent without claiming provider cancel');
select pg_temp.require(pg_temp.call('claim',pg_temp.identity(pg_temp.run_id())||'{"kind":"start","providerSessionId":null}') @> '{"state":"existing","dispatch":false}',
 'replay cannot claim another inference');
select pg_temp.require(pg_temp.stop_read() @> '{"state":"unknown","reason":"accounting_unavailable"}',
 'owned recovery has no provider identity for unbound run');
select pg_temp.require((select status='running' and cancel_requested_at is not null and settled_at is null
 and provider_cost_state='unconfirmed' and max_provider_microdollars=50000 and charged_credits is null
 and usage#>>'{managed,binding,receipts,input,transport}'='unknown' and provider_response_id is null
 from public.workspace_ai_runs where id=pg_temp.run_id()),'unbound Stop leaves original run, 50,000 µUSD fixture liability and unknown charge');
select pg_temp.require(pg_temp.ledger() @> '{"available":990,"activeHold":10,"recordedAllocation":10,"allocationRows":1,"runRows":1,"debitRows":0,"receiptRows":0}',
 'unbound timeout and Stop retain 10 active credits with no debit');
select jsonb_build_object('stage','unbound-stop','ledger',pg_temp.ledger());

-- A fixture supplies authentic-shaped identity for the same original run.
-- This step is not provider discovery or an assertion the application can
-- recover a fully lost session identity on its own.
select pg_temp.require(pg_temp.call('bind',pg_temp.identity(pg_temp.run_id())||
 '{"transport":"accepted","providerSessionId":"synthetic-r7-session","rootTurnId":"synthetic-r7-root","providerRequestId":"req_synthetic_r7"}')->>'state'='recorded',
 'original request gets one accepted bound session and root');
select pg_temp.require(pg_temp.call('cancel','{"operationId":"c7300000-0000-4000-8000-000000000002"}') @>
 '{"state":"claimed","dispatch":true,"providerSessionId":"synthetic-r7-session"}','bound original run receives one Stop dispatch claim');
select pg_temp.require(pg_temp.call('cancel','{"operationId":"c7300000-0000-4000-8000-000000000002"}') @>
 '{"state":"existing","dispatch":false}','duplicate Stop grants no second provider cancel claim');
select pg_temp.require(pg_temp.stop_read() @> jsonb_build_object('state','commercial_pending','configurationHash',repeat('7',64),
 'providerSessionId','synthetic-r7-session','rootTurnId','synthetic-r7-root'),'funded Stop returns the bound root and original profile hash');
select pg_temp.require(pg_temp.ledger() @> '{"available":990,"activeHold":10,"allocationRows":1,"runRows":1,"debitRows":0,"receiptRows":0}',
 'a bound Stop claim alone retains hold and does not prove provider cancellation');
select jsonb_build_object('stage','bound-stop','recovery',pg_temp.stop_read(),'ledger',pg_temp.ledger());

create function pg_temp.stop_observe(snapshot jsonb, ticket jsonb default '{}') returns jsonb language sql as $$
 select public.manage_workspace_ai_managed_stop('finalize',pg_temp.run_id(),pg_temp.owner_id(),pg_temp.owner_id(),jsonb_build_object(
   'commercialConfigurationHash',repeat('7',64),'providerProjectId','proj_ledgerfixture','providerSessionId','synthetic-r7-session',
   'rootTurnId','synthetic-r7-root','providerStatus','completed','providerRequestId','req_probe','observedAt',clock_timestamp(),
   'providerCompletedAt',1,'usage',snapshot)||ticket) $$;
do $$begin
 begin
   perform pg_temp.stop_observe('null','{"commercialConfigurationHash":"wrong"}');
   raise exception 'Accepted wrong commercial profile';
 exception when insufficient_privilege then null; end;
end$$;
select pg_temp.require(pg_temp.stop_observe('null') @> '{"state":"settled","status":"canceled","memberChargedCredits":0}',
 'funded terminal Stop releases member hold while usage is missing');
select pg_temp.require(pg_temp.stop_read()->>'state'='settled', 'immediate reopen cannot repeat provider observation');
select pg_temp.require((select status='canceled' and settled_at is not null and charged_credits=0
 and provider_cost_state='unconfirmed' and max_provider_microdollars=50000
 and usage#>'{managed,accounting,usage}'='null'::jsonb and usage#>'{managed,accounting,estimatedMicrodollars}'='null'::jsonb
 and usage#>>'{managed,accounting,observationSequence}'='1'
 from public.workspace_ai_runs where id=pg_temp.run_id()),'missing usage stays SQL-unknown at the pricing boundary');
select pg_temp.require(pg_temp.ledger() @> '{"available":1000,"activeHold":0,"recordedAllocation":10,"allocationRows":1,"runRows":1,"debitRows":0,"receiptRows":1}',
 'known canceled terminal releases hold while preserving allocation history and immutable receipt');
select jsonb_build_object('stage','missing-usage','ledger',pg_temp.ledger(),'billing',pg_temp.call('usage','{"readOnly":true}'));
-- Move only fixture timestamps to exercise the retrieval cadence without sleeping.
reset role;
update public.workspace_ai_runs set settled_at=settled_at-interval '2 minutes' where id=pg_temp.run_id();
set local role service_role;
create temporary table checks as select pg_temp.stop_read()->>'usageCheckId' as id;
select pg_temp.require((select id is not null from checks),'first late root lookup claimed');
select pg_temp.require(pg_temp.stop_read()->>'state'='settled','parallel reopen cannot claim a second lookup');
select pg_temp.require(pg_temp.stop_observe(pg_temp.usage_cached(),jsonb_build_object('usageCheckId',(select id from checks)))->>'state'='settled'
 and (pg_temp.call('usage','{"readOnly":true}')->>'memberChargedCredits')::int=0,'first late usage preserves zero debit');
select pg_temp.require((pg_temp.call('usage','{"readOnly":true}')->>'estimatedMicrodollars')::int=1100,'original tariff prices first snapshot');
reset role;
update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting,stopUsageCheck,claimedAt}',to_jsonb(clock_timestamp()-interval '2 minutes'))
 where id=pg_temp.run_id();
set local role service_role;
insert into checks select pg_temp.stop_read()->>'usageCheckId';
select pg_temp.require(pg_temp.stop_observe(pg_temp.usage_revised(),jsonb_build_object('usageCheckId',
 (select usage#>>'{managed,accounting,stopUsageCheck,id}' from public.workspace_ai_runs where id=pg_temp.run_id())))->>'state'='settled','second root lookup ingests corrected cached tokens');
select pg_temp.require((pg_temp.call('usage','{"readOnly":true}')->>'estimatedMicrodollars')::int=3000,'revised observation reprices original root');
select pg_temp.require(pg_temp.stop_observe(pg_temp.usage_cached(),jsonb_build_object('usageCheckId',
 (select id from checks where id<>(select usage#>>'{managed,accounting,stopUsageCheck,id}' from public.workspace_ai_runs where id=pg_temp.run_id()))))->>'state'='settled',
 'stale concurrent response cannot replace latest usage');
select pg_temp.require(pg_temp.call('usage',pg_temp.proof(3,pg_temp.usage_revised())) @>
 '{"state":"known","memberChargedCredits":0,"estimatedMicrodollars":3000,"observedHighWaterMicrodollars":3000}',
 'exact duplicate preserves estimate and does not add expense or member debit');
select pg_temp.require(pg_temp.call('usage',pg_temp.proof(2,pg_temp.usage_cached())) @>
 '{"state":"known","memberChargedCredits":0,"estimatedMicrodollars":3000,"observedHighWaterMicrodollars":3000}',
 'out-of-order snapshot does not overwrite the current snapshot');
do $$begin
 begin
  perform pg_temp.call('usage',pg_temp.proof(3,pg_temp.usage_cached()));
  raise exception 'unexpected conflicting acceptance' using errcode='XX000';
 exception when raise_exception then if sqlerrm<>'Managed chat usage replay conflict' then raise;end if;end;
 perform pg_temp.require(true,'same sequence carrying conflicting byte content fails atomically');
 begin
  perform pg_temp.call('usage',pg_temp.proof(4,pg_temp.usage_cached())||'{"rootTurnId":"wrong-root"}');
  raise exception 'unexpected wrong-root acceptance' using errcode='XX000';
 exception when raise_exception then if sqlerrm<>'Managed chat root binding conflict' then raise;end if;end;
 perform pg_temp.require(true,'alternate provider root is rejected');
end$$;
select pg_temp.require(pg_temp.ledger() @> '{"available":1000,"activeHold":0,"recordedAllocation":10,"allocationRows":1,"runRows":1,"debitRows":0,"receiptRows":1}',
 'late, revised, duplicate and stale observations preserve wallet and counters');
select pg_temp.require((select
 status='canceled' and charged_credits=0 and provider_response_id='synthetic-r7-session'
 and provider_cost_state='unconfirmed' and provider_microdollars=3000 and max_provider_microdollars=50000
 and usage#>>'{managed,accounting,observationSequence}'='3' and usage#>'{managed,accounting,usage}'=pg_temp.usage_revised()
 and usage#>>'{managed,binding,rootTurnId}'='synthetic-r7-root'
 and (select count(*) from jsonb_object_keys(usage#>'{managed,dispatch}'))=2
 and usage#>>'{managed,dispatch,input,kind}'='start'
 and usage#>>'{managed,dispatch,cancel,operationId}'='c7300000-0000-4000-8000-000000000002'
 from public.workspace_ai_runs where id=pg_temp.run_id()),
 'original run and root survive with one input, one Stop, one revised usage sequence');
select pg_temp.require((select result @> '{"runtime":"managed_chat","status":"canceled","replyKind":null,"replySha256":null}'
 from public.workspace_ai_result_receipts where run_id=pg_temp.run_id()),'terminal record still has no assistant reply and no duplicate receipt');
select pg_temp.require(public.read_workspace_ai_account(pg_temp.owner_id(),pg_temp.owner_id())->'lots' @>
 '[{"credits":1000,"reserved":0,"spent":0}]','canonical account read reflects restored availability');

reset role;
select pg_temp.require(public.workspace_ai_provider_exposure(pg_temp.owner_id())=50000
 and public.workspace_ai_provider_exposure(null)=50000,
 'provider exposure independently retains original 50,000 µUSD fixture bound after member settlement');
select jsonb_build_object('stage','final-independent-readback',
 'run',jsonb_build_object('id',r.id,'status',r.status,'charged',r.charged_credits,'providerCostState',r.provider_cost_state,
 'fixtureBoundMicrodollars',r.max_provider_microdollars,'observedMicrodollars',r.provider_microdollars,
 'latestUsage',r.usage#>'{managed,accounting,usage}','latestSequence',r.usage#>'{managed,accounting,observationSequence}'),
 'exposureMicrodollars',public.workspace_ai_provider_exposure(pg_temp.owner_id()),'ledger',pg_temp.ledger())
 from public.workspace_ai_runs r where r.id=pg_temp.run_id();
reset role;
update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting,stopUsageCheck,attempt}','6') where id=pg_temp.run_id();
update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed,accounting,stopUsageCheck,claimedAt}',to_jsonb(clock_timestamp()-interval '2 minutes'))
 where id=pg_temp.run_id();
set local role service_role;
select pg_temp.require(pg_temp.stop_read()->>'state'='settled','six attempts exhaust automatic late reads with provider liability still retained');
-- Install the funded gate with one reservation still awaiting dispatch.
-- Already accepted work above remains attributable to its original wallet.
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload('b7300000-0000-4000-8000-000000000002',true),
 'b7300000-0000-4000-8000-000000000002')->>'state'='reserved','pre-gate funded turn reserved before deployment');
reset role;
\ir ../migrations/20261203011500_managed_funded_admission.sql
set local role service_role;
select pg_temp.require(pg_temp.call('reserve',pg_temp.reserve_payload('b7300000-0000-4000-8000-000000000003',true),
 'b7300000-0000-4000-8000-000000000003')->>'reason'='provider_exposure_unbounded','matching funded profile and evidence cannot authorize a soft spending threshold');
select pg_temp.require(not exists(select 1 from public.workspace_ai_runs where id='b7300000-0000-4000-8000-000000000003'),
 'failed commercial reserve creates no run or hold');
select pg_temp.require(pg_temp.call('claim',pg_temp.identity('b7300000-0000-4000-8000-000000000002')||
 '{"kind":"start","providerSessionId":null}', 'b7300000-0000-4000-8000-000000000002')->>'reason'='admission_closed',
 'reserved commercial turn cannot dispatch after gate installation');
select pg_temp.require((select status='failed' and charged_credits=0 and provider_microdollars=0 and settled_at is not null
 and not ((usage#>'{managed,dispatch}') ? 'input') from public.workspace_ai_runs where id='b7300000-0000-4000-8000-000000000002'),
 'unclaimed commercial hold releases at zero');
select pg_temp.require(pg_temp.stop_read()->>'state'='settled' and
 (select provider_cost_state='unconfirmed' and provider_microdollars=3000 from public.workspace_ai_runs where id=pg_temp.run_id()),
 'funded gate preserves original provider liability and Stop');
select count(*) as requirement_7_postgres_assertions from r7_assertions;
rollback;
