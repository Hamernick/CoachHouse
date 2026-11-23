begin;

-- A placement binds an independent form to one existing decision in an accepted plan.
create table public.workspace_plan_form_steps (
  org_id uuid not null, binding_id uuid not null, placement_id uuid, form_id uuid not null, canvas_id text not null,
  objective_id uuid not null, plan_id uuid not null, step_id uuid not null,
  question_id uuid not null, routes jsonb not null, bind_request jsonb not null,
  primary key (org_id, binding_id),
  unique (org_id, placement_id),
  unique (org_id, canvas_id, objective_id, plan_id, step_id),
  foreign key (org_id,form_id) references public.organization_forms(org_id,id) on delete cascade,
  foreign key (org_id, placement_id) references public.organization_workspace_placements(org_id,id)
);
-- Removing a canvas occurrence detaches the binding but retains the execution.
create function public.detach_plan_form_step() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.workspace_plan_form_steps set placement_id=null where org_id=old.org_id and placement_id=old.id;
  return old;
end $$;
revoke all on function public.detach_plan_form_step() from public,anon,authenticated,service_role;
create trigger detach_plan_form_step before delete on public.organization_workspace_placements
for each row execute function public.detach_plan_form_step();

-- Each participant has a distinct execution of each bound plan step.
create table public.workspace_plan_form_answers (
  org_id uuid not null, binding_id uuid not null, actor_id uuid not null references public.profiles(id) on delete cascade,
  revision integer not null, answer text not null, outcome text not null, next_step uuid not null,
  operation_id uuid not null, request jsonb not null, saved_at timestamptz not null default now(),
  primary key (org_id, binding_id, actor_id),
  foreign key (org_id,binding_id) references public.workspace_plan_form_steps on delete cascade
);
alter table public.workspace_plan_form_steps enable row level security;
alter table public.workspace_plan_form_steps force row level security;
alter table public.workspace_plan_form_answers enable row level security;
alter table public.workspace_plan_form_answers force row level security;
revoke all on public.workspace_plan_form_steps,public.workspace_plan_form_answers from public,anon,authenticated,service_role;

