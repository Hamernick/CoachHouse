do $$
declare org uuid:='00000000-0000-0000-0000-000000000004'; staff uuid:='00000000-0000-0000-0000-000000000002';
  current_usage integer; revision uuid; result jsonb; plan_target jsonb;
begin
  current_usage:=public.workspace_ai_monthly_usage(org);
  select limit_revision into revision from public.ai_credit_wallets where org_id=org;
  result:=public.set_ai_credit_limit(org,org,null,current_usage+30,revision,'72000000-0000-4000-8000-000000000001');
  perform public.assert_ai((result->'organization'->>'limit')::int=current_usage+30,'owner sets organization cap');
  perform public.set_ai_credit_limit(org,org,null,current_usage+30,revision,'72000000-0000-4000-8000-000000000001');
  perform public.assert_ai((select count(*)=1 from public.ai_credit_limit_changes where id='72000000-0000-4000-8000-000000000001'),'lost-response retry is idempotent');
  begin
    perform public.set_ai_credit_limit(org,org,null,999,revision,'72000000-0000-4000-8000-000000000002');
    raise exception 'stale limit accepted';
  exception when raise_exception then if sqlerrm not like 'Spending limit changed%' then raise; end if; end;
  begin
    perform public.set_ai_credit_limit(org,staff,null,999,null,'72000000-0000-4000-8000-000000000002');
    raise exception 'staff cap update accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_ai_credit_limit(org,org,'00000000-0000-0000-0000-000000000003',999,null,'72000000-0000-4000-8000-000000000002');
    raise exception 'foreign member cap update accepted';
  exception when insufficient_privilege then null; end;
  perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000003',org,org,repeat('a',64),'{}','limit fixture','{}',20,80000);
  perform public.assert_ai(public.workspace_ai_monthly_usage(org)=current_usage+20,'pending worst case counts toward monthly cap');
  revision:=(result->'organization'->>'revision')::uuid;
  result:=public.set_ai_credit_limit(org,org,null,0,revision,'72000000-0000-4000-8000-000000000004');
  perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000003',org,org,repeat('a',64),'{}','limit fixture','{}',20,80000);
  begin
    perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000005',org,staff,repeat('a',64),'{}','limit fixture','{}',1,80000);
    raise exception 'zero wallet cap allowed request';
  exception when raise_exception then if sqlerrm<>'Organization monthly AI credit limit reached' then raise; end if; end;
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000003','succeeded',12000,10,'<p>Completed</p>','{}','caps-result');
  perform public.assert_ai(public.workspace_ai_monthly_usage(org)=current_usage+10,'settlement replaces bound with actual even after limit lowered');
  revision:=(result->'organization'->>'revision')::uuid;
  result:=public.set_ai_credit_limit(org,org,null,null,revision,'72000000-0000-4000-8000-000000000006');
  perform public.set_ai_credit_limit(org,org,staff,0,null,'72000000-0000-4000-8000-000000000007');
  begin
    perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000008',org,staff,repeat('a',64),'{}','limit fixture','{}',1,80000);
    raise exception 'zero member cap allowed request';
  exception when raise_exception then if sqlerrm<>'Your monthly AI credit limit reached' then raise; end if; end;
  perform public.assert_ai(jsonb_array_length(public.read_ai_credit_limits(org,staff)->'members')=1,'staff sees only own member usage');
  perform public.assert_ai((public.read_ai_credit_limits(org,staff)->>'canManage')='false','staff has no management permission');
  -- Old completed work leaves the UTC calendar period; old pending work stays.
  update public.workspace_ai_runs set settled_at=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')-interval '1 second'
    where id='72000000-0000-4000-8000-000000000003';
  perform public.assert_ai(public.workspace_ai_monthly_usage(org)=current_usage,'previous UTC month excluded');
  perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000013',org,org,repeat('a',64),'{}','old pending fixture','{}',10,80000);
  update public.workspace_ai_runs set created_at=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')-interval '1 second'
    where id='72000000-0000-4000-8000-000000000013';
  perform public.assert_ai(public.workspace_ai_monthly_usage(org)=current_usage+10,'unsettled previous-month reservation still counts');
  result:=public.read_ai_credit_limits(org,org);
  perform public.assert_ai((result->'organization'->>'used')::integer=current_usage+10,'reader uses same month predicate as enforcement');
  perform public.assert_ai((result->'organization'->>'reserved')::integer=(select coalesce(sum(max_credits),0) from public.workspace_ai_runs where org_id=org and settled_at is null),'prior-month pending reservation stays in split');
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000013','failed',0,0,null,'{}',null);
  result:=public.read_ai_credit_limits(org,org);
  perform public.assert_ai((result->'organization'->>'used')::integer=current_usage,'settlement releases prior-month reservation in usage split');
  select l.revision into revision from public.ai_credit_member_limits l where org_id=org and member_id=staff;
  perform public.set_ai_credit_limit(org,org,staff,null,revision,'72000000-0000-4000-8000-000000000009');
  select limit_revision into revision from public.ai_credit_wallets where org_id=org;
  perform public.set_ai_credit_limit(org,org,null,current_usage+30,revision,'72000000-0000-4000-8000-000000000010');
  -- Plans reach the same admission wrapper, not the renamed service-only body.
  update public.ai_credit_wallets set monthly_credit_limit=0 where org_id='00000000-0000-0000-0000-000000000001';
  select jsonb_build_object('kind','plan','organizationId',org_id,'userId',org_id,'objectiveId',id,'revision',updated_at)
    into plan_target from public.organization_workspace_objectives where org_id='00000000-0000-0000-0000-000000000001' and kind='custom' and status<>'archived' limit 1;
  perform public.assert_ai(plan_target is not null,'plan cap fixture exists');
  begin
    perform public.reserve_workspace_ai_plan_run('72000000-0000-4000-8000-000000000011','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',repeat('b',64),plan_target,'capped plan','{}',10,80000);
    raise exception 'plan bypassed organization cap';
  exception when raise_exception then if sqlerrm<>'Organization monthly AI credit limit reached' then raise; end if; end;
