-- Ordinary managed chat reuses private runs, chat controls, message snapshots
-- and result receipts. This migration enables no policy or provider.
begin;
create function public.manage_workspace_ai_conversation(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.workspace_ai_runs; root public.workspace_ai_runs; parent public.workspace_ai_runs;
 root_id uuid; parent_id uuid; canvas_id text; board jsonb; canvas jsonb;
 identity jsonb; binding jsonb; managed jsonb; target jsonb; financial jsonb; receipt jsonb;
 answer jsonb; message jsonb; prior jsonb; text_value text; outcome text; field text;
 disclosure boolean; full_identity boolean; known_roots jsonb;
begin
 if p_id is null or p_org_id is null or p_actor_id is null or p_payload is null
   or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>24000
   or p_action is null or p_action not in ('reserve','parent','read','read_stop','claim','bind','bind_stop','result','snapshot','cancel','usage') then
   raise exception 'Invalid managed conversation command' using errcode='22023'; end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed conversation actor denied' using errcode='42501'; end if;
 select * into r from public.workspace_ai_runs where id=p_id;
 if r.id is not null and (r.org_id<>p_org_id or r.actor_id<>p_actor_id) then
   raise exception 'Managed conversation owner denied' using errcode='42501'; end if;
 if p_action='read_stop' then
   if r.id is null then raise exception 'Managed conversation unavailable' using errcode='42501'; end if;
   return case when r.target->>'runtime'='managed_chat' then jsonb_build_object('state','managed','runId',r.id)
     else jsonb_build_object('state','not_managed') end;
 end if;
 if r.id is not null and (r.task<>'plan' or r.target->>'runtime' is distinct from 'managed_chat') then
   raise exception 'Managed conversation runtime denied' using errcode='42501'; end if;
 if r.id is null and p_action<>'reserve' then raise exception 'Managed conversation unavailable' using errcode='42501'; end if;
 disclosure:=p_action in ('reserve','parent','read','claim','snapshot') or (p_action='result' and p_payload->>'outcome'='succeeded');
 -- Correlation, stop and expense-only repair retain exact ownership without
 -- requiring access to private conversation content after revocation/closure.
 if disclosure then
   if not public.can_read_workspace_ai(p_org_id,p_actor_id) then raise exception 'Managed conversation access denied' using errcode='42501'; end if;
   perform public.guard_uploaded_document_organization(p_org_id);
 end if;
 perform 1 from public.ai_credit_policy where id for update;
 root_id:=case when r.id is not null then (r.target->'conversation'->>'id')::uuid else (p_payload->>'conversationId')::uuid end;
 parent_id:=case when r.id is not null then (r.target->'conversation'->>'parentId')::uuid else (p_payload->>'parentRunId')::uuid end;
 if root_id is null then raise exception 'Managed conversation root missing'; end if;
 select * into root from public.workspace_ai_runs where id=root_id for update;
 if root.id is not null and (root.org_id<>p_org_id or root.actor_id<>p_actor_id or root.target->>'runtime' is distinct from 'managed_chat'
   or root.target->'conversation'->>'id' is distinct from root.id::text or root.target->'conversation'->>'turn'<>'1') then
   raise exception 'Managed conversation root conflict' using errcode='42501'; end if;
 if parent_id is not null then
   select * into parent from public.workspace_ai_runs where id=parent_id for update;
   if parent.id is null or parent.org_id<>p_org_id or parent.actor_id<>p_actor_id or parent.target->>'runtime' is distinct from 'managed_chat'
     or parent.target->'conversation'->>'id' is distinct from root_id::text then
     raise exception 'Managed conversation parent conflict' using errcode='42501'; end if;
 end if;
 select * into r from public.workspace_ai_runs where id=p_id for update;
 canvas_id:=case when r.id is null then p_payload->'conversation'->>'canvasId' else r.target->>'canvasId' end;
 if disclosure then
   if not public.workspace_canvas_actor_can(p_org_id,coalesce(canvas_id,'default'),p_actor_id,'view') then
     raise exception 'Managed conversation canvas denied' using errcode='42501'; end if;
   select state into board from public.organization_workspace_boards where org_id=p_org_id for share;
   canvas:=board;
   if canvas_id is not null then
     select e->'state' into canvas from jsonb_array_elements(coalesce(board->'workspaceCatalog'->'entries','[]')) e where e->>'id'=canvas_id;
     if canvas is null then raise exception 'Managed conversation canvas unavailable' using errcode='42501'; end if;
   elsif coalesce((board->'workspaceCatalog'->>'defaultDeleted')::boolean,false) then
     raise exception 'Managed conversation canvas unavailable' using errcode='42501';
   end if;
   if root.id is not null and exists(select 1 from public.workspace_research_chats chat where chat.root_id=root.id and chat.deleted_at is not null) then
     raise exception 'Managed conversation deleted' using errcode='42501'; end if;
 end if;
 if p_action='reserve' then
   if (p_payload->'conversation')-array['prompt','canvasId','targetRevision']<>'{}'::jsonb
     or jsonb_typeof(p_payload->'conversation') is distinct from 'object'
     or jsonb_typeof(p_payload->'conversation'->'prompt') is distinct from 'string'
     or length(p_payload->'conversation'->>'prompt') not between 1 and 2000
     or nullif(trim(p_payload->'conversation'->>'prompt'),'') is null
     or (p_payload->'conversation'->>'targetRevision') !~ '^[0-9]+$'
     or (p_payload->>'turn') !~ '^[0-9]+$' or (p_payload->>'turn')::integer not between 1 and 12
     or p_payload->>'draftRevision' is distinct from '0' then raise exception 'Invalid managed conversation identity'; end if;
   foreach field in array array['configurationHash','inputHash','accessRevision'] loop
     if p_payload->>field is null or p_payload->>field !~ '^[a-f0-9]{64}$' then raise exception 'Invalid managed conversation hash'; end if;
   end loop;
   if parent_id is null then
     if root_id<>p_id or p_payload->>'turn'<>'1' then raise exception 'Managed conversation root conflict'; end if;
   elsif root.id is null or parent.status not in ('succeeded','failed','canceled')
     or (parent.target->'conversation'->>'turn')::integer+1<>(p_payload->>'turn')::integer
     or parent.target->>'canvasId' is distinct from canvas_id
     or parent.target->>'revision' is distinct from p_payload->'conversation'->>'targetRevision'
     or parent.usage->'managed'->'binding'->'identity'->>'configurationHash' is distinct from p_payload->>'configurationHash'
     or parent.usage->'managed'->'binding'->>'sourceFence' is distinct from 'plain_text_only'
     or exists(select 1 from public.workspace_research_drafts d where d.run_id=parent_id and (d.attempted or d.revision<>0))
     or exists(select 1 from public.workspace_ai_runs child where child.id<>p_id and child.org_id=p_org_id and child.actor_id=p_actor_id
       and child.target->'conversation'->>'id'=root_id::text and (child.target->'conversation'->>'turn')::integer>=(p_payload->>'turn')::integer) then
     raise exception 'Managed conversation changed' using errcode='40001';
   end if;
   target:=jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective',
     'organizationId',p_org_id,'userId',p_actor_id,'canvasId',p_payload->'conversation'->'canvasId',
     'revision',p_payload->'conversation'->'targetRevision','conversation',jsonb_build_object('id',root_id,'parentId',parent_id,
       'turn',p_payload->'turn','draftRevision',0));
   financial:=public.workspace_ai_managed_chat_admit_locked(p_id,p_org_id,p_actor_id,p_payload||jsonb_build_object('target',target,'prompt',p_payload->'conversation'->'prompt'));
   if financial->>'state'<>'reserved' then return financial; end if;
   identity:=jsonb_build_object('runId',p_id,'organizationId',p_org_id,'actorId',p_actor_id,'conversationId',root_id,'parentRunId',parent_id,
     'turn',p_payload->'turn','draftRevision',0,'configurationHash',p_payload->>'configurationHash','inputHash',p_payload->>'inputHash','accessRevision',p_payload->>'accessRevision');
   update public.workspace_ai_runs set provider_response_id=case when parent_id is null then null else root.provider_response_id end,
     usage=jsonb_set(usage,'{managed}',(usage->'managed')||jsonb_build_object('binding',jsonb_build_object(
       'identity',identity,'sourceFence','plain_text_only','rootTurnId',null,'receipts','{}'::jsonb))) where id=p_id;
   return financial;
 end if;
 managed:=r.usage->'managed'; binding:=managed->'binding'; identity:=binding->'identity';
 if binding->>'sourceFence' is distinct from 'plain_text_only' or identity->>'runId' is distinct from r.id::text
   or identity->>'organizationId' is distinct from p_org_id::text or identity->>'actorId' is distinct from p_actor_id::text
   or identity->>'inputHash' is distinct from r.request_hash then raise exception 'Managed conversation binding unavailable' using errcode='42501'; end if;
 full_identity:=p_action in ('claim','bind','result') or (p_action='read' and p_payload ? 'configurationHash');
 if full_identity then
   foreach field in array array['conversationId','parentRunId','turn','draftRevision','configurationHash','accessRevision','inputHash'] loop
     if p_payload->field is distinct from identity->field then raise exception 'Managed conversation revision conflict' using errcode='40001'; end if;
   end loop;
 end if;
 if p_action in ('parent','read') then
   if parent_id is not null and (parent.usage->'managed'->'binding'->>'sourceFence' is distinct from 'plain_text_only'
     or parent.target->>'canvasId' is distinct from r.target->>'canvasId') then raise exception 'Managed history source unavailable' using errcode='42501'; end if;
   select coalesce(jsonb_agg(previous.turn_id order by previous.turn),'[]') into known_roots from (
     select prior_run.usage->'managed'->'binding'->'rootTurnId' as turn_id, (prior_run.target->'conversation'->>'turn')::integer as turn
     from public.workspace_ai_runs prior_run where prior_run.org_id=p_org_id and prior_run.actor_id=p_actor_id
     and prior_run.target->'conversation'->>'id'=root_id::text and prior_run.id<>p_id
     and prior_run.usage->'managed'->'binding'->>'rootTurnId' is not null
     order by (prior_run.target->'conversation'->>'turn')::integer desc limit 12
   ) previous;
   return jsonb_build_object('state','authorized','identity',identity,'canvasId',r.target->'canvasId',
     'providerSessionId',r.provider_response_id,'rootTurnId',binding->'rootTurnId',
     'previousRootTurnId',parent.usage->'managed'->'binding'->'rootTurnId','knownRootTurnIds',known_roots)
     ||case when p_action='parent' then jsonb_build_object('status',r.status,'targetRevision',r.target->'revision') else '{}'::jsonb end;
 end if;
 if p_action='claim' then
   if (parent_id is null) is distinct from (p_payload->>'kind'='start') then raise exception 'Managed conversation claim kind conflict'; end if;
   return public.workspace_ai_managed_chat_claim_locked(p_id,p_org_id,p_actor_id,p_payload);
 end if;
 if p_action='cancel' then
   return public.workspace_ai_managed_chat_claim_locked(p_id,p_org_id,p_actor_id,p_payload||jsonb_build_object('kind','cancel'));
 end if;
 if p_action in ('bind','bind_stop') then
   if p_payload->>'transport' is null or p_payload->>'transport' not in ('accepted','unknown') then raise exception 'Invalid managed transport receipt'; end if;
   if p_payload->>'providerRequestId' is not null and (length(p_payload->>'providerRequestId')>200 or p_payload->>'providerRequestId' !~ '^[A-Za-z0-9_-]+$') then raise exception 'Invalid managed request identity'; end if;
   if p_action='bind_stop' then
     if p_payload->>'operationId' is null or managed->'dispatch'->'cancel' is null
       or managed->'dispatch'->'cancel'->>'operationId' is distinct from p_payload->>'operationId'
       or r.provider_response_id is distinct from p_payload->>'providerSessionId' then raise exception 'Managed stop receipt conflict'; end if;
     field:='cancel';
   else
     if not (managed->'dispatch' ? 'input') then raise exception 'Managed input not claimed'; end if;
     if p_payload->>'providerSessionId' is not null and (length(p_payload->>'providerSessionId') not between 1 and 200
       or (r.provider_response_id is not null and r.provider_response_id is distinct from p_payload->>'providerSessionId')
       or exists(select 1 from public.workspace_ai_runs other where other.id<>p_id and other.provider_response_id=p_payload->>'providerSessionId'
         and other.target->'conversation'->>'id' is distinct from root_id::text)) then raise exception 'Managed provider session conflict'; end if;
     if p_payload->>'rootTurnId' is not null and (p_payload->>'providerSessionId' is null or length(p_payload->>'rootTurnId') not between 1 and 200
       or (binding->>'rootTurnId' is not null and binding->>'rootTurnId' is distinct from p_payload->>'rootTurnId')
       or exists(select 1 from public.workspace_ai_runs other where other.id<>p_id and other.provider_response_id=p_payload->>'providerSessionId'
         and other.usage->'managed'->'binding'->>'rootTurnId'=p_payload->>'rootTurnId')) then raise exception 'Managed provider root conflict'; end if;
     -- JSON null must not mask a later observed provider root.
     binding:=jsonb_set(binding,'{rootTurnId}',case when binding->>'rootTurnId' is null
       then coalesce(p_payload->'rootTurnId','null'::jsonb) else binding->'rootTurnId' end);
     field:=case when binding->'receipts' ? 'input' and p_payload->>'rootTurnId' is not null then 'root' else 'input' end;
   end if;
   receipt:=jsonb_build_object('transport',p_payload->>'transport','providerSessionId',p_payload->'providerSessionId',
     'rootTurnId',p_payload->'rootTurnId','providerRequestId',p_payload->'providerRequestId');
   prior:=binding->'receipts'->field;
   if prior is not null and prior->>'transport'='accepted' and p_payload->>'transport'='unknown' then
     return jsonb_build_object('state','recorded','runId',p_id); end if;
   binding:=jsonb_set(binding,array['receipts',field],receipt);
   update public.workspace_ai_runs set provider_response_id=coalesce(provider_response_id,p_payload->>'providerSessionId'),
     usage=jsonb_set(usage,'{managed,binding}',binding) where id=p_id;
   return jsonb_build_object('state','recorded','runId',p_id);
 end if;
 if p_action='result' then
   outcome:=p_payload->>'outcome'; text_value:=p_payload->>'replyText';
   select result into prior from public.workspace_ai_result_receipts where run_id=p_id;
   if prior is not null and (prior->>'status' is distinct from outcome or prior->>'replyKind' is distinct from p_payload->>'replyKind'
     or prior->>'replySha256' is distinct from case when text_value is null then null else encode(sha256(convert_to(text_value,'UTF8')),'hex') end) then
     raise exception 'Managed conversation result replay conflict'; end if;
   if outcome='succeeded' then
     if p_payload->>'replyKind' is null or p_payload->>'replyKind' not in ('answer','clarify')
       or text_value is null or length(text_value) not between 1 and 1500 or nullif(trim(text_value),'') is null then raise exception 'Invalid managed answer'; end if;
     answer:=jsonb_build_object('responseKind',p_payload->>'replyKind','title',case when p_payload->>'replyKind'='clarify' then 'Clarification' else 'Answer' end,
       'summary',text_value,'items','[]'::jsonb,'decisions','[]'::jsonb,'removeReferences','[]'::jsonb,'questions','[]'::jsonb,'sources','[]'::jsonb,
       'dependencies',jsonb_build_object('version',1,'contextFingerprint',identity->>'accessRevision','records','[]'::jsonb),
       'runId',p_id,'target',(r.target-array['runtime','kind','userId','conversation']));
     update public.workspace_ai_runs set proposal=answer::text where id=p_id;
   elsif outcome in ('failed','canceled') then
     if text_value is not null or p_payload->>'replyKind' is not null then raise exception 'Failed managed turn cannot publish text'; end if;
   else raise exception 'Invalid managed terminal outcome'; end if;
   financial:=public.workspace_ai_managed_chat_record_locked(p_id,p_org_id,p_actor_id,p_payload);
   -- Reuse the established message snapshot trigger, then verify its identity
   -- before returning the financial/publication receipt from this transaction.
   select conversation_messages into message from public.workspace_ai_runs where id=p_id;
   if message->0->>'id' is distinct from p_id::text||':user'
     or (outcome='succeeded' and (message->1->>'id' is distinct from p_id::text||':assistant'
       or message->1->'parts'->0->>'text' is distinct from text_value)) then raise exception 'Managed message publication failed'; end if;
   return financial;
 end if;
 if p_action='usage' then
   if p_payload->'readOnly' is distinct from 'true'::jsonb then
     perform public.workspace_ai_managed_chat_record_locked(p_id,p_org_id,p_actor_id,p_payload||jsonb_build_object('operation','usage'));
     select * into r from public.workspace_ai_runs where id=p_id;
   end if;
   financial:=r.usage->'managed'->'accounting';
   return jsonb_build_object('state','known','runId',p_id,'memberBilling',coalesce(financial->>'memberBilling','disabled'),
     'memberChargedCredits',r.charged_credits,'providerCostState',r.provider_cost_state,'maximumProviderExposureMicrodollars',r.max_provider_microdollars,
     'observedHighWaterMicrodollars',coalesce((financial->>'observedHighWaterMicrodollars')::bigint,0),'estimatedMicrodollars',financial->'estimatedMicrodollars');
 end if;
 if p_action='snapshot' then
   if r.status='succeeded' then
     answer:=r.proposal::jsonb;
     if answer->>'responseKind' not in ('answer','clarify') or answer->'sources'<>'[]'::jsonb
       or answer->'dependencies'->'records'<>'[]'::jsonb or answer->>'runId' is distinct from p_id::text then raise exception 'Managed saved answer unavailable'; end if;
   end if;
   return jsonb_build_object('version',1,'id',p_id,'status',r.status,'credits',r.charged_credits,'result',answer,
     'resultRevision',case when r.status='succeeded' then 1 else null end,'applicability',case when r.status='succeeded' then 'read_only' else 'unavailable' end);
 end if;
 raise exception 'Unsupported managed conversation action';
end $$;
revoke all on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
