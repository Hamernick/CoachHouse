begin;

create table public.internal_person_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null
);
alter table public.internal_person_presence enable row level security;
revoke all on public.internal_person_presence from public, anon, authenticated;

create function public.sync_internal_person_presence(p_org uuid, p_people uuid[] default '{}')
returns table(identity_key text, online boolean)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  developer boolean := public.is_admin();
begin
  if actor is null or not exists (select from auth.users u where u.id = actor and (u.banned_until is null or u.banned_until <= now())) then
    raise insufficient_privilege;
  end if;
  if p_org is null or (p_org <> actor and not (developer or coalesce(public.workspace_supports_org(p_org), false)
      or exists (select from public.organization_memberships m where m.org_id = p_org and m.member_id = actor)
      or exists (select from public.organization_coach_assignments c where c.organization_id = p_org and c.coach_user_id = actor))) then
    raise insufficient_privilege;
  end if;
  insert into public.internal_person_presence as p values (actor, now())
    on conflict(user_id) do update set seen_at = excluded.seen_at where p.seen_at < now() - interval '10 seconds';

  return query
  with roster(id) as (
    select actor union select p_org where p_org is not null
    union select m.member_id from public.organization_memberships m where m.org_id = p_org
    union select c.coach_user_id from public.organization_coach_assignments c where c.organization_id = p_org
    union select i.user_id from public.organization_workspace_invites i where i.org_id = p_org and i.revoked_at is null and i.expires_at > now()
  ), subjects(id) as (
    select id from roster
    union select v.id from unnest(p_people) v(id)
      where developer or exists (
        select from public.organization_coach_assignments c where c.coach_user_id = actor and
          (v.id = c.organization_id or exists (select from public.organization_memberships m where m.org_id = c.organization_id and m.member_id = v.id))
      )
  ), accounts as (
    select u.id, case when u.email_confirmed_at is not null then lower(u.email) end as email,
      coalesce(p.seen_at > now() - interval '70 seconds' and (u.banned_until is null or u.banned_until <= now()), false) as active
    from subjects s join auth.users u on u.id = s.id left join public.internal_person_presence p on p.user_id = s.id
  ), contacts as (
    select person->>'id' as contact_id, lower(trim(person->>'email')) as email
    from public.organizations o cross join lateral jsonb_array_elements(
      case when jsonb_typeof(o.profile->'org_people') = 'array' then o.profile->'org_people' else '[]'::jsonb end
    ) person where o.user_id = p_org and person->>'id' is not null
  ), roster_accounts as (
    select a.* from accounts a join roster r on r.id = a.id
  ), linked_contacts as (
    select c.contact_id, coalesce(exact.active, matched.active) as active
    from contacts c left join roster_accounts exact on exact.id::text = c.contact_id
    left join roster_accounts matched on matched.email = c.email and exact.id is null
  )
  select 'user:' || a.id, a.active from accounts a
  union all select 'contact:' || c.contact_id, bool_or(c.active) from linked_contacts c
    where c.active is not null group by c.contact_id
  union all select 'self', true;
end;
$$;
revoke all on function public.sync_internal_person_presence(uuid,uuid[]) from public, anon, service_role;
grant execute on function public.sync_internal_person_presence(uuid,uuid[]) to authenticated;

commit;
