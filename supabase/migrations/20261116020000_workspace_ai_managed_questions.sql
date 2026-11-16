-- Question-profile BUILD only. No policy, authorization, quota, wallet or provider
-- is enabled. Historical migrations and plain-profile semantics remain intact.
begin;
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)'::regprocedure) is distinct from '79af70bcec41df4815c68e36637b8ca9' then raise exception 'Question foundation drift: workspace_ai_managed_chat_admit_locked';end if;
 if (select md5(prosrc) from pg_proc where oid='public.read_workspace_ai_staging_managed_policy(uuid,uuid,uuid,text,text)'::regprocedure) is distinct from '2c62eb406ec06ae477eb036a60a55205' then raise exception 'Question foundation drift: read_workspace_ai_staging_managed_policy';end if;
 if (select md5(prosrc) from pg_proc where oid='public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure)
   is distinct from '6f8aadf160cd63f7216f2c6e1e9ac2aa' then raise exception 'Managed conversation foundation drift';end if;
end $$;
alter table public.workspace_ai_staging_managed_policies add column question_profile_hash text
 check (question_profile_hash is null or question_profile_hash ~ '^[a-f0-9]{64}$');
create function public.guard_workspace_ai_question_policy() returns trigger
language plpgsql security definer set search_path='' as $$ begin
 if new.question_profile_hash is distinct from old.question_profile_hash then
   raise exception 'Question profile approval requires a new policy row';end if;
 return new;
end $$;
create trigger workspace_ai_question_policy_guard before update on public.workspace_ai_staging_managed_policies
 for each row execute function public.guard_workspace_ai_question_policy();
revoke all on function public.guard_workspace_ai_question_policy() from public,anon,authenticated,service_role;

create or replace function public.read_workspace_ai_staging_managed_policy(p_org_id uuid,p_actor_id uuid,p_policy_id uuid,p_environment text,p_provider_project_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare readiness jsonb; profile_hash text;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or not public.can_use_workspace_ai(p_org_id,p_actor_id) then raise exception 'Staging readiness actor denied' using errcode='42501';end if;
 perform public.guard_uploaded_document_organization(p_org_id);
 readiness:=public.workspace_ai_staging_managed_status_locked(p_org_id,p_actor_id,p_policy_id,p_environment,p_provider_project_id);
 select question_profile_hash into profile_hash from public.workspace_ai_staging_managed_policies where id=p_policy_id;
 -- Rolling compatibility: old strict plain clients must see the exact old shape.
 if readiness->>'state'='ready' and profile_hash is not null then
   readiness:=readiness||jsonb_build_object('questionProfileHash',profile_hash);end if;
 return readiness;
end $$;

-- Retain the original router body and entrypoint OID. Plain calls delegate
-- unchanged; a question profile requires its own immutable approval before reserve.
do $$ declare definition text; needle text; begin
 definition:=pg_get_functiondef('public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb)'::regprocedure);
 needle:='CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_admit_locked(';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'Question admission signature drift';end if;
 execute replace(definition,needle,'CREATE OR REPLACE FUNCTION public.workspace_ai_managed_chat_admit_before_questions_locked(');
end $$;
revoke all on function public.workspace_ai_managed_chat_admit_before_questions_locked(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create or replace function public.workspace_ai_managed_chat_admit_locked(p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare profile_hash text:=p_payload->>'questionProfileHash'; policy public.workspace_ai_staging_managed_policies; result jsonb; run public.workspace_ai_runs; work jsonb;
begin
 if profile_hash is null then return public.workspace_ai_managed_chat_admit_before_questions_locked(p_id,p_org_id,p_actor_id,p_payload);end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
   or profile_hash !~ '^[a-f0-9]{64}$' or profile_hash is distinct from p_payload->>'configurationHash'
   or jsonb_typeof(p_payload->'staging') is distinct from 'object' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
 select * into policy from public.workspace_ai_staging_managed_policies where id=(p_payload->'staging'->>'policyId')::uuid for update;
 if policy.id is null or policy.question_profile_hash is distinct from profile_hash then
   return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 if run.id is not null and run.usage->'managed'->'accounting'->>'questionProfileHash' is distinct from profile_hash then
   raise exception 'Question profile reservation conflict';end if;
 result:=public.workspace_ai_managed_chat_admit_before_questions_locked(p_id,p_org_id,p_actor_id,p_payload);
 if result->>'state'='reserved' then
   select * into run from public.workspace_ai_runs where id=p_id for update;
   work:=jsonb_build_object('profileHash',profile_hash,'totalMilliseconds',120000,'consumedMilliseconds',0,
     'initialSegmentId',null,'segmentId',null,'startedAt',null,'humanDeadlineAt',least(policy.expires_at,run.created_at+interval '24 hours'),'replyPrefix','');
   update public.workspace_ai_runs set usage=jsonb_set(usage,'{managed}',(usage->'managed')||jsonb_build_object(
     'accounting',(usage->'managed'->'accounting')||jsonb_build_object('questionProfileHash',profile_hash),
     'questionWork',work,'questions','{}'::jsonb,'currentQuestionId',null)) where id=p_id;
 end if;
 return result;
end $$;
revoke all on function public.workspace_ai_managed_chat_admit_locked(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.guard_workspace_ai_question_run() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb:=old.usage->'managed'; next_state jsonb:=new.usage->'managed'; old_work jsonb; new_work jsonb; item record; next_question jsonb;
begin
 if previous->'accounting'->>'questionProfileHash' is null then return new;end if;
 old_work:=previous->'questionWork';new_work:=next_state->'questionWork';
 if next_state->'accounting'->'questionProfileHash' is distinct from previous->'accounting'->'questionProfileHash'
   or new_work->'profileHash' is distinct from old_work->'profileHash'
   or new_work->'humanDeadlineAt' is distinct from old_work->'humanDeadlineAt'
   or new_work->>'totalMilliseconds' is distinct from '120000'
   or (old_work->>'initialSegmentId' is not null and new_work->'initialSegmentId' is distinct from old_work->'initialSegmentId')
   or coalesce((new_work->>'consumedMilliseconds')::bigint,-1) not between (old_work->>'consumedMilliseconds')::bigint and 120000
   or (old_work->>'segmentId' is not null and new_work->>'segmentId' is not null
     and (old_work->'segmentId' is distinct from new_work->'segmentId' or old_work->'startedAt' is distinct from new_work->'startedAt')) then
   raise exception 'Question profile budget and identity cannot reset';end if;
 for item in select key,value from jsonb_each(coalesce(previous->'questions','{}'::jsonb)) loop
   next_question:=next_state->'questions'->item.key;
   if next_question is null or next_question->'binding' is distinct from item.value->'binding'
     or next_question->'questionnaire' is distinct from item.value->'questionnaire'
     or next_question->'revision' is distinct from item.value->'revision'
     or (item.value->'response' is not null and item.value->'response'<>'null'::jsonb
       and next_question->'response' is distinct from item.value->'response')
     or (item.value->'cancellation' is not null and item.value->'cancellation'<>'null'::jsonb
       and next_question->'cancellation' is distinct from item.value->'cancellation')
     or ((coalesce(item.value->'response','null'::jsonb)<>'null'::jsonb or coalesce(item.value->'cancellation','null'::jsonb)<>'null'::jsonb)
       and (next_question->'draft' is distinct from item.value->'draft' or next_question->'draftRevision' is distinct from item.value->'draftRevision'))
     or (item.value->'transport'->>'state'='accepted' and next_question->'transport' is distinct from item.value->'transport') then
     raise exception 'Question definition, response and cancellation history is immutable';end if;
 end loop;
 return new;
end $$;
create trigger workspace_ai_question_run_guard before update on public.workspace_ai_runs
 for each row execute function public.guard_workspace_ai_question_run();
revoke all on function public.guard_workspace_ai_question_run() from public,anon,authenticated,service_role;

create function public.workspace_ai_question_definition_valid(definition jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare item jsonb; choice jsonb; input jsonb;
begin
 if jsonb_typeof(definition) is distinct from 'object' or definition-array['title','items']<>'{}'::jsonb
   or jsonb_typeof(definition->'title') is distinct from 'string' or nullif(btrim(definition->>'title'),'') is null
   or length(definition->>'title')>240 or jsonb_typeof(definition->'items') is distinct from 'array'
   or jsonb_array_length(definition->'items') not between 1 and 5 then return false;end if;
 if (select count(distinct value->>'name') from jsonb_array_elements(definition->'items'))<>jsonb_array_length(definition->'items') then return false;end if;
 for item in select value from jsonb_array_elements(definition->'items') loop
   if jsonb_typeof(item) is distinct from 'object' or item-array['name','prompt','description','required','multiple','choices','input']<>'{}'::jsonb
     or coalesce(item->>'name','') !~ '^[a-z][a-z0-9_-]{0,39}$' or jsonb_typeof(item->'prompt') is distinct from 'string'
     or nullif(btrim(item->>'prompt'),'') is null or length(item->>'prompt')>300
     or coalesce(jsonb_typeof(item->'description'),'missing') not in ('string','null') or length(item->>'description')>300
     or jsonb_typeof(item->'required') is distinct from 'boolean' or jsonb_typeof(item->'multiple') is distinct from 'boolean'
     or jsonb_typeof(item->'choices') is distinct from 'array' or jsonb_array_length(item->'choices')>6
     or coalesce(jsonb_typeof(item->'input'),'missing') not in ('object','null') then return false;end if;
   if (select count(distinct value->>'value') from jsonb_array_elements(item->'choices'))<>jsonb_array_length(item->'choices') then return false;end if;
   for choice in select value from jsonb_array_elements(item->'choices') loop
     if jsonb_typeof(choice) is distinct from 'object' or choice-array['value','label','description']<>'{}'::jsonb
       or coalesce(choice->>'value','') !~ '^[a-z][a-z0-9_-]{0,39}$' or jsonb_typeof(choice->'label') is distinct from 'string'
       or nullif(btrim(choice->>'label'),'') is null or length(choice->>'label')>120
       or coalesce(jsonb_typeof(choice->'description'),'missing') not in ('string','null') or length(choice->>'description')>300 then return false;end if;
   end loop;
   input:=item->'input';
   if input<>'null'::jsonb and (input-array['label','placeholder']<>'{}'::jsonb
     or jsonb_typeof(input->'label') is distinct from 'string' or nullif(btrim(input->>'label'),'') is null or length(input->>'label')>120
     or jsonb_typeof(input->'placeholder') is distinct from 'string' or length(input->>'placeholder')>200) then return false;end if;
   if jsonb_array_length(item->'choices')=0 and input='null'::jsonb then return false;end if;
 end loop;
 return true;
end $$;
revoke all on function public.workspace_ai_question_definition_valid(jsonb) from public,anon,authenticated,service_role;

create function public.workspace_ai_question_canonical_draft(definition jsonb,draft jsonb,complete boolean default false) returns jsonb
language plpgsql immutable set search_path='' as $$
declare item jsonb; answer jsonb; selected jsonb; choice jsonb; result jsonb:='[]'; total_text integer:=0;
begin
 if not public.workspace_ai_question_definition_valid(definition) or jsonb_typeof(draft) is distinct from 'array'
   or jsonb_array_length(draft)>5 then raise exception 'Invalid question draft' using errcode='22023';end if;
 if (select count(distinct value->>'name') from jsonb_array_elements(draft))<>jsonb_array_length(draft) then raise exception 'Duplicate draft item' using errcode='22023';end if;
 for answer in select value from jsonb_array_elements(draft) loop
   if jsonb_typeof(answer) is distinct from 'object' or answer-array['name','values','text','skipped']<>'{}'::jsonb
     or jsonb_typeof(answer->'values') is distinct from 'array' or jsonb_array_length(answer->'values')>6
     or coalesce(jsonb_typeof(answer->'text'),'missing') not in ('string','null')
     or jsonb_typeof(answer->'skipped') is distinct from 'boolean' then raise exception 'Invalid draft fields' using errcode='22023';end if;
   select value into item from jsonb_array_elements(definition->'items') where value->>'name'=answer->>'name';
   if item is null or (select count(distinct value) from jsonb_array_elements(answer->'values'))<>jsonb_array_length(answer->'values')
     or exists(select 1 from jsonb_array_elements(answer->'values') v where jsonb_typeof(v) is distinct from 'string'
       or not exists(select 1 from jsonb_array_elements(item->'choices') c where c->'value'=v))
     or (answer->'text'<>'null'::jsonb and item->'input'='null'::jsonb)
     or (item->'multiple'='false'::jsonb and (jsonb_array_length(answer->'values')>1
       or (jsonb_array_length(answer->'values')>0 and length(coalesce(answer->>'text',''))>0)))
     or (answer->'skipped'='true'::jsonb and (item->'required'='true'::jsonb or answer->'values'<>'[]'::jsonb or answer->'text'<>'null'::jsonb)) then
     raise exception 'Draft does not match the question' using errcode='22023';end if;
   total_text:=total_text+coalesce(length(answer->>'text'),0);
 end loop;
 if total_text>2000 then raise exception 'Draft text exceeds the question profile' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(definition->'items') loop
   select value into answer from jsonb_array_elements(draft) where value->>'name'=item->>'name';
   if complete and (answer is null or (answer->'skipped'<>'true'::jsonb and jsonb_array_length(answer->'values')=0 and nullif(btrim(answer->>'text'),'') is null)) then
     raise exception 'Answer or explicitly skip each optional item' using errcode='22023';end if;
   if answer is null then continue;end if;
   selected:='[]'::jsonb;
   for choice in select value from jsonb_array_elements(item->'choices') loop
     if answer->'values' @> jsonb_build_array(choice->'value') then selected:=selected||jsonb_build_array(choice->'value');end if;
   end loop;
   result:=result||jsonb_build_array(jsonb_build_object('name',item->>'name','values',selected,'text',answer->'text','skipped',answer->'skipped'));
 end loop;
 return result;
end $$;
revoke all on function public.workspace_ai_question_canonical_draft(jsonb,jsonb,boolean) from public,anon,authenticated,service_role;

create function public.workspace_ai_question_clock(run public.workspace_ai_runs) returns jsonb
language plpgsql volatile set search_path='' as $$
declare work jsonb:=run.usage->'managed'->'questionWork'; elapsed bigint:=0; remaining bigint; lease jsonb:=null;
begin
 if work is null then return jsonb_build_object('remainingMilliseconds',0,'work',null);end if;
 if work->>'segmentId' is not null then
   elapsed:=greatest(0,floor(extract(epoch from clock_timestamp()-(work->>'startedAt')::timestamptz)*1000))::bigint;end if;
 remaining:=greatest(0,120000-(work->>'consumedMilliseconds')::bigint-elapsed);
 if work->>'segmentId' is not null then lease:=jsonb_build_object('segmentId',work->'segmentId','remainingMilliseconds',remaining,
   'deadlineAt',(work->>'startedAt')::timestamptz+(120000-(work->>'consumedMilliseconds')::bigint)*interval '1 millisecond',
   'humanDeadlineAt',work->'humanDeadlineAt');end if;
 return jsonb_build_object('remainingMilliseconds',remaining,'work',lease);
end $$;
revoke all on function public.workspace_ai_question_clock(public.workspace_ai_runs) from public,anon,authenticated,service_role;

create function public.workspace_ai_question_projection(question jsonb,can_submit boolean) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id',question->'id','revision',question->'revision','draftRevision',question->'draftRevision',
 'state',case when coalesce(question->'cancellation','null'::jsonb)<>'null'::jsonb then 'canceled'
   when coalesce(question->'response','null'::jsonb)='null'::jsonb then 'pending'
   when question->'transport'->>'state'='accepted' then case when question->'response'->>'kind'='skip' then 'skipped' else 'answered' end
   when question->'transport'->>'state'='unknown' then 'unknown' else 'submitting' end,
 'questionnaire',question->'questionnaire','draft',question->'draft','canSubmit',coalesce(can_submit,false)
   and coalesce(question->'response','null'::jsonb)='null'::jsonb and coalesce(question->'cancellation','null'::jsonb)='null'::jsonb,
 'lastDraftOperationId',question->'lastDraft'->'operationId',
 'receipt',case when coalesce(question->'response','null'::jsonb)='null'::jsonb then null else jsonb_build_object(
   'operationId',question->'response'->'operationId','kind',question->'response'->'kind','state',coalesce(question->'transport'->>'state','claimed')) end,
 'cancellation',case when coalesce(question->'cancellation','null'::jsonb)='null'::jsonb then null else
   jsonb_build_object('operationId',question->'cancellation'->'operationId','state','recorded') end)
$$;
revoke all on function public.workspace_ai_question_projection(jsonb,boolean) from public,anon,authenticated,service_role;

-- Check the already admitted turn, never reserve/readiness/quota again. In
-- particular, the twentieth run and the current one-active run may still answer.
create function public.workspace_ai_question_financial_allowed(run public.workspace_ai_runs,configuration_hash text,enabled boolean) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare policy public.workspace_ai_staging_managed_policies; stage jsonb:=run.usage->'managed'->'accounting'->'staging'; profile_hash text:=run.usage->'managed'->'accounting'->>'questionProfileHash'; active integer; observed numeric;
begin
 if not coalesce(enabled,false) or profile_hash is null or profile_hash is distinct from configuration_hash
   or profile_hash is distinct from run.usage->'managed'->'binding'->'identity'->>'configurationHash'
   or profile_hash is distinct from run.usage->'managed'->'questionWork'->>'profileHash'
   or run.settled_at is not null or run.cancel_requested_at is not null or run.status not in ('running','reconciling')
   or not public.can_use_workspace_ai(run.org_id,run.actor_id) or stage is null then return false;end if;
 select * into policy from public.workspace_ai_staging_managed_policies where id=(stage->>'policyId')::uuid for update;
 if policy.id is null or not policy.enabled or policy.org_id<>run.org_id or not coalesce(run.actor_id=any(policy.actor_ids),false)
   or policy.question_profile_hash is distinct from profile_hash or policy.environment is distinct from stage->>'environment'
   or policy.provider_project_id is distinct from stage->>'providerProjectId'
   or clock_timestamp()<policy.starts_at or clock_timestamp()>=policy.expires_at
   or clock_timestamp()>=(run.usage->'managed'->'questionWork'->>'humanDeadlineAt')::timestamptz then return false;end if;
 select count(*) into active from public.workspace_ai_runs r where r.id<>run.id and r.org_id=run.org_id
   and r.usage->'managed'->'accounting'->'staging'->>'environment'='staging' and r.settled_at is null and r.status in ('reserved','running','reconciling');
 select coalesce(sum(coalesce((usage->'managed'->'accounting'->>'observedHighWaterMicrodollars')::numeric,0)),0) into observed
 from public.workspace_ai_runs where org_id=run.org_id and usage->'managed'->'accounting'->'staging'->>'environment'='staging'
   and created_at>clock_timestamp()-interval '24 hours';
 return active<1 and observed<policy.allowance_microdollars;
end $$;
revoke all on function public.workspace_ai_question_financial_allowed(public.workspace_ai_runs,text,boolean) from public,anon,authenticated,service_role;

create function public.manage_workspace_ai_managed_question(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 run public.workspace_ai_runs; root public.workspace_ai_runs; parent public.workspace_ai_runs;
 authority jsonb; authorized boolean:=false; managed jsonb; work jsonb; questions jsonb; question jsonb; previous jsonb;
 question_id text; root_id uuid; parent_id uuid; entry record; clock jsonb; can_submit boolean; policy_allowed boolean;
 expected_revision integer; expected_draft integer; operation_id text; draft jsonb; response jsonb; response_text text;
 response_hash text; answer_kind text; answers jsonb; item jsonb; lease jsonb; segment_id uuid; now_at timestamptz:=clock_timestamp();
 elapsed bigint; remaining bigint; phase text; pending_response jsonb; field text; question_count integer; allowed text[];
begin
 if p_action is null or p_action not in ('load','read','read_work','begin_work','capture','draft','claim','bind','cancel')
   or p_id is null or p_org_id is null or p_actor_id is null or jsonb_typeof(p_payload) is distinct from 'object'
   or octet_length(p_payload::text)>64000 or coalesce(p_payload->>'configurationHash','') !~ '^[a-f0-9]{64}$'
   or jsonb_typeof(p_payload->'questionsEnabled') is distinct from 'boolean' then
   raise exception 'Invalid managed question command' using errcode='22023';end if;

 allowed:=array['configurationHash','questionsEnabled']||case p_action
   when 'read' then array['questionId']
   when 'capture' then array['segmentId','providerSessionId','rootTurnId','callId','argumentsHash','replyPrefix','questionnaire','argumentsText']
   when 'draft' then array['questionId','revision','draftRevision','operationId','draftText','draftHash']
   when 'claim' then array['questionId','revision','draftRevision','operationId','kind','responseText','responseHash']
   when 'bind' then array['questionId','revision','operationId','responseHash','providerRequestId','transport']
   when 'cancel' then array['questionId','revision','draftRevision','operationId'] else array[]::text[] end;
 if p_payload-allowed<>'{}'::jsonb then raise exception 'Unknown managed question fields' using errcode='22023';end if;
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id then
   raise exception 'Managed question actor denied' using errcode='42501';end if;
 select * into run from public.workspace_ai_runs where id=p_id;
 if run.id is null or run.org_id<>p_org_id or run.actor_id<>p_actor_id or run.task<>'plan'
   or run.target->>'runtime' is distinct from 'managed_chat' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','access_denied','dispatch',false);end if;
 -- Same lock order as the existing conversation wrapper; no second admission.
 perform 1 from public.ai_credit_policy where id for update;
 root_id:=(run.target->'conversation'->>'id')::uuid;parent_id:=(run.target->'conversation'->>'parentId')::uuid;
 select * into root from public.workspace_ai_runs where id=root_id for update;
 if parent_id is not null then select * into parent from public.workspace_ai_runs where id=parent_id for update;end if;
 select * into run from public.workspace_ai_runs where id=p_id for update;
 -- Always use the canonical live closure/canvas/history/source authority. Only
 -- ownership-only correlation/cancellation may persist after content revocation.
 begin
   authority:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
   authorized:=authority->>'state'='authorized';
 exception when others then authorized:=false;
 end;
 if not authorized and p_action not in ('bind','cancel') then
   return jsonb_build_object('state','denied','runId',p_id,'reason','access_denied','dispatch',false);end if;
 managed:=run.usage->'managed';work:=managed->'questionWork';questions:=coalesce(managed->'questions','{}'::jsonb);
 select count(*) into question_count from jsonb_object_keys(questions);
 question_id:=coalesce(p_payload->>'questionId',managed->>'currentQuestionId');
 if question_id is not null then question:=questions->question_id;end if;
 if p_action='load' then
   return jsonb_build_object('state','loaded','runId',p_id,'identity',authority->'identity','canvasId',authority->'canvasId','prompt',run.prompt);end if;
 clock:=public.workspace_ai_question_clock(run);
 policy_allowed:=public.workspace_ai_question_financial_allowed(run,p_payload->>'configurationHash',(p_payload->>'questionsEnabled')::boolean);
 remaining:=(clock->>'remainingMilliseconds')::bigint;can_submit:=policy_allowed and remaining>0;
 if p_action='read' then
   if p_payload ? 'questionId' and question is null then return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   return jsonb_build_object('state','ready','runId',p_id,'question',case when question is null then null else public.workspace_ai_question_projection(question,can_submit) end);
 end if;
 if p_action='read_work' then
   phase:=case when run.settled_at is not null or run.cancel_requested_at is not null then 'closed'
     when work->>'segmentId' is not null then 'active'
     when question is not null and coalesce(question->'cancellation','null'::jsonb)='null'::jsonb then 'waiting' else 'closed' end;
   pending_response:=case when coalesce(question->'response','null'::jsonb)='null'::jsonb then null else
     (question->'response')-array['claimedAt','segmentId']||jsonb_build_object('questionId',question->'id','revision',question->'revision') end;
   return jsonb_build_object('state','known','runId',p_id,'phase',phase,'work',clock->'work',
     'replyPrefix',coalesce(work->>'replyPrefix',''),'pendingBinding',question->'binding','pendingResponse',pending_response);
 end if;
 if p_action='begin_work' then
   if work->>'initialSegmentId' is not null then return jsonb_build_object('state','existing','runId',p_id,'dispatch',false);end if;
   if not policy_allowed or not (managed->'dispatch' ? 'input') or question_count>0 then
     return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed','dispatch',false);end if;
   if remaining<=0 then return jsonb_build_object('state','denied','runId',p_id,'reason','work_exhausted','dispatch',false);end if;
   now_at:=clock_timestamp();
   segment_id:=gen_random_uuid();work:=work||jsonb_build_object('initialSegmentId',segment_id,'segmentId',segment_id,'startedAt',now_at);
   managed:=managed||jsonb_build_object('questionWork',work);
   update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id returning * into run;
   return jsonb_build_object('state','working','runId',p_id,'dispatch',true,'work',public.workspace_ai_question_clock(run)->'work');
 end if;
 if p_action='capture' then
   if not policy_allowed then return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed','dispatch',false);end if;
   if not public.workspace_ai_question_definition_valid(p_payload->'questionnaire')
     or jsonb_typeof(p_payload->'argumentsText') is distinct from 'string' or octet_length(p_payload->>'argumentsText')>16000
     or (p_payload->>'argumentsText')::jsonb is distinct from p_payload->'questionnaire'
     or encode(sha256(convert_to(p_payload->>'argumentsText','UTF8')),'hex') is distinct from p_payload->>'argumentsHash'
     or jsonb_typeof(p_payload->'replyPrefix') is distinct from 'string' or length(p_payload->>'replyPrefix')>1500
     or p_payload->>'providerSessionId' is distinct from run.provider_response_id
     or p_payload->>'rootTurnId' is distinct from managed->'binding'->>'rootTurnId'
     or nullif(p_payload->>'callId','') is null or length(p_payload->>'callId')>200
     or run.provider_response_id is null or managed->'binding'->>'rootTurnId' is null then
     return jsonb_build_object('state','denied','runId',p_id,'reason','invalid_answer','dispatch',false);end if;
   for entry in select key,value from jsonb_each(questions) loop
     if entry.value->'binding'->>'providerSessionId'=p_payload->>'providerSessionId'
       and entry.value->'binding'->>'rootTurnId'=p_payload->>'rootTurnId' and entry.value->'binding'->>'callId'=p_payload->>'callId' then
       if entry.key is distinct from managed->>'currentQuestionId' or entry.value->'binding'->>'argumentsHash' is distinct from p_payload->>'argumentsHash'
         or entry.value->'questionnaire' is distinct from p_payload->'questionnaire' then
         return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
       return jsonb_build_object('state','ready','runId',p_id,'question',public.workspace_ai_question_projection(entry.value,can_submit));
     end if;
   end loop;
   if work->>'segmentId' is null or work->>'segmentId' is distinct from p_payload->>'segmentId'
     or question_count>=5
     or (question is not null and (coalesce(question->'response','null'::jsonb)='null'::jsonb
       or question->'transport'->>'state' is distinct from 'accepted' or coalesce(question->'cancellation','null'::jsonb)<>'null'::jsonb)) then
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   -- Lock contention is active work until the verified pause is persisted.
   now_at:=clock_timestamp();
   elapsed:=greatest(0,floor(extract(epoch from now_at-(work->>'startedAt')::timestamptz)*1000))::bigint;
   work:=work||jsonb_build_object('consumedMilliseconds',least(120000,(work->>'consumedMilliseconds')::bigint+elapsed),
     'segmentId',null,'startedAt',null,'replyPrefix',p_payload->'replyPrefix');
   question_id:=gen_random_uuid()::text;
   question:=jsonb_build_object('id',question_id,'revision',question_count+1,'draftRevision',0,
     'questionnaire',p_payload->'questionnaire','draft','[]'::jsonb,'lastDraft',null,'response',null,'transport',null,'cancellation',null,
     'binding',jsonb_build_object('providerSessionId',p_payload->'providerSessionId','rootTurnId',p_payload->'rootTurnId','callId',p_payload->'callId',
       'argumentsHash',p_payload->'argumentsHash','replyPrefix',p_payload->'replyPrefix'));
   questions:=questions||jsonb_build_object(question_id,question);
   managed:=managed||jsonb_build_object('questionWork',work,'questions',questions,'currentQuestionId',question_id);
   update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id returning * into run;
   can_submit:=public.workspace_ai_question_financial_allowed(run,p_payload->>'configurationHash',(p_payload->>'questionsEnabled')::boolean)
     and (public.workspace_ai_question_clock(run)->>'remainingMilliseconds')::bigint>0;
   return jsonb_build_object('state','ready','runId',p_id,'question',public.workspace_ai_question_projection(question,can_submit));
 end if;
 -- Every remaining action is tied to an opaque application question revision.
 if question is null or coalesce(p_payload->>'questionId','') !~ '^[a-fA-F0-9-]{36}$'
   or coalesce(p_payload->>'revision','') !~ '^[0-9]+$' or coalesce(p_payload->>'operationId','') !~ '^[a-fA-F0-9-]{36}$' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
 expected_revision:=(p_payload->>'revision')::integer;operation_id:=p_payload->>'operationId';
 if question->>'revision' is distinct from expected_revision::text then
   return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
 if p_action='bind' then
   -- No new work. Ownership/correlation survives policy expiry and revocation.
   response:=question->'response';
   if coalesce(response,'null'::jsonb)='null'::jsonb or response->>'operationId' is distinct from operation_id
     or response->>'responseHash' is distinct from p_payload->>'responseHash'
     or p_payload->>'transport' is null or p_payload->>'transport' not in ('accepted','unknown')
     or (p_payload->>'providerRequestId' is not null and length(p_payload->>'providerRequestId')>200) then
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   if question->'transport'->>'state'='accepted' then
     if question->'transport'->>'providerRequestId' is distinct from p_payload->>'providerRequestId' or p_payload->>'transport'<>'accepted' then
       return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   else
     question:=question||jsonb_build_object('transport',jsonb_build_object('state',p_payload->'transport','providerRequestId',p_payload->'providerRequestId'));
     questions:=questions||jsonb_build_object(question_id,question);managed:=managed||jsonb_build_object('questions',questions);
     update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id;
   end if;
   if not authorized then return jsonb_build_object('state','denied','runId',p_id,'reason','access_denied','dispatch',false);end if;
   return jsonb_build_object('state','saved','runId',p_id,'question',public.workspace_ai_question_projection(question,false),'dispatch',false);
 end if;
 if coalesce(p_payload->>'draftRevision','') !~ '^[0-9]+$' then
   return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
 expected_draft:=(p_payload->>'draftRevision')::integer;
 if p_action='cancel' then
   if run.settled_at is not null then return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   if question->>'draftRevision' is distinct from expected_draft::text then
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   if coalesce(question->'cancellation','null'::jsonb)='null'::jsonb then
     question:=question||jsonb_build_object('cancellation',jsonb_build_object('operationId',operation_id,'recordedAt',now_at));
     questions:=questions||jsonb_build_object(question_id,question);managed:=managed||jsonb_build_object('questions',questions);
     update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id;
   elsif question->'cancellation'->>'operationId' is distinct from operation_id then
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   return jsonb_build_object('state','canceled','runId',p_id,'questionId',question_id,'operationId',operation_id,'dispatch',false);
 end if;
 if p_action='draft' then
   if jsonb_typeof(p_payload->'draftText') is distinct from 'string' or octet_length(p_payload->>'draftText')>16000
     or encode(sha256(convert_to(p_payload->>'draftText','UTF8')),'hex') is distinct from p_payload->>'draftHash' then
     return jsonb_build_object('state','denied','runId',p_id,'reason','invalid_answer','dispatch',false);end if;
   begin
     draft:=public.workspace_ai_question_canonical_draft(question->'questionnaire',(p_payload->>'draftText')::jsonb,false);
     if draft is distinct from (p_payload->>'draftText')::jsonb then raise exception 'Noncanonical draft' using errcode='22023';end if;
   exception when sqlstate '22023' or invalid_text_representation then
     return jsonb_build_object('state','denied','runId',p_id,'reason','invalid_answer','dispatch',false);
   end;
   if question->'lastDraft'->>'operationId'=operation_id and question->'lastDraft'->>'draftHash'=p_payload->>'draftHash'
     and question->'lastDraft'->>'expectedDraftRevision'=expected_draft::text then
     return jsonb_build_object('state','existing','runId',p_id,'question',public.workspace_ai_question_projection(question,can_submit),'dispatch',false);end if;
   if question_id is distinct from managed->>'currentQuestionId' or question->>'draftRevision' is distinct from expected_draft::text
     or coalesce(question->'response','null'::jsonb)<>'null'::jsonb or coalesce(question->'cancellation','null'::jsonb)<>'null'::jsonb then
     return jsonb_build_object('state','conflict','runId',p_id,'question',public.workspace_ai_question_projection(question,false),'dispatch',false);end if;
   question:=question||jsonb_build_object('draft',draft,'draftRevision',expected_draft+1,
     'lastDraft',jsonb_build_object('operationId',operation_id,'expectedDraftRevision',expected_draft,'draftHash',p_payload->'draftHash'));
   questions:=questions||jsonb_build_object(question_id,question);managed:=managed||jsonb_build_object('questions',questions);
   update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id;
   return jsonb_build_object('state','saved','runId',p_id,'question',public.workspace_ai_question_projection(question,can_submit),'dispatch',false);
 end if;
 if p_action='claim' then
   answer_kind:=p_payload->>'kind';response_text:=p_payload->>'responseText';response_hash:=p_payload->>'responseHash';
   if answer_kind is null or answer_kind not in ('answer','skip') or response_text is null or octet_length(response_text)>16000
     or encode(sha256(convert_to(response_text,'UTF8')),'hex') is distinct from response_hash then
     return jsonb_build_object('state','denied','runId',p_id,'reason','invalid_answer','dispatch',false);end if;
   if coalesce(question->'response','null'::jsonb)<>'null'::jsonb then
     response:=question->'response';
     if response->>'operationId'=operation_id and response->>'kind'=answer_kind and response->>'draftRevision'=expected_draft::text
       and response->>'responseText'=response_text and response->>'responseHash'=response_hash then
       return jsonb_build_object('state','existing','runId',p_id,'question',public.workspace_ai_question_projection(question,false),'dispatch',false);end if;
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   if question_id is distinct from managed->>'currentQuestionId' or question->>'draftRevision' is distinct from expected_draft::text
     or coalesce(question->'cancellation','null'::jsonb)<>'null'::jsonb or work->>'segmentId' is not null
     or question->'binding'->>'providerSessionId' is distinct from run.provider_response_id
     or question->'binding'->>'rootTurnId' is distinct from managed->'binding'->>'rootTurnId' then
     return jsonb_build_object('state','denied','runId',p_id,'reason','question_changed','dispatch',false);end if;
   if not policy_allowed then return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed','dispatch',false);end if;
   if remaining<=0 then return jsonb_build_object('state','denied','runId',p_id,'reason','work_exhausted','dispatch',false);end if;
   begin
     if answer_kind='skip' then
       if exists(select 1 from jsonb_array_elements(question->'questionnaire'->'items') i where i->'required'='true'::jsonb) then
         raise exception 'Required question cannot be skipped' using errcode='22023';end if;
       select jsonb_agg(jsonb_build_object('name',i->'name','values','[]'::jsonb,'text',null,'skipped',true) order by ordinal)
         into answers from jsonb_array_elements(question->'questionnaire'->'items') with ordinality t(i,ordinal);
     else answers:=public.workspace_ai_question_canonical_draft(question->'questionnaire',question->'draft',true);end if;
     response:=response_text::jsonb;
     if jsonb_typeof(response) is distinct from 'object' or response-array['status','answers']<>'{}'::jsonb
       or response->>'status' is distinct from (case when answer_kind='skip' then 'skipped' else 'answered' end)
       or response->'answers' is distinct from answers then raise exception 'Response bytes do not match saved draft' using errcode='22023';end if;
   exception when sqlstate '22023' or invalid_text_representation then
     return jsonb_build_object('state','denied','runId',p_id,'reason','invalid_answer','dispatch',false);
   end;
   now_at:=clock_timestamp();
   segment_id:=gen_random_uuid();
   response:=jsonb_build_object('operationId',operation_id,'kind',answer_kind,'draftRevision',expected_draft,
     'responseText',response_text,'responseHash',response_hash,'claimedAt',now_at,'segmentId',segment_id);
   question:=question||jsonb_build_object('response',response);questions:=questions||jsonb_build_object(question_id,question);
   work:=work||jsonb_build_object('segmentId',segment_id,'startedAt',now_at);
   managed:=managed||jsonb_build_object('questions',questions,'questionWork',work);
   update public.workspace_ai_runs set usage=usage||jsonb_build_object('managed',managed) where id=p_id returning * into run;
   return jsonb_build_object('state','claimed','runId',p_id,'questionId',question_id,'revision',expected_revision,'draftRevision',expected_draft,
     'operationId',operation_id,'dispatch',true,'binding',question->'binding','responseText',response_text,'responseHash',response_hash,
     'work',public.workspace_ai_question_clock(run)->'work');
 end if;
 raise exception 'Unhandled managed question command';
end $$;
revoke all on function public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb) to service_role;
commit;
