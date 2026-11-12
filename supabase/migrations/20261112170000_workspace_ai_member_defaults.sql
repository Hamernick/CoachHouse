-- Explicit owner defaults apply only when a member first gains AI eligibility.
-- Caps remain permission to consume the existing shared wallet, not allocations.
begin;
create table public.ai_credit_member_defaults (
  org_id uuid primary key references public.organizations(user_id),
  monthly_credit_limit integer check(monthly_credit_limit between 0 and 100000000),
  revision uuid not null default gen_random_uuid()
);
create table public.ai_credit_member_default_changes (
  id uuid primary key,
  org_id uuid not null references public.organizations(user_id),
  actor_id uuid not null references auth.users(id),
  previous_revision uuid,
  previous_limit integer,
  next_limit integer,
  created_at timestamptz not null default now()
);
alter table public.ai_credit_member_defaults enable row level security;
alter table public.ai_credit_member_default_changes enable row level security;
revoke all on public.ai_credit_member_defaults,public.ai_credit_member_default_changes from public,anon,authenticated,service_role;
create trigger ai_credit_member_default_changes_immutable before update or delete on public.ai_credit_member_default_changes
  for each row execute function public.ai_credit_immutable();

-- Preserve the current reader, including its closure/read-access guard.
alter function public.read_ai_credit_limits(uuid,uuid) rename to read_ai_credit_limits_before_member_defaults;
create function public.read_ai_credit_limits(p_org_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; defaults public.ai_credit_member_defaults;
begin
  result:=public.read_ai_credit_limits_before_member_defaults(p_org_id,p_actor_id);
  -- One statement snapshot for every total and split: a concurrent reserve or
  -- settlement cannot mix the legacy reader's older total with newer usage.
  with usage as materialized (
    select actor_id,sum(coalesce(charged_credits,max_credits)) as used,
      sum(case when settled_at is null then max_credits else 0 end) as reserved
    from public.workspace_ai_runs
    where org_id=p_org_id and (settled_at is null
      or settled_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')
    group by actor_id
  ), organization_usage as (
    select coalesce(sum(used),0) as used,coalesce(sum(reserved),0) as reserved from usage
  )
  select result || jsonb_build_object(
    'organization',(result->'organization') || jsonb_build_object('used',totals.used,'reserved',totals.reserved),
    'members',(select coalesce(jsonb_agg(member || jsonb_build_object('used',coalesce(u.used,0),'reserved',coalesce(u.reserved,0)) order by ordinal),'[]')
      from jsonb_array_elements(result->'members') with ordinality as m(member,ordinal)
      left join usage u on u.actor_id=(member->>'memberId')::uuid))
    into result from organization_usage totals;
  if p_org_id=p_actor_id then
    select * into defaults from public.ai_credit_member_defaults where org_id=p_org_id;
    result:=result || jsonb_build_object('default',jsonb_build_object('limit',defaults.monthly_credit_limit,'revision',defaults.revision));
  end if;
  return result;
end $$;

-- Existing override identity/retry checks stay in the retained writer.
alter function public.set_ai_credit_limit(uuid,uuid,uuid,integer,uuid,uuid) rename to set_ai_credit_limit_before_member_defaults;
create function public.set_ai_credit_limit(p_org_id uuid,p_actor_id uuid,p_member_id uuid,p_limit integer,p_revision uuid,p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform public.guard_uploaded_document_organization(p_org_id);
  return public.set_ai_credit_limit_before_member_defaults(p_org_id,p_actor_id,p_member_id,p_limit,p_revision,p_operation_id);
end $$;

create function public.set_ai_credit_member_default(p_org_id uuid,p_actor_id uuid,p_limit integer,p_revision uuid,p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.ai_credit_member_defaults; prior public.ai_credit_member_default_changes;
begin
  if p_org_id is null or p_actor_id is null or p_org_id<>p_actor_id or not public.can_use_workspace_ai(p_org_id,p_actor_id) then
    raise exception 'Only the organization owner can change spending limits' using errcode='42501'; end if;
  perform public.guard_uploaded_document_organization(p_org_id);
  if p_operation_id is null or (p_limit is not null and (p_limit<0 or p_limit>100000000)) then raise exception 'Invalid spending limit'; end if;
  perform 1 from public.ai_credit_policy where id for update;
  select * into prior from public.ai_credit_member_default_changes where id=p_operation_id;
  if found then
    if prior.org_id<>p_org_id or prior.actor_id<>p_actor_id or prior.next_limit is distinct from p_limit or prior.previous_revision is distinct from p_revision then
      raise exception 'Limit change identity conflict'; end if;
    return public.read_ai_credit_limits(p_org_id,p_actor_id);
  end if;
  select * into previous from public.ai_credit_member_defaults where org_id=p_org_id for update;
  if previous.revision is distinct from p_revision then raise exception 'Spending limit changed. Reload limits before saving'; end if;
  insert into public.ai_credit_member_defaults(org_id,monthly_credit_limit) values(p_org_id,p_limit)
    on conflict(org_id) do update set monthly_credit_limit=excluded.monthly_credit_limit,revision=gen_random_uuid();
  insert into public.ai_credit_member_default_changes(id,org_id,actor_id,previous_revision,previous_limit,next_limit)
    values(p_operation_id,p_org_id,p_actor_id,p_revision,previous.monthly_credit_limit,p_limit);
  return public.read_ai_credit_limits(p_org_id,p_actor_id);
end $$;

create function public.apply_ai_credit_member_default() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.role not in ('owner','admin','staff') or new.member_id=new.org_id then return new; end if;
  if tg_op='UPDATE' then
    if old.org_id=new.org_id and old.member_id=new.member_id and old.role in ('owner','admin','staff') then return new; end if;
  end if;
  perform 1 from public.ai_credit_policy where id for update;
  insert into public.ai_credit_member_limits(org_id,member_id,monthly_credit_limit)
    select new.org_id,new.member_id,monthly_credit_limit from public.ai_credit_member_defaults where org_id=new.org_id
    on conflict(org_id,member_id) do nothing;
  return new;
end $$;
create trigger organization_membership_ai_credit_default after insert or update of role,org_id,member_id on public.organization_memberships
  for each row execute function public.apply_ai_credit_member_default();
revoke all on function public.read_ai_credit_limits_before_member_defaults(uuid,uuid),public.apply_ai_credit_member_default(),
  public.set_ai_credit_limit_before_member_defaults(uuid,uuid,uuid,integer,uuid,uuid),public.set_ai_credit_limit(uuid,uuid,uuid,integer,uuid,uuid),
  public.read_ai_credit_limits(uuid,uuid),public.set_ai_credit_member_default(uuid,uuid,integer,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_ai_credit_limit(uuid,uuid,uuid,integer,uuid,uuid),public.read_ai_credit_limits(uuid,uuid),public.set_ai_credit_member_default(uuid,uuid,integer,uuid,uuid) to service_role;
commit;
