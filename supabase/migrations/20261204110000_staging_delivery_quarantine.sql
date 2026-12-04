-- Release only the interactive slot for one unacknowledged initial create.
-- The run, provider request, observed usage, member billing and trial counts
-- remain available to the existing receipt and accounting paths.
begin;

create table public.workspace_ai_staging_delivery_quarantines (
  run_id uuid primary key references public.workspace_ai_runs(id),
  quarantined_at timestamptz not null default clock_timestamp()
);
alter table public.workspace_ai_staging_delivery_quarantines enable row level security;
revoke all on public.workspace_ai_staging_delivery_quarantines from public,anon,authenticated,service_role;

-- Readiness is a snapshot. It can preview one eligible release. Reservation
-- persists that same disposition under the global admission lock before insert.
create function public.workspace_ai_staging_slot_exclusions(p_org_id uuid,p_project text)
returns table(run_id uuid, already_quarantined boolean) language sql stable security definer set search_path='' as $$
  with unresolved as (
    select q.run_id from public.workspace_ai_staging_delivery_quarantines q
    join public.workspace_ai_runs r on r.id=q.run_id
    where r.org_id=p_org_id and r.settled_at is null
  ), candidate as (
    select r.id from public.workspace_ai_runs r
    where r.org_id=p_org_id and r.task='plan' and r.target->>'runtime'='managed_chat'
      and r.target#>>'{conversation,turn}'='1' and r.target#>>'{conversation,parentId}' is null
      and r.usage#>>'{managed,accounting,staging,environment}'='staging'
      and r.usage#>>'{managed,accounting,staging,providerProjectId}'=p_project
      and r.status in ('running','reconciling') and r.settled_at is null
      and r.provider_response_id is null and r.usage#>>'{managed,binding,rootTurnId}' is null
      and r.usage#>>'{managed,dispatch,input,kind}'='start'
      and r.usage#>>'{managed,dispatch,input,inputHash}'=r.request_hash
      and (r.usage#>>'{managed,dispatch,input,claimedAt}')::timestamptz <= statement_timestamp()-interval '2 minutes'
      and r.usage#>>'{managed,binding,receipts,input,transport}'='unknown'
      and r.usage#>>'{managed,binding,receipts,input,providerSessionId}' is null
      and r.usage#>>'{managed,binding,receipts,input,rootTurnId}' is null
      and not (r.usage#>'{managed,binding,receipts,input}' ? 'createRejection')
      and r.usage#>>'{managed,binding,receipts,result}' is null and r.proposal is null
      and not exists(select 1 from public.workspace_ai_result_receipts receipt where receipt.run_id=r.id)
      and not exists(select 1 from unresolved)
    order by r.created_at,r.id limit 1
  )
  select run_id,true from unresolved
  union all
  select id,false from candidate
$$;
revoke all on function public.workspace_ai_staging_slot_exclusions(uuid,text) from public,anon,authenticated,service_role;

create function public.quarantine_workspace_ai_staging_delivery(
  p_run_id uuid,p_org_id uuid,p_actor_id uuid,p_provider_project_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null
     or public.organization_activity_actor_id() is distinct from p_actor_id
     or public.can_use_workspace_ai(p_org_id,p_actor_id) is not true then
    raise exception 'Staging delivery recovery denied' using errcode='42501';
  end if;
  perform public.guard_uploaded_document_organization(p_org_id);
  perform 1 from public.ai_credit_policy where id for update;
  perform 1 from public.workspace_ai_runs r where r.id=p_run_id and r.org_id=p_org_id and r.actor_id=p_actor_id
    and r.usage#>>'{managed,accounting,staging,providerProjectId}'=p_provider_project_id for update;
  if found and exists(select 1 from public.workspace_ai_staging_slot_exclusions(p_org_id,p_provider_project_id) where run_id=p_run_id) then
    insert into public.workspace_ai_staging_delivery_quarantines(run_id) values(p_run_id) on conflict do nothing;
    return jsonb_build_object('state','quarantined','dispatch',false);
  end if;
  return jsonb_build_object('state','unchanged','dispatch',false);
end $$;
revoke all on function public.quarantine_workspace_ai_staging_delivery(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.quarantine_workspace_ai_staging_delivery(uuid,uuid,uuid,text) to service_role;

-- Patch the same three active-slot checks on the installed staging chain.
-- Only the capacity count excludes quarantines. Daily submissions and observed
-- expense still include every original run. Exact anchors reject schema drift.
do $migration$
declare
  claim_oid regprocedure;
  fn regprocedure; old_text text; new_text text; source text;
begin
  select p.oid into strict claim_oid from pg_proc p where p.pronamespace='public'::regnamespace
    and p.proname in ('workspace_ai_managed_chat_claim_locked','workspace_ai_managed_chat_claim_before_commercial')
    and strpos(p.prosrc,'select count(*) into active from public.workspace_ai_runs r where r.id<>p_id')>0;
  for fn,old_text,new_text in select * from (values
    ('public.workspace_ai_staging_managed_status_locked(uuid,uuid,uuid,text,text)'::regprocedure,
     'and r.status in (''reserved'',''running'',''reconciling'') and r.settled_at is null)',
     'and r.status in (''reserved'',''running'',''reconciling'') and r.settled_at is null
       and r.id not in (select run_id from public.workspace_ai_staging_slot_exclusions(p_org_id,p_provider_project_id)))'),
    ('public.workspace_ai_trial_staging_status_locked(uuid,uuid,uuid,text,text)'::regprocedure,
     'count(*) filter(where settled_at is null and status in (''reserved'',''running'',''reconciling''))',
     'count(*) filter(where settled_at is null and status in (''reserved'',''running'',''reconciling'')
       and id not in (select run_id from public.workspace_ai_staging_slot_exclusions(p_org_id,p_provider_project_id)))'),
    (claim_oid,
     'and r.settled_at is null and r.status in (''reserved'',''running'',''reconciling'');',
     'and r.settled_at is null and r.status in (''reserved'',''running'',''reconciling'')
       and not exists(select 1 from public.workspace_ai_staging_delivery_quarantines q where q.run_id=r.id);'),
    ('public.workspace_ai_managed_chat_admit_before_questions_locked(uuid,uuid,uuid,jsonb)'::regprocedure,
     '-- Empty FK wallet metadata only.',
     'insert into public.workspace_ai_staging_delivery_quarantines(run_id)
        select run_id from public.workspace_ai_staging_slot_exclusions(p_org_id,stage->>''providerProjectId'')
        where not already_quarantined on conflict do nothing;
      -- Empty FK wallet metadata only.')
  ) patches loop
    source:=pg_get_functiondef(fn);
    if length(source)-length(replace(source,old_text,''))<>length(old_text) then
      raise exception 'Staging recovery prerequisite changed in %',fn;
    end if;
    execute replace(source,old_text,new_text);
  end loop;
end $migration$;
commit;
