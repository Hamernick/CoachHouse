-- ONE explicitly selected native document. No policy row, data approval or
-- provider activation is created. Existing plain/question profiles stay intact.
begin;
do $$ declare signature text;begin
 if md5((select prosrc from pg_proc where oid='public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure))<>'6f8aadf160cd63f7216f2c6e1e9ac2aa'
 or md5((select prosrc from pg_proc where oid='public.read_workspace_ai_staging_managed_policy(uuid,uuid,uuid,text,text)'::regprocedure))<>'276ec28bb57e89c020ab4ee840df227e'
 or md5((select prosrc from pg_proc where oid='public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb)'::regprocedure))<>'68a4ad16016d2680fdff4402f1ab8aa0' then
  raise exception 'Managed native context predecessor drift';end if;
 foreach signature in array array['public.filter_workspace_ai_sources(uuid,text,uuid,uuid[],text[])',
  'public.assert_core_document_folder_access(uuid,text,uuid,text)','public.has_workspace_paid_features(uuid)',
  'public.core_document_history_entries(jsonb)'] loop
  if to_regprocedure(signature) is null then raise exception 'Native source prerequisite missing: %',signature;end if;
 end loop;
 if not exists(select 1 from information_schema.columns where table_schema='auth' and table_name='users' and column_name='banned_until') then
  raise exception 'Native source actor prerequisite missing';end if;
end $$;

alter table public.workspace_ai_staging_managed_policies
 add column native_context_profile_hash text check(native_context_profile_hash is null or native_context_profile_hash~'^[a-f0-9]{64}$'),
 add column native_context_processing_approval text check(native_context_processing_approval is null or length(btrim(native_context_processing_approval)) between 1 and 500),
 add constraint workspace_ai_native_processing_approval_pair check((native_context_profile_hash is null)=(native_context_processing_approval is null));
create function public.guard_workspace_ai_native_policy() returns trigger
language plpgsql security definer set search_path='' as $$ begin
 if new.native_context_profile_hash is distinct from old.native_context_profile_hash
 or new.native_context_processing_approval is distinct from old.native_context_processing_approval then
  raise exception 'Native processing approval requires a separately approved new policy';end if;
 return new;
end $$;
revoke all on function public.guard_workspace_ai_native_policy() from public,anon,authenticated,service_role;
create trigger workspace_ai_native_policy_immutable before update on public.workspace_ai_staging_managed_policies
 for each row execute function public.guard_workspace_ai_native_policy();

-- One optional capability hash, emitted only for an actual approved native row.
-- Plain/question clients keep their exact previous JSON shape.
do $$ declare definition text;begin
 definition:=pg_get_functiondef('public.read_workspace_ai_staging_managed_policy(uuid,uuid,uuid,text,text)'::regprocedure);
 execute replace(definition,'FUNCTION public.read_workspace_ai_staging_managed_policy(','FUNCTION public.read_workspace_ai_staging_managed_policy_before_native(');
end $$;
revoke all on function public.read_workspace_ai_staging_managed_policy_before_native(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
create or replace function public.read_workspace_ai_staging_managed_policy(p_org_id uuid,p_actor_id uuid,p_policy_id uuid,p_environment text,p_provider_project_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;policy public.workspace_ai_staging_managed_policies;
begin
 result:=public.read_workspace_ai_staging_managed_policy_before_native(p_org_id,p_actor_id,p_policy_id,p_environment,p_provider_project_id);
 select * into policy from public.workspace_ai_staging_managed_policies where id=p_policy_id;
 if result->>'state'='ready' and policy.native_context_profile_hash is not null and nullif(btrim(policy.native_context_processing_approval),'') is not null then
  result:=result||jsonb_build_object('nativeContextProfileHash',policy.native_context_profile_hash);end if;
 return result;
end $$;

-- This is data processing permission, not a new reservation, quota or cost claim.
create function public.workspace_ai_managed_native_policy_allowed(p_org uuid,p_actor uuid,p_configuration text,p_stage jsonb)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare policy public.workspace_ai_staging_managed_policies;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor
 or p_configuration is null or p_configuration!~'^[a-f0-9]{64}$' or jsonb_typeof(p_stage) is distinct from 'object'
 or p_stage->>'environment' is distinct from 'staging' then return false;end if;
 select * into policy from public.workspace_ai_staging_managed_policies where id=(p_stage->>'policyId')::uuid for update;
 return policy.id is not null and policy.enabled and policy.org_id=p_org and coalesce(p_actor=any(policy.actor_ids),false)
 and policy.provider_project_id=p_stage->>'providerProjectId' and policy.environment=p_stage->>'environment'
 and policy.native_context_profile_hash=p_configuration and nullif(btrim(policy.native_context_processing_approval),'') is not null
 and clock_timestamp()>=policy.starts_at and clock_timestamp()<policy.expires_at;
exception when invalid_text_representation then return false;
end $$;
revoke all on function public.workspace_ai_managed_native_policy_allowed(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

-- Private authoritative snapshot. A nullable display timestamp is never a CAS
-- version. The scoped CAS token uses the selected source, never unrelated
-- organization metadata. Row locks fence the actual comparison and admission.
-- Only this exact stored source is returned; no whole-profile disclosure.
create function public.workspace_ai_managed_native_source_locked(p_org uuid,p_actor uuid,p_canvas text,p_source text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare organization public.organizations; section jsonb; sections jsonb; section_id text; count_matches integer;
 allowed jsonb; source_version text; snapshot_version text;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor
 or p_source is null or p_source!~'^document:[A-Za-z0-9_-]{1,120}$' or p_canvas is null
 or not public.can_read_workspace_ai(p_org,p_actor) or not public.can_use_workspace_ai(p_org,p_actor)
 or (not public.workspace_canvas_actor_can(p_org,p_canvas,p_actor,'view')
  and not (p_canvas='default' and not exists(select 1 from public.organization_workspace_boards where org_id=p_org)))
 or current_setting('transaction_isolation')<>'read committed' then raise exception 'Native source access denied' using errcode='42501';end if;
 section_id:=substring(p_source from 10);
 if section_id in('budget','calendar','program','people','board_calendar','next_actions') then raise exception 'Unsupported native source' using errcode='22023';end if;
 select * into organization from public.organizations where user_id=p_org for share nowait;
 if organization.user_id is null then raise exception 'Native source access denied' using errcode='42501';end if;
 perform 1 from auth.users where id in(p_org,p_actor) order by id for update nowait;
 if not exists(select 1 from auth.users where id=p_actor and (banned_until is null or banned_until<clock_timestamp())) then
  raise exception 'Native source access denied' using errcode='42501';end if;
 perform 1 from public.profiles where id=p_actor for share nowait;
 perform 1 from public.organization_memberships where org_id=p_org and member_id=p_actor for share nowait;
 perform 1 from public.platform_staff_members where user_id=p_actor for share nowait;
 perform 1 from public.subscriptions where user_id=p_org for share nowait;
 perform public.guard_uploaded_document_organization(p_org);
 if not public.has_workspace_paid_features(p_org) then raise exception 'Native source storage access denied' using errcode='42501';end if;
 perform public.assert_core_document_folder_access(p_org,section_id,p_actor,'view');
 allowed:=public.filter_workspace_ai_sources(p_org,p_canvas,p_actor,'{}'::uuid[],array[section_id]);
 if not (allowed->'sectionIds') ? section_id then raise exception 'Native source access denied' using errcode='42501';end if;
 sections:=organization.profile#>'{roadmap,sections}';
 if jsonb_typeof(sections)='array' then
  select count(*),jsonb_agg(value)->0 into count_matches,section from jsonb_array_elements(sections) where value->>'id'=section_id;
 else raise exception 'Unsupported native source storage' using errcode='22023';end if;
 -- A single-source projection must retain the full reader's canonical citation.
 -- This first profile admits canonical stored arrays only; never infer legacy
 -- keyed/custom normalization or ambiguous/missing slug identities.
 if jsonb_array_length(sections)>500 or exists(select 1 from jsonb_array_elements(sections) e
  where jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'id') is distinct from 'string'
   or e->>'id'!~'^[A-Za-z0-9_-]{1,120}$' or jsonb_typeof(e->'slug') is distinct from 'string' or e->>'slug'!~'^[a-z0-9-]{1,160}$')
 or (select count(*)<>count(distinct e->>'id') from jsonb_array_elements(sections)e) then
  raise exception 'Unsupported native source namespace' using errcode='22023';end if;
 if count_matches<>1 or jsonb_typeof(section) is distinct from 'object' or octet_length(section::text)>1048576
 or jsonb_typeof(section->'content') is distinct from 'string' or nullif(btrim(section->>'content'),'') is null
 or jsonb_typeof(section->'slug') is distinct from 'string' or section->>'slug'!~'^[a-z0-9-]{1,160}$'
 or jsonb_typeof(section->'title') is distinct from 'string' or length(btrim(section->>'title')) not between 1 and 240
 or (section ? 'lastUpdated' and jsonb_typeof(section->'lastUpdated') not in('string','null'))
 or (section ? 'documentSource' and section->>'documentSource' is distinct from 'editor')
 or (not section ? 'documentSource' and coalesce(section->'driveSource','null'::jsonb)<>'null'::jsonb) then
  raise exception 'Unsupported native source' using errcode='22023';end if;
 -- The shared JS resolver may suffix duplicate slugs. Do not guess a citation.
 if (select count(*) from public.core_document_history_entries(organization.profile) e where e.document_value->>'slug'=section->>'slug')<>1 then
  raise exception 'Ambiguous native source citation' using errcode='22023';end if;
 source_version:=encode(sha256(convert_to(section::text,'UTF8')),'hex');
 snapshot_version:=encode(sha256(convert_to(jsonb_build_object('version','managed-native-source-v1','sourceVersion',source_version,'organizationId',p_org,'actorId',p_actor,'canvasId',p_canvas)::text,'UTF8')),'hex');
 return jsonb_build_object('section',section,'sourceVersion',source_version,'snapshotVersion',snapshot_version);
exception when lock_not_available then raise exception 'Native source permission or content is changing' using errcode='40001';
end $$;
revoke all on function public.workspace_ai_managed_native_source_locked(uuid,uuid,text,text) from public,anon,authenticated,service_role;

-- Mirror the bounded public server-only accounting DTO. No raw text or arbitrary
-- properties are admitted into durable financial/provenance metadata.
create function public.workspace_ai_managed_native_metadata_valid(value jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare deps jsonb:=value->'dependencies'; source jsonb:=value->'sources'->0; evidence jsonb:=source->'evidence';
 coverage jsonb:=evidence->'textCoverage'; chars bigint; available bigint; total bigint; complete boolean; key text;
begin
 if jsonb_typeof(value) is distinct from 'object' or not value ?& array['profileHash','sourceId','sourceVersion','snapshotVersion','disclosureHash','dependencies','sources'] or value-array['profileHash','sourceId','sourceVersion','snapshotVersion','disclosureHash','dependencies','sources']<>'{}'::jsonb
 or jsonb_typeof(value->'sourceId') is distinct from 'string' or value->>'sourceId'!~'^document:[A-Za-z0-9_-]{1,120}$' then return false;end if;
 foreach key in array array['profileHash','sourceVersion','snapshotVersion','disclosureHash'] loop
  if jsonb_typeof(value->key) is distinct from 'string' or value->>key!~'^[a-f0-9]{64}$' then return false;end if;end loop;
 if jsonb_typeof(deps) is distinct from 'object' or not deps ?& array['version','contextFingerprint','records'] or deps-array['version','contextFingerprint','records']<>'{}'::jsonb or deps->'version'<>'1'::jsonb
 or jsonb_typeof(deps->'contextFingerprint') is distinct from 'string' or deps->>'contextFingerprint'!~'^[a-f0-9]{64}$' or jsonb_typeof(deps->'records') is distinct from 'array' or jsonb_array_length(deps->'records')<>1
 or not (deps->'records'->0) ?& array['id','kind','fingerprint'] or (deps->'records'->0)-array['id','kind','fingerprint']<>'{}'::jsonb or deps->'records'->0->>'id' is distinct from value->>'sourceId'
 or deps->'records'->0->>'kind' is distinct from 'document' or jsonb_typeof(deps->'records'->0->'fingerprint') is distinct from 'string' or deps->'records'->0->>'fingerprint'!~'^[a-f0-9]{64}$'
 or jsonb_typeof(value->'sources') is distinct from 'array' or jsonb_array_length(value->'sources')<>1
 or not source ?& array['id','kind','title','href','revision','checkedAt','evidence'] or source-array['id','kind','title','href','revision','checkedAt','evidence']<>'{}'::jsonb or source->>'id' is distinct from value->>'sourceId'
 or source->>'kind' is distinct from 'workspace' or jsonb_typeof(source->'title') is distinct from 'string' or length(source->>'title') not between 1 and 240
 or jsonb_typeof(source->'href') is distinct from 'string' or length(source->>'href') not between 1 and 2000
 or source->>'href' not like '/%' or source->>'href' like '//%'
 or not source ? 'revision' or jsonb_typeof(source->'revision') not in('null','string') or length(source->>'revision')>2000
 or jsonb_typeof(evidence) is distinct from 'object' or not evidence ?& array['version','coverage','scope','checkedAt','readAt','characters','textCoverage','location'] or evidence-array['version','coverage','scope','checkedAt','readAt','characters','textCoverage','location']<>'{}'::jsonb
 or evidence->'version'<>'1'::jsonb or evidence->>'scope' is distinct from 'record'
 or source->>'checkedAt' is distinct from evidence->>'checkedAt' or evidence->>'checkedAt' is distinct from evidence->>'readAt'
 or jsonb_typeof(source->'checkedAt') is distinct from 'string' or jsonb_typeof(evidence->'checkedAt') is distinct from 'string'
 or jsonb_typeof(evidence->'readAt') is distinct from 'string' then return false;end if;
 perform (source->>'checkedAt')::timestamptz;
 if jsonb_typeof(coverage) is distinct from 'object' or not coverage ?& array['availableCharacters','totalCharacters','ranges','complete'] or coverage-array['availableCharacters','totalCharacters','ranges','complete']<>'{}'::jsonb
 or jsonb_typeof(coverage->'ranges') is distinct from 'array' or jsonb_array_length(coverage->'ranges')<>1
 or not (coverage->'ranges'->0) ?& array['start','end'] or (coverage->'ranges'->0)-array['start','end']<>'{}'::jsonb or coverage->'ranges'->0->'start' is distinct from '0'::jsonb
 or not (evidence->'location') ?& array['kind','start','end'] or (evidence->'location')-array['kind','start','end']<>'{}'::jsonb or evidence->'location'->>'kind' is distinct from 'reader_text'
 or evidence->'location'->'start' is distinct from '0'::jsonb
 or jsonb_typeof(evidence->'characters') is distinct from 'number' or jsonb_typeof(coverage->'availableCharacters') is distinct from 'number'
 or jsonb_typeof(coverage->'totalCharacters') is distinct from 'number' or jsonb_typeof(coverage->'complete') is distinct from 'boolean' then return false;end if;
 chars:=(evidence->>'characters')::bigint;available:=(coverage->>'availableCharacters')::bigint;total:=(coverage->>'totalCharacters')::bigint;complete:=(coverage->>'complete')::boolean;
 return chars between 1 and 6000 and available between chars and 200000 and total between available and 9007199254740991
 and evidence->'characters'=to_jsonb(chars) and coverage->'availableCharacters'=to_jsonb(available) and coverage->'totalCharacters'=to_jsonb(total)
 and coverage->'ranges'->0->'end'=to_jsonb(chars) and evidence->'location'->'end'=to_jsonb(chars)
 and complete=(chars=available and available=total) and evidence->>'coverage'=(case when complete then 'complete' else 'excerpt' end);
exception when data_exception then return false;
end $$;
revoke all on function public.workspace_ai_managed_native_metadata_valid(jsonb) from public,anon,authenticated,service_role;

create function public.guard_workspace_ai_native_binding() returns trigger
language plpgsql security definer set search_path='' as $$
declare prior jsonb:=old.usage->'managed'->'binding'->'nativeContext'; current_binding jsonb:=new.usage->'managed'->'binding'->'nativeContext'; snapshot jsonb;
 old_profile text:=old.usage->'managed'->'binding'->>'nativeContextProfileHash'; new_profile text:=new.usage->'managed'->'binding'->>'nativeContextProfileHash';
begin
 if old_profile is not null and (new_profile is distinct from old_profile or new.usage->'managed'->'binding'->>'sourceFence' is distinct from 'native_document_v1'
  or new.usage->'managed'->'accounting'->>'nativeContextProfileHash' is distinct from old_profile) then raise exception 'Native capability binding is immutable';end if;
 if new_profile is not null and old_profile is null then
  if old.status<>'reserved' or old.settled_at is not null or old.usage->'managed'->'dispatch' ? 'input'
  or new_profile is distinct from new.usage->'managed'->'binding'->'identity'->>'configurationHash'
  or new.usage->'managed'->'binding'->>'sourceFence' is distinct from 'native_document_v1'
  or new.usage->'managed'->'accounting'->>'nativeContextProfileHash' is distinct from new_profile
  or not public.workspace_ai_managed_native_policy_allowed(new.org_id,new.actor_id,new_profile,new.usage->'managed'->'accounting'->'staging') then
   raise exception 'Native capability admission denied' using errcode='42501';end if;
 end if;
 if prior is not null then
  if current_binding is distinct from prior or new.usage->'managed'->'binding'->>'sourceFence' is distinct from 'native_document_v1'
  or new.usage->'managed'->'accounting'->>'nativeContextProfileHash' is distinct from prior->>'profileHash' then
   raise exception 'Disclosed native source binding is immutable';end if;
 elsif current_binding is not null then
  if not coalesce(public.workspace_ai_managed_native_metadata_valid(current_binding),false)
  or old.status<>'reserved' or old.settled_at is not null or old.usage->'managed'->'dispatch' ? 'input'
  or new_profile is distinct from current_binding->>'profileHash'
  or current_binding->>'profileHash' is distinct from new.usage->'managed'->'binding'->'identity'->>'configurationHash'
  or not public.workspace_ai_managed_native_policy_allowed(new.org_id,new.actor_id,current_binding->>'profileHash',new.usage->'managed'->'accounting'->'staging') then
   raise exception 'Native source binding admission denied' using errcode='42501';end if;
  snapshot:=public.workspace_ai_managed_native_source_locked(new.org_id,new.actor_id,coalesce(new.target->>'canvasId','default'),current_binding->>'sourceId');
  if snapshot->'sourceVersion' is distinct from current_binding->'sourceVersion' or snapshot->'snapshotVersion' is distinct from current_binding->'snapshotVersion' then
   raise exception 'Native source snapshot changed' using errcode='40001';end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_workspace_ai_native_binding() from public,anon,authenticated,service_role;
create trigger workspace_ai_native_binding_immutable before update on public.workspace_ai_runs for each row execute function public.guard_workspace_ai_native_binding();

-- Preserve the old entrypoint OID/ACL and its complete authorization/receipt
-- behavior. Only the explicit fence and saved native provenance differ inside.
do $$ declare definition text; needle text; replacement text;begin
 definition:=pg_get_functiondef('public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'::regprocedure);
 definition:=replace(definition,'FUNCTION public.manage_workspace_ai_conversation(','FUNCTION public.manage_workspace_ai_conversation_before_native(');
 needle:='parent.usage->''managed''->''binding''->>''sourceFence'' is distinct from ''plain_text_only''';
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>2 then raise exception 'Native parent fence drift';end if;
 definition:=replace(definition,needle,'coalesce(parent.usage->''managed''->''binding''->>''sourceFence'','''') not in (''plain_text_only'',''native_document_v1'')');
 needle:='binding->>''sourceFence'' is distinct from ''plain_text_only''';
 if strpos(definition,needle)=0 then raise exception 'Native source fence drift';end if;
 definition:=replace(definition,needle,'coalesce(binding->>''sourceFence'','''') not in (''plain_text_only'',''native_document_v1'')');
 needle:='''sources'',''[]''::jsonb,'||chr(10)||'       ''dependencies'',jsonb_build_object(''version'',1,''contextFingerprint'',identity->>''accessRevision'',''records'',''[]''::jsonb),';
 replacement:='''sources'',coalesce(binding->''nativeContext''->''sources'',''[]''::jsonb),'||chr(10)||'       ''dependencies'',coalesce(binding->''nativeContext''->''dependencies'',jsonb_build_object(''version'',1,''contextFingerprint'',identity->>''accessRevision'',''records'',''[]''::jsonb)),';
 if strpos(definition,needle)=0 then raise exception 'Native result provenance drift';end if;definition:=replace(definition,needle,replacement);
 needle:='answer->''sources''<>''[]''::jsonb';
 if strpos(definition,needle)=0 then raise exception 'Native snapshot source drift';end if;
 definition:=replace(definition,needle,'answer->''sources'' is distinct from coalesce(binding->''nativeContext''->''sources'',''[]''::jsonb)');
 needle:='answer->''dependencies''->''records''<>''[]''::jsonb';
 if strpos(definition,needle)=0 then raise exception 'Native snapshot dependency drift';end if;
 definition:=replace(definition,needle,'answer->''dependencies'' is distinct from coalesce(binding->''nativeContext''->''dependencies'',jsonb_build_object(''version'',1,''contextFingerprint'',identity->>''accessRevision'',''records'',''[]''::jsonb))');
 execute definition;
end $$;
revoke all on function public.manage_workspace_ai_conversation_before_native(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.manage_workspace_ai_conversation(p_action text,p_id uuid,p_org_id uuid,p_actor_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare run public.workspace_ai_runs; parent public.workspace_ai_runs; root_id uuid; parent_id uuid; native jsonb; prior jsonb; snapshot jsonb;
 result jsonb; stage jsonb; configuration text; canvas text; native_profile text; inherited boolean:=false; disclosure boolean;
begin
 if auth.role() is distinct from 'service_role' or public.organization_activity_actor_id() is distinct from p_actor_id
 or p_id is null or p_org_id is null or p_actor_id is null or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>24000 then
  raise exception 'Managed native actor or command denied' using errcode='42501';end if;
 if p_action='native_source' then
  configuration:=p_payload->>'configurationHash';stage:=p_payload-array['configurationHash','nativeContextProfileHash','canvasId','sourceId'];
  if p_payload->>'nativeContextProfileHash' is distinct from configuration
  or not public.workspace_ai_managed_native_policy_allowed(p_org_id,p_actor_id,configuration,stage) then
   return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed','dispatch',false);end if;
  snapshot:=public.workspace_ai_managed_native_source_locked(p_org_id,p_actor_id,coalesce(p_payload->>'canvasId','default'),p_payload->>'sourceId');
  return snapshot||jsonb_build_object('state','native_source','runId',p_id,'organizationId',p_org_id,'actorId',p_actor_id,
   'canvasId',p_payload->'canvasId','configurationHash',configuration,'policyId',stage->'policyId','sourceId',p_payload->'sourceId');
 end if;
 select * into run from public.workspace_ai_runs where id=p_id;
 if run.id is not null and (run.org_id<>p_org_id or run.actor_id<>p_actor_id) then raise exception 'Managed conversation owner denied' using errcode='42501';end if;
 native:=case when p_action in('reserve','native_ready') then p_payload->'nativeContext' else run.usage->'managed'->'binding'->'nativeContext' end;
 if p_action in('reserve','native_ready') then
  perform 1 from public.ai_credit_policy where id for update;
  root_id:=(p_payload->>'conversationId')::uuid;parent_id:=(p_payload->>'parentRunId')::uuid;
  if root_id is not null then perform 1 from public.workspace_ai_runs where id=root_id for update;end if;
  if parent_id is not null then select * into parent from public.workspace_ai_runs where id=parent_id for update;end if;
  if run.id is not null then select * into run from public.workspace_ai_runs where id=p_id for update;end if;
  prior:=parent.usage->'managed'->'binding'->'nativeContext';
  stage:=p_payload->'staging';configuration:=p_payload->>'configurationHash';canvas:=coalesce(p_payload->'conversation'->>'canvasId','default');
  if native is null then
   if prior is not null then raise exception 'Inherited native dependency cannot be cleared' using errcode='42501';end if;
   if stage is not null then select native_context_profile_hash into native_profile from public.workspace_ai_staging_managed_policies where id=(stage->>'policyId')::uuid;end if;
   if native_profile is null then
    if p_action='native_ready' then return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
    return public.manage_workspace_ai_conversation_before_native(p_action,p_id,p_org_id,p_actor_id,p_payload);end if;
   if native_profile is distinct from configuration or not public.workspace_ai_managed_native_policy_allowed(p_org_id,p_actor_id,configuration,stage)
    or (parent_id is not null and parent.usage->'managed'->'binding'->>'nativeContextProfileHash' is distinct from configuration) then
    return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
   if p_action='native_ready' then return jsonb_build_object('state','native_ready','runId',p_id,'nativeContextProfileHash',configuration);end if;
   result:=public.manage_workspace_ai_conversation_before_native(p_action,p_id,p_org_id,p_actor_id,p_payload);
   if result->>'state'='reserved' then
    update public.workspace_ai_runs set usage=jsonb_set(jsonb_set(jsonb_set(usage,'{managed,binding,nativeContextProfileHash}',to_jsonb(configuration)),
     '{managed,binding,sourceFence}','"native_document_v1"'::jsonb),'{managed,accounting,nativeContextProfileHash}',to_jsonb(configuration)) where id=p_id;
   elsif result->>'state'='existing' and (select usage->'managed'->'binding'->>'nativeContextProfileHash' from public.workspace_ai_runs where id=p_id) is distinct from configuration then
    raise exception 'Native capability replay conflict' using errcode='40001';end if;
   return result;
  end if;
  if not coalesce(public.workspace_ai_managed_native_metadata_valid(native),false) or native->>'profileHash' is distinct from configuration
  or not public.workspace_ai_managed_native_policy_allowed(p_org_id,p_actor_id,configuration,stage) then
   return jsonb_build_object('state','denied','runId',p_id,'reason','staging_not_authorized');end if;
  if parent_id is not null and (parent.org_id is distinct from p_org_id or parent.actor_id is distinct from p_actor_id or parent.usage->'managed'->'binding'->>'nativeContextProfileHash' is distinct from configuration
   or (prior is not null and (
   prior->'sourceId' is distinct from native->'sourceId' or prior->'profileHash' is distinct from native->'profileHash'
   or prior->'sourceVersion' is distinct from native->'sourceVersion' or prior->'dependencies' is distinct from native->'dependencies'
   or prior->'sources'->0->'evidence'->'textCoverage'->'availableCharacters' is distinct from native->'sources'->0->'evidence'->'textCoverage'->'availableCharacters'
   or prior->'sources'->0->'evidence'->'textCoverage'->'totalCharacters' is distinct from native->'sources'->0->'evidence'->'textCoverage'->'totalCharacters'
   or (prior->'sources'->0->'evidence'->>'characters')::integer>(native->'sources'->0->'evidence'->>'characters')::integer))) then
    raise exception 'Inherited native source changed' using errcode='40001';end if;
  snapshot:=public.workspace_ai_managed_native_source_locked(p_org_id,p_actor_id,canvas,native->>'sourceId');
  if snapshot->'sourceVersion' is distinct from native->'sourceVersion' then raise exception 'Native source changed' using errcode='40001';end if;
  inherited:=p_action='native_ready' and p_payload->'inheritNativeContext'='true'::jsonb;
  if inherited then
   if prior is null or prior-'snapshotVersion' is distinct from native-'snapshotVersion' then raise exception 'Native inheritance proof missing' using errcode='42501';end if;
   native:=native||jsonb_build_object('snapshotVersion',snapshot->'snapshotVersion');
  elsif snapshot->'snapshotVersion' is distinct from native->'snapshotVersion' then raise exception 'Native snapshot changed' using errcode='40001';end if;
  if p_action='native_ready' then return jsonb_build_object('state','native_ready','runId',p_id,'nativeContextProfileHash',configuration,'nativeContext',native);end if;
  result:=public.manage_workspace_ai_conversation_before_native(p_action,p_id,p_org_id,p_actor_id,p_payload);
  if result->>'state'='reserved' then
   update public.workspace_ai_runs set usage=jsonb_set(jsonb_set(jsonb_set(jsonb_set(usage,'{managed,binding,nativeContext}',native),
    '{managed,binding,nativeContextProfileHash}',native->'profileHash'),'{managed,binding,sourceFence}','"native_document_v1"'::jsonb),'{managed,accounting,nativeContextProfileHash}',native->'profileHash') where id=p_id;
  elsif result->>'state'='existing' then
   if (select usage->'managed'->'binding'->'nativeContext' from public.workspace_ai_runs where id=p_id) is distinct from native then
    raise exception 'Native reservation replay conflict' using errcode='40001';end if;
  end if;
  return result;
 end if;
 native_profile:=run.usage->'managed'->'binding'->>'nativeContextProfileHash';
 disclosure:=p_action in('parent','read','claim','snapshot') or (p_action='result' and p_payload->>'outcome'='succeeded');
 if (native_profile is not null and p_action='claim') or (native is not null and disclosure) then
  -- Same order for sourced AND zero-source claims: global -> root -> parent ->
  -- current run -> policy. Never hold a policy row while waiting for global.
  perform 1 from public.ai_credit_policy where id for update;
  root_id:=(run.target->'conversation'->>'id')::uuid;parent_id:=(run.target->'conversation'->>'parentId')::uuid;
  perform 1 from public.workspace_ai_runs where id=root_id for update;
  if parent_id is not null then perform 1 from public.workspace_ai_runs where id=parent_id for update;end if;
  select * into run from public.workspace_ai_runs where id=p_id for update;
  if run.org_id is distinct from p_org_id or run.actor_id is distinct from p_actor_id then raise exception 'Managed conversation owner changed' using errcode='42501';end if;
  native:=run.usage->'managed'->'binding'->'nativeContext';native_profile:=run.usage->'managed'->'binding'->>'nativeContextProfileHash';
  if native_profile is not null and p_action='claim' and not public.workspace_ai_managed_native_policy_allowed(p_org_id,p_actor_id,native_profile,run.usage->'managed'->'accounting'->'staging') then
   return jsonb_build_object('state','denied','runId',p_id,'reason','admission_closed');end if;
  if native is not null then
   snapshot:=public.workspace_ai_managed_native_source_locked(p_org_id,p_actor_id,coalesce(run.target->>'canvasId','default'),native->>'sourceId');
   if snapshot->'sourceVersion' is distinct from native->'sourceVersion' then raise exception 'Disclosed native source changed' using errcode='40001';end if;
  end if;
 end if;
 result:=public.manage_workspace_ai_conversation_before_native(p_action,p_id,p_org_id,p_actor_id,p_payload);
 if result->>'state'='authorized' then
  if native is not null then result:=result||jsonb_build_object('nativeContext',native);end if;
  if native_profile is not null then result:=result||jsonb_build_object('nativeContextProfileHash',native_profile);end if;
 end if;
 return result;
end $$;
-- CREATE OR REPLACE preserves the existing service-only ACL and OID.

-- Recover native dependencies alongside the existing private question loader.
-- Public question/read-work projections never gain source bodies or bindings.
do $$ declare definition text; needle text;begin
 definition:=pg_get_functiondef('public.manage_workspace_ai_managed_question(text,uuid,uuid,uuid,jsonb)'::regprocedure);
 needle:='''prompt'',run.prompt);end if;';
 if strpos(definition,needle)=0 then raise exception 'Native question loader drift';end if;
 execute replace(definition,needle,'''prompt'',run.prompt)||case when managed->''binding''->''nativeContext'' is not null then jsonb_build_object(''nativeContext'',managed->''binding''->''nativeContext'') else ''{}''::jsonb end||case when managed->''binding''->''nativeContextProfileHash'' is not null then jsonb_build_object(''nativeContextProfileHash'',managed->''binding''->''nativeContextProfileHash'') else ''{}''::jsonb end;end if;');
end $$;
commit;