-- Add only the placement's plan address to the ordinary canvas projection.
-- Personal answers are read by the actor-bound command, never copied into the board.
alter function public.project_independent_form_canvas(uuid,text,jsonb,uuid) rename to project_forms_before_plan_steps;
create function public.project_independent_form_canvas(p_org uuid,p_canvas text,p_state jsonb,p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare projected jsonb; nodes jsonb;
begin
  projected:=public.project_forms_before_plan_steps(p_org,p_canvas,p_state,p_actor);
  if not exists(select 1 from public.workspace_plan_form_steps where org_id=p_org and canvas_id=p_canvas)
    or projected#>'{particleGraph,particles}' is null then return projected; end if;
  select jsonb_agg(case when b.placement_id is null then node else jsonb_set(node,'{data,widget,planStep}',
    jsonb_build_object('canvasId',nullif(p_canvas,'default'),'objectiveId',b.objective_id,'planId',b.plan_id,'stepId',b.step_id)) end order by ordinal)
    into nodes from jsonb_array_elements(projected#>'{particleGraph,particles}') with ordinality x(node,ordinal)
    left join public.workspace_plan_form_steps b on b.org_id=p_org and b.canvas_id=p_canvas and b.placement_id::text=node->>'id'
      and node#>>'{data,widget,kind}'='form' and node#>'{data,widget,source}' is not null;
  return jsonb_set(projected,'{particleGraph,particles}',coalesce(nodes,'[]'::jsonb));
end $$;
revoke all on function public.project_independent_form_canvas(uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;

create function public.workspace_plan_form_step(p_actor_id uuid,p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  org uuid:=(p_command->>'organizationId')::uuid; placement uuid:=(p_command->>'placementId')::uuid;
  scope text:=coalesce(p_command->>'canvasId','default'); action text:=p_command->>'action';
  form uuid:=(p_command->>'formId')::uuid; board jsonb; graph jsonb; objective jsonb; plan jsonb; decision jsonb;
  b public.workspace_plan_form_steps; a public.workspace_plan_form_answers; f public.organization_forms;
  question jsonb; opt text; route jsonb; mapping jsonb; next_id uuid; read_result jsonb; role_name text;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or p_actor_id is distinct from public.organization_activity_actor_id()
    or not p_command ? 'canvasId' or action is null or action not in ('bind','read','answer') then
    raise exception 'Plan unavailable' using errcode='42501'; end if;
  perform 1 from public.organizations where user_id=org for update;
  select role into role_name from public.organization_memberships where org_id=org and member_id=p_actor_id for share;
  if (p_actor_id<>org and coalesce(role_name,'') not in ('owner','admin','staff'))
    or (action='bind' and p_actor_id<>org and coalesce(role_name,'')<>'owner')
    or not public.workspace_source_scope_exists(org,scope)
    or not public.workspace_canvas_actor_can(org,scope,p_actor_id,case when action='read' then 'view' else 'edit' end)
    or not public.independent_form_actor_can(org,form,p_actor_id) then
    raise exception 'Plan unavailable' using errcode='42501'; end if;
  -- Use the native writer's current closure/revocation check before disclosing a saved answer.
  perform public.organization_form_source_command(p_actor_id,jsonb_build_object('action','read_form_source','organizationId',org,'formId',form));
  select * into f from public.organization_forms where org_id=org and id=form for share;
  select state into board from public.organization_workspace_boards where org_id=org for share;
  if scope<>'default' then select e->'state' into board from jsonb_array_elements(board#>'{workspaceCatalog,entries}') e where e->>'id'=scope; end if;
  graph:=board->'particleGraph';
  select n into objective from jsonb_array_elements(graph->'particles') n where n->>'id'=p_command->>'objectiveId' and n->>'type'='objective' and not coalesce((n->>'canvasHidden')::boolean,false);
  select p into plan from jsonb_array_elements(objective#>'{data,planning,plans}') p where p->>'id'=p_command->>'planId';
  select n into decision from jsonb_array_elements(graph->'particles') n where n->>'id'=p_command->>'stepId' and n->>'type'='decision' and not coalesce((n->>'canvasHidden')::boolean,false) and (plan->'particleIds') ? (n->>'id');
  if decision is null then raise exception 'Plan step changed' using errcode='PT409'; end if;
  select binding.* into b from public.workspace_plan_form_steps binding join public.organization_workspace_placements p on p.org_id=binding.org_id and p.id=binding.placement_id
    where binding.org_id=org and binding.placement_id=placement and p.form_id=form and binding.canvas_id=scope
    and binding.objective_id::text=p_command->>'objectiveId' and binding.plan_id::text=p_command->>'planId' and binding.step_id::text=p_command->>'stepId';
  if action<>'bind' and b.placement_id is null then raise exception 'Plan form unavailable' using errcode='42501'; end if;
  if action='bind' and b.placement_id is not null then
    if b.bind_request<>p_command then raise exception 'Binding changed' using errcode='PT409'; end if;
    return jsonb_build_object('placementId',placement);
  end if;
  question:=f.draft_content#>'{definition,questions,0}';
  if jsonb_array_length(f.draft_content#>'{definition,questions}') is distinct from 1 or question->>'type' is distinct from 'single_choice'
    or not (jsonb_array_length(question->'options') between 2 and 6) then raise exception 'Reopen this form' using errcode='PT409'; end if;
  mapping:=case when action='bind' then p_command->'routes' else b.routes end;
  if jsonb_typeof(mapping) is distinct from 'array' or jsonb_array_length(mapping)<>jsonb_array_length(question->'options')
    or (action<>'bind' and b.question_id::text<>question->>'id') then raise exception 'Review form routes' using errcode='PT409'; end if;
  for opt in select jsonb_array_elements_text(question->'options') loop
    if (select count(*) from jsonb_array_elements(mapping) r where r->>'answer'=opt)<>1 then raise exception 'Missing answer route' using errcode='PT409'; end if;
    select r into route from jsonb_array_elements(mapping) r where r->>'answer'=opt;
    if not exists(select 1 from jsonb_array_elements(decision#>'{data,outcomes}') o where o->>'id'=route->>'outcome')
      or not (plan->'particleIds') ? (route->>'nextStepId')
      or not exists(select 1 from jsonb_array_elements(graph->'particles') n where n->>'id'=route->>'nextStepId' and not coalesce((n->>'canvasHidden')::boolean,false))
      or (select count(*) from jsonb_array_elements(plan->'links') l where l->>'source'=decision->>'id' and l->>'outcome'=route->>'outcome')<>1
      or not exists(select 1 from jsonb_array_elements(plan->'links') l where l->>'source'=decision->>'id' and l->>'outcome'=route->>'outcome' and l->>'target'=route->>'nextStepId')
      then raise exception 'Plan route changed' using errcode='PT409'; end if;
  end loop;
  if action='bind' then
    if (select count(distinct r->>'nextStepId') from jsonb_array_elements(mapping) r)<2 then raise exception 'Choose two different routes' using errcode='22023'; end if;
    perform public.organization_form_source_command(p_actor_id,jsonb_build_object('schemaVersion',1,'action','place_form_source',
      'organizationId',org,'formId',form,'canvasId',p_command->'canvasId','placementId',placement,'operationId',p_command->'operationId',
      'expectedSourceRevision',p_command->'expectedSourceRevision','layout',p_command->'layout'));
    insert into public.workspace_plan_form_steps as binding values(org,placement,placement,form,scope,(objective->>'id')::uuid,(plan->>'id')::uuid,
      (decision->>'id')::uuid,(question->>'id')::uuid,mapping,p_command)
      on conflict(org_id,canvas_id,objective_id,plan_id,step_id) do update set placement_id=excluded.placement_id,bind_request=excluded.bind_request
        where binding.placement_id is null and binding.form_id=excluded.form_id and binding.question_id=excluded.question_id and binding.routes=excluded.routes;
    if not found then raise exception 'Review the existing form binding' using errcode='PT409'; end if;
    return jsonb_build_object('placementId',placement);
  end if;
  select * into a from public.workspace_plan_form_answers where org_id=org and binding_id=b.binding_id and actor_id=p_actor_id for update;
  if action='answer' then
    if a.operation_id=(p_command->>'operationId')::uuid then
      if a.request<>p_command then raise exception 'Answer request changed' using errcode='PT409'; end if;
    else
      if coalesce(a.revision,0) is distinct from (p_command->>'revision')::integer or public.independent_form_revision(f) is distinct from p_command->>'expectedSourceRevision'
        then raise exception 'Form or answer changed' using errcode='PT409'; end if;
      select r into route from jsonb_array_elements(mapping) r where r->>'answer'=p_command->>'answer';
      if route is null then raise exception 'Choose a listed answer' using errcode='22023'; end if;
      insert into public.workspace_plan_form_answers(org_id,binding_id,actor_id,revision,answer,outcome,next_step,operation_id,request)
        values(org,b.binding_id,p_actor_id,coalesce(a.revision,0)+1,route->>'answer',route->>'outcome',(route->>'nextStepId')::uuid,(p_command->>'operationId')::uuid,p_command)
        on conflict(org_id,binding_id,actor_id) do update set revision=excluded.revision,answer=excluded.answer,outcome=excluded.outcome,
        next_step=excluded.next_step,operation_id=excluded.operation_id,request=excluded.request,saved_at=clock_timestamp() returning * into a;
    end if;
  end if;
  return jsonb_build_object('placementId',placement,'formId',form,'revision',coalesce(a.revision,0),'answer',a.answer,'outcome',a.outcome,'nextStepId',a.next_step,
    'sourceRevision',public.independent_form_revision(f));
end $$;
revoke all on function public.workspace_plan_form_step(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.workspace_plan_form_step(uuid,jsonb) to service_role;
commit;