end $$;
set role service_role;
do $$ begin
  perform public.reserve_workspace_ai_run_service_limits('72000000-0000-4000-8000-000000000012','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004',repeat('a',64),'{}','bypass','{}',20,80000);
  raise exception 'server bypassed owner limits';
exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated;
do $$ begin
  perform public.set_ai_credit_limit('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004',null,999,null,'72000000-0000-4000-8000-000000000012');
  raise exception 'client spoofed owner';
exception when insufficient_privilege then null; end $$;
reset role;

-- Isolated defaults lifecycle; rollback retains the earlier shared fixtures.
begin;
insert into public.profiles(id,full_name) values
 ('72000000-0000-4000-8000-000000000101','New budget member'),
 ('72000000-0000-4000-8000-000000000102','Pending budget member');
insert into auth.users(id) values ('72000000-0000-4000-8000-000000000101'),('72000000-0000-4000-8000-000000000102');
do $$
declare org uuid:='00000000-0000-0000-0000-000000000004'; staff uuid:='00000000-0000-0000-0000-000000000002';
  newcomer uuid:='72000000-0000-4000-8000-000000000101'; pending_member uuid:='72000000-0000-4000-8000-000000000102';
  result jsonb; revision uuid; prior_staff jsonb; pending_total integer; cap_revision uuid;
