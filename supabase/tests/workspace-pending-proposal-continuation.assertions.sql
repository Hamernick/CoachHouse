begin;
update public.ai_credit_policy set daily_provider_microdollars=10000000,user_hourly_runs=100;
insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000004',true);
insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values('00000000-0000-0000-0000-000000000004','pending-fixture','adjustment',100);
do $$ declare
  org uuid:='00000000-0000-0000-0000-000000000004';
  root uuid:='86000000-0000-4000-8000-000000000001';
  child uuid:='86000000-0000-4000-8000-000000000002';
  objective uuid:='86000000-0000-4000-8000-000000000003';
  plan uuid:='86000000-0000-4000-8000-000000000004';
  proposed uuid:='86000000-0000-4000-8000-000000000005';
  scope jsonb; c jsonb; obj jsonb; proposal jsonb; reply jsonb; wrong jsonb; changed jsonb; before_count bigint;
begin
  scope:=jsonb_build_object('mode','new_objective','kind','particle_research','userId',org,'organizationId',org,'revision',0,'canvasId',null);
  c:=jsonb_build_object('id',root,'parentId',null,'turn',1,'draftRevision',0);
  perform public.reserve_workspace_ai_research_run(root,org,org,repeat('1',64),scope||jsonb_build_object('conversation',c),'First plan','{}',10,50000);
  perform public.claim_workspace_ai_run(root,org);
  perform public.record_workspace_ai_result(root,'succeeded',0,0,'{}','{}',null);
  perform public.settle_recorded_workspace_ai_run(root);
  perform public.access_workspace_research_draft(root,org,org,repeat('2',64),gen_random_uuid(),0,'{"title":"Plan"}',true);
  proposal:=jsonb_build_object('id',proposed,'authorId',org,'planId',plan,'baseRevision',null,'status','pending','researchRunId',root);
  obj:=jsonb_build_object('id',objective,'type','objective','revision',3,'data',jsonb_build_object('planning',jsonb_build_object('plans','[]'::jsonb,'proposals',jsonb_build_array(proposal))));
  insert into public.organization_workspace_boards(org_id,state) values(org,jsonb_build_object('particleGraph',jsonb_build_object('revision',4,'particles',jsonb_build_array(obj))));
  scope:=(scope-'mode')||jsonb_build_object('objectiveId',objective,'revision',3,'plan',jsonb_build_object('id',plan,'revision',0),'proposalId',proposed);
  c:=jsonb_build_object('id',root,'parentId',root,'turn',2,'draftRevision',1);
  scope:=scope||jsonb_build_object('conversation',c);
  select count(*) into before_count from public.ai_credit_reservations;
  for wrong in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_set(scope,'{revision}','2'),jsonb_set(scope,'{plan,revision}','1'),jsonb_set(scope,'{canvasId}','"foreign"'),
    jsonb_set(scope,'{proposalId}',to_jsonb(gen_random_uuid())),jsonb_set(scope,'{conversation,draftRevision}','0'),
    scope-'plan',scope-'proposalId'
  )) loop
    begin
      perform public.reserve_workspace_ai_research_run(child,org,org,repeat('3',64),wrong,'Invalid pending','{}',10,50000);
      raise exception 'Invalid pending target admitted';
    exception when serialization_failure then null; end;
  end loop;
  for changed in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_set(proposal,'{status}','"accepted"'),jsonb_set(proposal,'{status}','"rejected"'),jsonb_set(proposal,'{status}','"superseded"'),
    jsonb_set(proposal,'{authorId}',to_jsonb(gen_random_uuid())),jsonb_set(proposal,'{baseRevision}','1'),
    jsonb_set(proposal,'{researchRunId}',to_jsonb(gen_random_uuid()))
  )) loop
    update public.organization_workspace_boards set state=jsonb_build_object('particleGraph',jsonb_build_object('particles',jsonb_build_array(jsonb_set(obj,'{data,planning,proposals}',jsonb_build_array(changed))))) where org_id=org;
    begin
      perform public.reserve_workspace_ai_research_run(child,org,org,repeat('3',64),scope,'Invalid source','{}',10,50000);
      raise exception 'Invalid pending source admitted';
    exception when serialization_failure then null; end;
  end loop;
  update public.organization_workspace_boards set state=jsonb_build_object('particleGraph',jsonb_build_object('particles',jsonb_build_array(obj))) where org_id=org;
  perform public.assert_ai((select count(*)=before_count from public.ai_credit_reservations),'refused pending changes reserve nothing');
  reply:=public.reserve_workspace_ai_research_run(child,org,org,repeat('3',64),scope,'Refine pending','{}',10,50000);
  perform public.assert_ai((reply->>'created')::boolean,'pending author continuation admitted without acceptance');
  reply:=public.reserve_workspace_ai_research_run(child,org,org,repeat('3',64),scope,'Refine pending','{}',10,50000);
  perform public.assert_ai(not (reply->>'created')::boolean,'pending continuation replay reserves once');
  perform public.claim_workspace_ai_run(child,org);
  perform public.record_workspace_ai_result(child,'succeeded',0,0,'{"responseKind":"answer","title":"Discussion","summary":"Answer"}','{}',null);
  perform public.settle_recorded_workspace_ai_run(child);
  begin
    perform public.reserve_workspace_ai_research_run(gen_random_uuid(),org,org,repeat('4',64),scope,'Competing turn','{}',10,50000);
    raise exception 'Second child admitted';
  exception when serialization_failure or unique_violation then null; end;
  perform public.assert_ai((select count(*)=1 from public.workspace_ai_runs where target->'conversation'->>'parentId'=root::text),'only one child can continue pending work');
  perform public.assert_ai((select state->'particleGraph'->'particles'->0->'data'->'planning'->'proposals'->0->>'status'='pending' from public.organization_workspace_boards where org_id=org),'admission never accepts or supersedes');
  scope:=jsonb_set(scope,'{conversation}',jsonb_build_object('id',root,'parentId',child,'turn',3,'draftRevision',0));
  reply:=public.reserve_workspace_ai_research_run('86000000-0000-4000-8000-000000000006',org,org,repeat('5',64),scope,'Refine after discussion','{}',10,50000);
  perform public.assert_ai((reply->>'created')::boolean,'discussion retains exact pending target');
end $$;
rollback;
