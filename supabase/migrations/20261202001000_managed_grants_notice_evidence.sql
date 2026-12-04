begin;
-- Contains public source facts, but their association with a member's search
-- is private to its original managed conversation.
create table public.workspace_ai_public_grants_evidence (
  run_id uuid primary key references public.workspace_ai_runs(id) on delete cascade,
  org_id uuid not null, actor_id uuid not null, conversation_id uuid not null, turn integer not null,
  receipt jsonb not null
);
alter table public.workspace_ai_public_grants_evidence enable row level security;
revoke all on public.workspace_ai_public_grants_evidence from public,anon,authenticated,service_role;

create function public.manage_workspace_ai_grants_evidence(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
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
      or notice-array['externalId','title','status','deadlineDate','sourceRevision','fields']<>'{}'::jsonb
      or coalesce(notice->>'externalId','') !~ '^[0-9]{1,12}$' or coalesce(notice->>'status','') not in ('posted','forecasted')
      or coalesce(length(notice->>'title'),0) not between 1 and 1000 or coalesce(length(notice->>'sourceRevision'),0) not between 1 and 200
      or (notice->>'deadlineDate' is not null and notice->>'deadlineDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
      or exists(select 1 from jsonb_each_text(notice->'fields') x where length(x.value) not between 1 and 300)
      or jsonb_typeof(notice->'fields') is distinct from 'object' or not (notice->'fields') ?& array['title','status']
      or (notice->'fields')-array['title','status','deadlineDate']<>'{}'::jsonb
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
revoke all on function public.manage_workspace_ai_grants_evidence(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_grants_evidence(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