begin
  select to_jsonb(l) into prior_staff from public.ai_credit_member_limits l where org_id=org and member_id=staff;
  result:=public.set_ai_credit_member_default(org,org,0,null,'72000000-0000-4000-8000-000000000110');
  perform public.assert_ai(result->'default'->>'limit'='0','owner chooses explicit zero default');
  perform public.set_ai_credit_member_default(org,org,0,null,'72000000-0000-4000-8000-000000000110');
  perform public.assert_ai((select count(*)=1 from public.ai_credit_member_default_changes where org_id=org),'default retry writes exactly once');
  perform public.assert_ai((select to_jsonb(l)=prior_staff from public.ai_credit_member_limits l where org_id=org and member_id=staff),'default preserves existing member override');
  begin
    perform public.set_ai_credit_member_default(org,org,50,null,'72000000-0000-4000-8000-000000000111');
    raise exception 'stale default accepted';
  exception when raise_exception then if sqlerrm not like 'Spending limit changed%' then raise; end if; end;
  begin
    perform public.set_ai_credit_member_default(org,org,50,null,'72000000-0000-4000-8000-000000000110');
    raise exception 'default operation payload replaced';
  exception when raise_exception then if sqlerrm<>'Limit change identity conflict' then raise; end if; end;
  begin
    perform public.set_ai_credit_member_default(org,staff,50,null,gen_random_uuid());
    raise exception 'member changed organization default';
  exception when insufficient_privilege then null; end;
  perform public.assert_ai(not (public.read_ai_credit_limits(org,staff) ? 'default'),'member reader withholds owner default control');
  perform public.assert_ai(not public.can_use_workspace_ai(org,pending_member),'unaccepted member has no spending access');
  insert into public.organization_memberships(org_id,member_id,role) values(org,newcomer,'staff'),(org,pending_member,'member');
  perform public.assert_ai((select monthly_credit_limit=0 from public.ai_credit_member_limits where org_id=org and member_id=newcomer),'accepted eligible membership receives default');
  perform public.assert_ai(not exists(select 1 from public.ai_credit_member_limits where org_id=org and member_id=pending_member),'ineligible member receives no spending budget');
  begin
    perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000120',org,newcomer,repeat('a',64),'{}','paused default','{}',1,80000);
    raise exception 'default paused member spent credits';
  exception when raise_exception then if sqlerrm<>'Your monthly AI credit limit reached' then raise; end if; end;
  revision:=(result->'default'->>'revision')::uuid;
  result:=public.set_ai_credit_member_default(org,org,25,revision,'72000000-0000-4000-8000-000000000112');
  update public.organization_memberships set role='staff' where org_id=org and member_id=pending_member;
  perform public.assert_ai((select monthly_credit_limit=25 from public.ai_credit_member_limits where org_id=org and member_id=pending_member),'new eligibility snapshots current default');
  select l.revision into cap_revision from public.ai_credit_member_limits l where org_id=org and member_id=newcomer;
  perform public.set_ai_credit_limit(org,org,newcomer,10,cap_revision,'72000000-0000-4000-8000-000000000113');
  update public.organization_memberships set role='admin' where org_id=org and member_id=newcomer;
  perform public.assert_ai((select monthly_credit_limit=10 from public.ai_credit_member_limits where org_id=org and member_id=newcomer),'role change preserves override');
  perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000121',org,newcomer,repeat('a',64),'{}','member removal fixture','{}',5,80000);
  result:=public.read_ai_credit_limits(org,newcomer);
  perform public.assert_ai(result->'members'->0->>'used'='5' and result->'members'->0->>'reserved'='5','pending bound visible separately without changing used semantics');
  delete from public.organization_memberships where org_id=org and member_id=newcomer;
  begin perform public.read_ai_credit_limits(org,newcomer); raise exception 'removed member read budgets'; exception when insufficient_privilege then null; end;
  begin
    perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000122',org,newcomer,repeat('a',64),'{}','removed member','{}',1,80000);
    raise exception 'removed member spent credits';
  exception when insufficient_privilege then null; end;
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000121','failed',0,0,null,'{}',null);
  perform public.assert_ai((select settled_at is not null and charged_credits=0 from public.workspace_ai_runs where id='72000000-0000-4000-8000-000000000121'),'removed-member reservation settles without losing history');
  insert into public.organization_memberships(org_id,member_id,role) values(org,newcomer,'staff');
  perform public.assert_ai((select monthly_credit_limit=10 from public.ai_credit_member_limits where org_id=org and member_id=newcomer),'rejoining member keeps prior override');
  revision:=(select d.revision from public.ai_credit_member_defaults d where org_id=org);
  perform public.set_ai_credit_member_default(org,org,null,revision,'72000000-0000-4000-8000-000000000114');
  perform public.assert_ai((public.read_ai_credit_limits(org,org)->'default'->>'limit') is null,'explicit uncapped default supported');
  revision:=(select d.revision from public.ai_credit_member_defaults d where org_id=org);
  insert into public.organization_closures(org_id,state,revision,request_id,requested_at,export_until)
    values(org,'closing',1,gen_random_uuid(),now(),now()+interval '720 hours');
  perform public.assert_ai(public.read_ai_credit_limits(org,org)->'default'->>'revision'=revision::text,'closing within export window retains authorized read');
  begin perform public.set_ai_credit_member_default(org,org,50,revision,gen_random_uuid()); raise exception 'closure default edit allowed'; exception when insufficient_privilege then null; end;
  select l.revision into cap_revision from public.ai_credit_member_limits l where org_id=org and member_id=newcomer;
  begin perform public.set_ai_credit_limit(org,org,newcomer,50,cap_revision,gen_random_uuid()); raise exception 'closure override edit allowed'; exception when insufficient_privilege then null; end;
  update public.organization_closures set requested_at=now()-interval '721 hours',export_until=now()-interval '1 hour' where org_id=org;
  begin perform public.read_ai_credit_limits(org,org); raise exception 'expired closure read allowed'; exception when insufficient_privilege then null; end;
  update public.organization_closures set state='active',revision=2,request_id=null,requested_at=null,export_until=null where org_id=org;
  perform public.set_ai_credit_member_default(org,org,50,revision,'72000000-0000-4000-8000-000000000115');
  perform public.assert_ai(public.read_ai_credit_limits(org,org)->'default'->>'limit'='50','canceled closure permits fresh explicit default edits');

