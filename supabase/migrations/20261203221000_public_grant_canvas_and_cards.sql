begin;
-- Keep the optional, separately verified submission timing supplied by the notice.
create or replace function public.manage_workspace_ai_grants_evidence(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  run public.workspace_ai_runs%rowtype; prior public.workspace_ai_public_grants_evidence%rowtype;
  tool jsonb:=p_payload->'publicFunding'; evidence jsonb:=tool->'evidence'; reply jsonb; notice jsonb;
  receipt jsonb; authz jsonb; result jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Funding evidence unavailable' using errcode='42501'; end if;
  if p_action='read' then
    authz:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
    if authz->>'state' is distinct from 'authorized' or authz->'canvasId' is distinct from p_payload->'canvasId' then
      raise exception 'Funding history unavailable' using errcode='42501'; end if;
    select * into prior from public.workspace_ai_public_grants_evidence where run_id=p_id;
    if not found then return jsonb_build_object('state','absent','runId',p_id); end if;
    if prior.org_id<>p_org_id or prior.actor_id<>p_actor_id or prior.conversation_id::text is distinct from authz#>>'{identity,conversationId}'
      or prior.turn::text is distinct from authz#>>'{identity,turn}' then raise exception 'Funding history changed' using errcode='42501'; end if;
    return jsonb_build_object('state','recorded','runId',p_id,'evidence',prior.receipt->'evidence');
  end if;
  if p_action is distinct from 'result' or p_payload->>'outcome' is distinct from 'succeeded' or p_payload->>'replyKind' is distinct from 'answer'
    or p_payload ? 'worksheet' or jsonb_typeof(tool) is distinct from 'object' or tool-array['callId','evidence']<>'{}'::jsonb
    or coalesce(length(btrim(tool->>'callId')),0) not between 1 and 200
    or evidence-array['version','provider','observedAt','notices']<>'{}'::jsonb or evidence->'version' is distinct from '1'::jsonb
    or evidence->>'provider' is distinct from 'grants_gov' or (evidence->>'observedAt')::timestamptz is null
    or jsonb_typeof(evidence->'notices') is distinct from 'array' or jsonb_array_length(evidence->'notices') not between 1 and 2 then
    raise exception 'Invalid public funding evidence' using errcode='22023'; end if;
  reply:=(p_payload->>'replyText')::jsonb;
  if reply->>'kind' is distinct from 'funding_reply' or reply->'resourceId' is distinct from 'null'::jsonb
    or reply->'references' is distinct from '[]'::jsonb or reply->'publicNotices' is distinct from 'true'::jsonb then
    raise exception 'Invalid public funding reply' using errcode='22023'; end if;
  for notice in select value from jsonb_array_elements(evidence->'notices') loop
    if jsonb_typeof(notice) is distinct from 'object' or not notice ?& array['externalId','title','status','deadlineDate','sourceRevision','fields']
      or notice-array['externalId','title','status','deadlineDate','deadlineDescription','sourceRevision','fields']<>'{}'::jsonb
      or coalesce(notice->>'externalId','') !~ '^[0-9]{1,12}$' or coalesce(notice->>'status','') not in ('posted','forecasted')
      or coalesce(length(notice->>'title'),0) not between 1 and 1000 or coalesce(length(notice->>'sourceRevision'),0) not between 1 and 200
      or (notice->>'deadlineDate' is not null and notice->>'deadlineDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
      or exists(select 1 from jsonb_each_text(notice->'fields') x where length(x.value) not between 1 and 300)
      or jsonb_typeof(notice->'fields') is distinct from 'object' or not (notice->'fields') ?& array['title','status']
      or (notice ? 'deadlineDescription' and (jsonb_typeof(notice->'deadlineDescription') is distinct from 'string' or length(btrim(notice->>'deadlineDescription')) not between 1 and 5000))
      or ((notice->'fields') ? 'deadlineDescription') is distinct from (notice ? 'deadlineDescription')
      or ((notice->'fields') ? 'deadlineDescription' and jsonb_typeof(notice#>'{fields,deadlineDescription}') is distinct from 'string')
      or (notice->'fields')-array['title','status','deadlineDate','deadlineDescription']<>'{}'::jsonb
      or ((notice->'fields') ? 'deadlineDate') is distinct from (notice->>'deadlineDate' is not null)
      or position(('https://www.grants.gov/search-results-detail/'||(notice->>'externalId')||')') in coalesce(reply->>'text',''))=0 then
      raise exception 'Public funding source mismatch' using errcode='22023'; end if;
  end loop;
  select * into run from public.workspace_ai_runs where id=p_id and org_id=p_org_id and actor_id=p_actor_id for update;
  if not found or btrim(run.prompt) !~* '^(please +)?search grants\.gov for +("[^"[:cntrl:]]{2,100}"|“[^“”[:cntrl:]]{2,100}”)[.!?]?$'
    or run.provider_response_id is distinct from p_payload->>'providerSessionId'
    or run.usage#>>'{managed,binding,rootTurnId}' is distinct from p_payload->>'rootTurnId'
    or run.target#>>'{conversation,id}' is distinct from p_payload->>'conversationId'
    or run.target#>>'{conversation,turn}' is distinct from p_payload->>'turn' then
    raise exception 'Funding tool binding changed' using errcode='42501'; end if;
  receipt:=tool||jsonb_build_object('session',p_payload->>'providerSessionId','root',p_payload->>'rootTurnId');
  select * into prior from public.workspace_ai_public_grants_evidence where run_id=p_id;
  if found then
    if prior.receipt is distinct from receipt then raise exception 'Funding evidence changed' using errcode='40001'; end if;
  elsif run.status='succeeded' then
    -- Historical prose, including model-supplied URLs, is never retroactively promoted.
    raise exception 'No original funding receipt' using errcode='40001';
  end if;
  result:=public.manage_workspace_ai_conversation('result',p_id,p_org_id,p_actor_id,p_payload-'publicFunding');
  if result->>'state'='recorded' then
    insert into public.workspace_ai_public_grants_evidence values(p_id,p_org_id,p_actor_id,(p_payload->>'conversationId')::uuid,(p_payload->>'turn')::int,receipt)
      on conflict (run_id) do nothing;
  end if;
  return result;
end $$;
create or replace function public.resolve_managed_grant_plan_source(p_parent uuid,p_org uuid,p_actor uuid,p_canvas jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare parent_auth jsonb; source_id uuid; observed jsonb; notice jsonb; stamp timestamptz;
begin
  parent_auth:=public.manage_workspace_ai_conversation('read',p_parent,p_org,p_actor,'{}'::jsonb);
  if parent_auth->>'state' is distinct from 'authorized' or parent_auth->'canvasId' is distinct from p_canvas then
    raise exception 'Funding conversation unavailable' using errcode='42501'; end if;
  -- A nearer explicit search with no verified result must never select an older
  -- opportunity. The conversation turn index bounds this to the authorized parent.
  select r.id into source_id from public.workspace_ai_runs r
    where r.org_id=p_org and r.actor_id=p_actor and r.target ? 'conversation'
      and r.target->'conversation'->>'id'=parent_auth#>>'{identity,conversationId}'
      and (r.target->'conversation'->>'turn')::integer <= (parent_auth#>>'{identity,turn}')::integer
      and btrim(r.prompt) ~* '^(please +)?search grants\.gov for +("[^"[:cntrl:]]{2,100}"|“[^“”[:cntrl:]]{2,100}”)[.!?]?$'
    order by (r.target->'conversation'->>'turn')::integer desc limit 1;
  if not found then raise exception 'No prior verified funding search' using errcode='40001'; end if;
  observed:=public.manage_workspace_ai_grants_evidence('read',source_id,p_org,p_actor,jsonb_build_object('canvasId',p_canvas));
  if observed->>'state' is distinct from 'recorded' then raise exception 'No verified notices in selected search' using errcode='40001'; end if;
  stamp:=(observed#>>'{evidence,observedAt}')::timestamptz;
  -- Same seven-day verification window, five-minute clock allowance and
  -- worldwide date-only deadline boundary as Finance opportunity matching.
  if stamp<clock_timestamp()-interval '7 days' or stamp>clock_timestamp()+interval '5 minutes' then
    raise exception 'Refresh the verified notices' using errcode='40001'; end if;
  for notice in select value from jsonb_array_elements(observed#>'{evidence,notices}') loop
    if notice->>'status' not in ('posted','forecasted') or (notice->>'deadlineDate' is not null and
      ((notice->>'deadlineDate')::date::timestamp at time zone 'UTC')+interval '36 hours'<clock_timestamp()) then
      raise exception 'Refresh the verified notices' using errcode='40001'; end if;
  end loop;
  return jsonb_build_object('binding',jsonb_build_object('sourceRunId',source_id,'digest',
    encode(sha256(convert_to((observed->'evidence')::text,'UTF8')),'hex')),'evidence',observed->'evidence');
end $$;

-- Each application-owned output has a distinct explicit request and receipt marker.
create or replace function public.manage_workspace_ai_grant_plan(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  prior public.workspace_ai_public_grant_plans%rowtype; run public.workspace_ai_runs%rowtype;
  parent uuid; source jsonb; binding jsonb:=p_payload->'publicGrantPlan'; result jsonb; authz jsonb; canvas jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Funding plan unavailable' using errcode='42501'; end if;
  if p_action='prepare' then
    source:=public.resolve_managed_grant_plan_source(p_id,p_org_id,p_actor_id,p_payload->'canvasId');
    return jsonb_build_object('state','ready','runId',p_id)||source;
  end if;
  if p_action='read' then
    authz:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
    if authz->>'state' is distinct from 'authorized' or authz->'canvasId' is distinct from p_payload->'canvasId' then
      raise exception 'Funding plan unavailable' using errcode='42501'; end if;
    select * into prior from public.workspace_ai_public_grant_plans where run_id=p_id;
    if not found then return jsonb_build_object('state','absent','runId',p_id); end if;
    source:=public.resolve_managed_grant_plan_source(prior.parent_id,p_org_id,p_actor_id,authz->'canvasId');
    if source#>>'{binding,sourceRunId}' is distinct from prior.source_id::text or source#>>'{binding,digest}' is distinct from prior.digest then
      raise exception 'Verified funding source changed' using errcode='40001'; end if;
    return jsonb_build_object('state','ready','runId',p_id)||source;
  end if;
  if p_action is distinct from 'result' or p_payload->>'outcome' is distinct from 'succeeded' or p_payload->>'replyKind' is distinct from 'answer'
    or coalesce(p_payload->>'replyText','') not in ('Grant planning draft prepared.','Grant canvas proposal prepared.','Grant notice comparison prepared.') or p_payload ?| array['worksheet','publicFunding','cellReviewCallId','canvasPlan']
    or jsonb_typeof(binding) is distinct from 'object' then raise exception 'Invalid funding plan result' using errcode='22023'; end if;
  select * into run from public.workspace_ai_runs r where r.id=p_id and r.org_id=p_org_id and r.actor_id=p_actor_id for update;
  if not found or not (
    (p_payload->>'replyText'='Grant planning draft prepared.' and btrim(regexp_replace(run.prompt,'[[:space:]]+',' ','g')) ~* '^(please )?(draft|write|create|prepare) (a |an )?(grant (application |pursuit )?plan|fundraising plan)( draft)? (using|from|based on) (those|these|the (previous|saved)) grants\.gov notices[.!?]?$') or
    (p_payload->>'replyText'='Grant canvas proposal prepared.' and btrim(regexp_replace(run.prompt,'[[:space:]]+',' ','g')) ~* '^(please )?(draft|write|create|prepare) (a |an )?(grant )?canvas plan (using|from|based on) (those|these|the (previous|saved)) grants\.gov notices[.!?]?$') or
    (p_payload->>'replyText'='Grant notice comparison prepared.' and btrim(regexp_replace(run.prompt,'[[:space:]]+',' ','g')) ~* '^(please )?(show|display|compare) (those|these|the (previous|saved)) grants\.gov notices (as|in) (a |an )?(comparison |summary )?(card|widget)[.!?]?$')
  )
    or run.provider_response_id is distinct from p_payload->>'providerSessionId' or run.usage#>>'{managed,binding,rootTurnId}' is distinct from p_payload->>'rootTurnId' then
    raise exception 'Invalid planning request' using errcode='42501'; end if;
  parent:=(run.target#>>'{conversation,parentId}')::uuid;canvas:=run.target->'canvasId';
  if parent is null or parent::text is distinct from p_payload->>'parentRunId' then raise exception 'Funding parent unavailable' using errcode='42501'; end if;
  source:=public.resolve_managed_grant_plan_source(parent,p_org_id,p_actor_id,canvas);
  if source->'binding' is distinct from binding then raise exception 'Funding evidence changed' using errcode='40001'; end if;
  select * into prior from public.workspace_ai_public_grant_plans where run_id=p_id;
  if found then
    if prior.parent_id<>parent or prior.source_id::text is distinct from binding->>'sourceRunId' or prior.digest is distinct from binding->>'digest' then
      raise exception 'Funding draft replay changed' using errcode='40001'; end if;
  elsif run.status='succeeded' then raise exception 'No original funding draft receipt' using errcode='40001'; end if;
  result:=public.manage_workspace_ai_conversation('result',p_id,p_org_id,p_actor_id,p_payload-'publicGrantPlan');
  if result->>'state'='recorded' then
    insert into public.workspace_ai_public_grant_plans values(p_id,parent,(binding->>'sourceRunId')::uuid,binding->>'digest') on conflict(run_id) do nothing;
  end if;
  return result;
end $$;

-- The accounting transcript remains an ordinary managed reply. Only the
-- separately bound, currently authorized canvas output can enter the draft CAS.
create or replace function public.guard_workspace_reply_draft() returns trigger
language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs%rowtype; receipt jsonb;
begin
  select * into run from public.workspace_ai_runs r where r.id=new.run_id;
  if run.conversation_messages#>>'{1,parts,1,type}'='data-reply' then
    if run.target->>'runtime'='managed_chat' and run.proposal::jsonb->>'summary'='Grant canvas proposal prepared.'
      and exists(select 1 from public.workspace_ai_public_grant_plans p where p.run_id=run.id) then
      receipt:=public.manage_workspace_ai_grant_plan('read',run.id,run.org_id,run.actor_id,jsonb_build_object('canvasId',run.target->'canvasId'));
      if receipt->>'state'='ready' then return new; end if;
    end if;
    raise exception 'Chat replies have no editable plan draft' using errcode='42501';
  end if;
  return new;
end $$;

-- Accepting the plan copies only dated public citations into the canvas. Lock
-- the private source and its conversation through the native board CAS. Later
-- board reads use destination access; the saved plan is independent of chat deletion.
create or replace function public.commit_grant_canvas_plan(p_run_id uuid,p_canvas_id uuid,p_org_id uuid,p_actor_id uuid,
  p_expected_revision timestamptz,p_expected_state jsonb,p_state jsonb,p_expected_projection jsonb default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare receipt jsonb; run public.workspace_ai_runs%rowtype; destination jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Plan unavailable' using errcode='42501';
  end if;
  -- Acquire the canonical policy, root, parent and child run locks in the
  -- same order as terminal accounting and conversation deletion.
  receipt:=public.manage_workspace_ai_conversation('read',p_run_id,p_org_id,p_actor_id,'{}'::jsonb);
  if receipt->>'state' is distinct from 'authorized' then raise exception 'Plan unavailable' using errcode='42501'; end if;
  select * into strict run from public.workspace_ai_runs where id=p_run_id and org_id=p_org_id and actor_id=p_actor_id;
  if run.status<>'succeeded' or (run.proposal::jsonb)->>'summary' is distinct from 'Grant canvas proposal prepared.'
    or (run.target->>'canvasId')::uuid is distinct from p_canvas_id then raise exception 'Invalid plan destination' using errcode='42501'; end if;
  perform 1 from public.workspace_ai_public_grants_evidence e join public.workspace_ai_public_grant_plans p
    on p.source_id=e.run_id where p.run_id=p_run_id for share of e,p;
  receipt:=public.manage_workspace_ai_grant_plan('read',p_run_id,p_org_id,p_actor_id,jsonb_build_object('canvasId',p_canvas_id));
  if receipt->>'state' is distinct from 'ready' then raise exception 'Funding source changed' using errcode='40001'; end if;
  if p_canvas_id is null then destination:=p_state-'workspaceCatalog'; else
    select e->'state' into destination from jsonb_array_elements(p_state#>'{workspaceCatalog,entries}') e where e->>'id'=p_canvas_id::text;
  end if;
  if not exists (select 1 from jsonb_array_elements(destination#>'{particleGraph,particles}') n,
    lateral jsonb_array_elements(n#>'{data,planning,proposals}') p where n->>'type'='objective' and p->>'researchRunId'=p_run_id::text)
    then raise exception 'Plan destination changed' using errcode='40001'; end if;
  return public.commit_workspace_board(p_org_id,p_actor_id,p_expected_revision,p_expected_state,p_state,p_expected_projection);
end $$;
revoke all on function public.commit_grant_canvas_plan(uuid,uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commit_grant_canvas_plan(uuid,uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;
-- A card or canvas receipt cannot enter the private document writer.
create or replace function public.manage_saved_public_grant_document(p_action text,p_run uuid,p_org uuid,p_actor uuid,p_canvas text,
  p_digest text,p_revision timestamptz default null,p_section jsonb default null,p_support boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org public.organizations; origin public.workspace_ai_saved_grant_documents; proof jsonb;
  chat uuid; id text:='chat-document-'||p_run::text; existing jsonb; roadmap jsonb; sections jsonb; profile jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or public.organization_activity_actor_id() is distinct from p_actor
   or p_action is null or p_action not in ('read','create') then raise exception 'Document unavailable' using errcode='42501'; end if;
 select * into org from public.organizations where user_id=p_org for update nowait;
 if not found then raise exception 'Document unavailable' using errcode='42501'; end if;
 -- Keep the source turn, its dates and its personal chat stable through promotion.
 select e.conversation_id into chat from public.workspace_ai_public_grants_evidence e join public.workspace_ai_public_grant_plans p
   on p.source_id=e.run_id where p.run_id=p_run and e.org_id=p_org and e.actor_id=p_actor for share of e,p;
 if not found or public.manage_workspace_research_conversation(p_org,p_actor,p_canvas,chat,'read')->'deleted' is distinct from 'false'::jsonb
   then raise exception 'Grant chat unavailable' using errcode='42501'; end if;
 perform 1 from public.workspace_ai_runs r join public.workspace_ai_public_grant_plans p on p.run_id=r.id
   where r.id=p_run and r.org_id=p_org and r.actor_id=p_actor and r.status='succeeded'
     and r.proposal::jsonb->>'responseKind'='answer'
     and r.proposal::jsonb->>'summary'='Grant planning draft prepared.' for share of r;
 if not found then raise exception 'Grant document unavailable' using errcode='42501'; end if;
 proof:=public.manage_workspace_ai_grant_plan('read',p_run,p_org,p_actor,jsonb_build_object('canvasId',p_canvas));
 if proof->>'state' is distinct from 'ready' or proof#>>'{binding,digest}' is distinct from p_digest or p_digest is null then
   raise exception 'Grant source changed' using errcode='40001'; end if;
 profile:=coalesce(org.profile,'{}'::jsonb);
 roadmap:=coalesce(profile->'roadmap','{}'::jsonb); sections:=coalesce(roadmap->'sections','[]'::jsonb);
 if jsonb_typeof(roadmap)<>'object' or jsonb_typeof(sections)<>'array' then raise exception 'Document structure changed' using errcode='40001'; end if;
 select entry into existing from jsonb_array_elements(sections) entry where entry->>'id'=id;
 select * into origin from public.workspace_ai_saved_grant_documents where run_id=p_run;
 if found then
   if origin.removed_at is not null or origin.org_id<>p_org or origin.actor_id<>p_actor or origin.source_digest<>p_digest or existing is null
     or existing->'isPublic' is distinct from 'false'::jsonb or existing->>'lastUpdated' is null or existing->>'driveSource' is not null
     or coalesce(existing->>'documentSource','editor')<>'editor' then raise exception 'Grant document changed' using errcode='40001'; end if;
   return jsonb_build_object('state','saved','sectionId',id,'updatedAt',existing->>'lastUpdated');
 end if;
 if existing is not null then raise exception 'Document ID is occupied' using errcode='40001'; end if;
 if p_action='read' then return jsonb_build_object('state','absent','sectionId',id); end if;
 if p_revision is null or p_revision is distinct from org.updated_at or jsonb_typeof(p_section) is distinct from 'object'
    or p_section->>'id' is distinct from id or p_section->>'title' is distinct from 'Grant pursuit plan'
    or p_section->'isPublic' is distinct from 'false'::jsonb or p_section->>'status' is distinct from 'in_progress'
    or p_section->>'lastUpdated' is null or nullif(p_section->>'content','') is null or p_section->>'driveSource' is not null
    or coalesce(p_section->>'documentSource','editor')<>'editor' or p_section ? 'publishedContent' then
   raise exception 'Grant document changed' using errcode='40001'; end if;
 -- Append only the new canonical section. All other saved fields and unrelated sections remain untouched.
 profile:=jsonb_set(profile,'{roadmap}',jsonb_set(roadmap,'{sections}',sections||jsonb_build_array(p_section)));
 if not public.commit_roadmap_profile(p_org,p_revision,profile,p_support,true) then raise exception 'Destination changed' using errcode='40001'; end if;
 insert into public.workspace_ai_saved_grant_documents(run_id,org_id,actor_id,source_digest,section_id,initial_revision,initial_body_sha256)
   values(p_run,p_org,p_actor,p_digest,id,p_section->>'lastUpdated',encode(sha256(convert_to(p_section->>'content','UTF8')),'hex'));
 return jsonb_build_object('state','saved','sectionId',id,'updatedAt',p_section->>'lastUpdated');
end $$;
commit;