end $$;
select public.assert_ai(not has_table_privilege('authenticated','public.ai_credit_member_defaults','SELECT'),'defaults table private');
select public.assert_ai(not has_table_privilege('service_role','public.ai_credit_member_defaults','UPDATE'),'default direct mutation denied');
select public.assert_ai(not has_function_privilege('authenticated','public.set_ai_credit_member_default(uuid,uuid,integer,uuid,uuid)','EXECUTE'),'clients cannot spoof default owner');
select public.assert_ai(not has_function_privilege('service_role','public.set_ai_credit_limit_before_member_defaults(uuid,uuid,uuid,integer,uuid,uuid)','EXECUTE'),'service cannot bypass closure wrapper');
select public.assert_ai(not has_function_privilege('service_role','public.read_ai_credit_limits_before_member_defaults(uuid,uuid)','EXECUTE'),'service cannot bypass current reader');
rollback;

-- A prior-period in-flight fixture remains bound to its immutable old lot while
-- the actual allowance RPC grants the next month. No clock/ledger guard changes.
begin;
insert into public.profiles(id,full_name) values
 ('72000000-0000-4000-8000-000000000201','Rollover owner'),
 ('72000000-0000-4000-8000-000000000202','Rollover teammate');
insert into auth.users(id) values ('72000000-0000-4000-8000-000000000201'),('72000000-0000-4000-8000-000000000202');
insert into public.organizations(user_id) values('72000000-0000-4000-8000-000000000201');
insert into public.organization_memberships(org_id,member_id,role) values('72000000-0000-4000-8000-000000000201','72000000-0000-4000-8000-000000000202','staff');
insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata) values
 ('72000000-0000-4000-8000-000000000201','sub_rollover','cus_rollover','active','{"stripe_mode":"test"}');
insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
 values('rollover-fixture','test','price_rollover','Rollover fixture',500,2000,'usd',true);
select public.bind_ai_credit_subscription('72000000-0000-4000-8000-000000000201','72000000-0000-4000-8000-000000000201','test','sub_rollover','cus_rollover','72000000-0000-4000-8000-000000000203');
do $$
declare org uuid:='72000000-0000-4000-8000-000000000201'; member uuid:='72000000-0000-4000-8000-000000000202';
  period_start timestamptz:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
  old_lot uuid:='72000000-0000-4000-8000-000000000204'; current_lot uuid; account jsonb;
begin
  insert into public.ai_credit_lots(id,org_id,operation_key,kind,credits,expires_at,created_at)
    values(old_lot,org,'stripe-allowance:test:sub_rollover:in_rollover_prior','included',500,period_start,period_start-interval '1 month');
  insert into public.ai_credit_allowance_grants(mode,subscription_id,period_start,period_end,invoice_id,rule_key,lot_id)
    values('test','sub_rollover',period_start-interval '1 month',period_start,'in_rollover_prior','rollover-fixture',old_lot);
  insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values(org,'rollover-purchased','purchased',7);
  insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,status,provider_response_id,created_at) values
    ('72000000-0000-4000-8000-000000000205',org,org,repeat('a',64),'document','{}','old successful work','{}',20,80000,'reconciling','resp_rollover_one',period_start-interval '1 minute'),
    ('72000000-0000-4000-8000-000000000206',org,member,repeat('b',64),'document','{}','old canceled work','{}',20,80000,'reconciling','resp_rollover_two',period_start-interval '1 minute');
  insert into public.ai_credit_reservations(run_id,lot_id,credits) values
    ('72000000-0000-4000-8000-000000000205',old_lot,20),('72000000-0000-4000-8000-000000000206',old_lot,20);
  current_lot:=public.grant_ai_credit_allowance('test','sub_rollover','cus_rollover','rollover-fixture','in_rollover_current',period_start,period_start+interval '1 month');
  perform public.assert_ai(current_lot=public.grant_ai_credit_allowance('test','sub_rollover','cus_rollover','rollover-fixture','in_rollover_current',period_start,period_start+interval '1 month'),'next-month grant replay returns same lot');
  perform public.assert_ai((select count(*)=2 from public.ai_credit_allowance_grants where subscription_id='sub_rollover'),'one grant per old and new period');
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000205','succeeded',1000,10,'<p>Prior-period result</p>','{}','resp_rollover_one');
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000206','canceled',1000,0,null,'{}','resp_rollover_two');
  perform public.assert_ai((select sum(credits)=10 from public.ai_credit_entries where lot_id=old_lot),'late settlement charges original expired allocation');
  perform public.assert_ai(not exists(select 1 from public.ai_credit_entries where lot_id=current_lot),'late settlement/release does not consume new allowance');
  perform public.assert_ai((select credits=500 and expires_at=period_start from public.ai_credit_lots where id=old_lot),'old allowance remains expired and unchanged');
  account:=public.read_workspace_ai_account(org,org);
  perform public.assert_ai((select count(*)=2 from jsonb_array_elements(account->'lots')),'expired released allowance cannot replenish current balance');
  perform public.assert_ai((select (l->>'credits')::integer=500 and (l->>'reserved')::integer=0 and (l->>'spent')::integer=0 from jsonb_array_elements(account->'lots') l where l->>'kind'='included'),'new allowance stays fully available after old settlement');
  perform public.reserve_workspace_ai_run('72000000-0000-4000-8000-000000000207',org,org,repeat('c',64),'{}','new-period work','{}',10,1000);
  perform public.assert_ai((select lot_id=current_lot and credits=10 from public.ai_credit_reservations where run_id='72000000-0000-4000-8000-000000000207'),'new request uses new included lot before purchased carryover');
  perform public.settle_workspace_ai_run('72000000-0000-4000-8000-000000000207','canceled',0,0,null,'{}',null);
end $$;
rollback;
