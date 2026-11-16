-- Preserve consent policy while accommodating GoTrue's INSERT -> app metadata update.
-- Forward-only: no historical acceptance or user rows are rewritten.
-- Applying this migration requires a separate hosted-change authorization.
begin;
do $$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.record_signup_legal_acceptance()'::regprocedure
      and md5(p.prosrc) = '39f8d8cd2488eb2c9945a389e4adde2d'
      and p.prosecdef
      and p.proconfig @> array['search_path=""', 'row_security=off']
  ) or not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'auth.users'::regclass
      and t.tgname = 'on_auth_user_legal_acceptance'
      and t.tgfoid = 'public.record_signup_legal_acceptance()'::regprocedure
      and t.tgtype = 5 and t.tgenabled = 'O'
      and t.tgconstraint = 0 and not t.tgdeferrable and not t.tginitdeferred
  ) then
    raise exception 'Unexpected signup legal acceptance chain';
  end if;
end;
$$;
create or replace function public.record_signup_legal_acceptance()
returns trigger
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  consent jsonb := new.raw_user_meta_data -> 'legal_consent';
  service_provisioned boolean;
  valid_consent boolean :=
    jsonb_typeof(consent) = 'object'
    and jsonb_typeof(consent -> 'acceptedAt') = 'string'
    and nullif(consent ->> 'acceptedAt', '') is not null
    and (
      (
        consent ->> 'version' = '2026-08-12.1'
        and consent ->> 'termsSha256' = '405e53cfa64e4dba9ecb4e04289d82ed0b8f20b70a233a4b310996d63493e5a2'
        and consent ->> 'privacySha256' = 'c4ff2282fa5033042d4bcee3ed26ac4b1a5863b4cabd1346084c3d6097853d92'
      )
      or (
        consent ->> 'version' = '2026-08-27.1'
        and consent ->> 'termsSha256' = '51bde17c17824786259ae9fe35f5b0740c7638c4705795d3de2805d1d0d80220'
        and consent ->> 'privacySha256' = '4110a62f34947f3950dc75b7e6ffab87f60d9abfe48b44625c8150da5e845e62'
      )
      or (
        consent ->> 'version' = '2026-09-09.1'
        and consent ->> 'termsSha256' = '7976c515ea20f08a89c0334d4135733d7a0d1088780bb1e6d5768d1c7ababef0'
        and consent ->> 'privacySha256' = '3ba370741180467b5e1b43fad91feb6b0ac393634e500487588d15951e069b9f'
      )
      or (
        consent ->> 'version' = '2026-09-10.1'
        and consent ->> 'termsSha256' = '8757308d709eac552572d79642b0374f6c41ee7c5277b50b961ce9948577e03c'
        and consent ->> 'privacySha256' = 'dd58c9175fd80b067658f07e503883f4f983c357413092e1533df8aeeccc0135'
      )
    );
begin
  -- GoTrue applies trusted app_metadata after INSERT in the same transaction.
  -- NEW retains the INSERT snapshot, so reread only the trusted exemption.
  select coalesce(u.raw_app_meta_data ->> 'legal_consent_exempt' = 'service_provisioned', false)
  into service_provisioned
  from auth.users u
  where u.id = new.id;

  if not found then
    raise exception 'Signup account missing at consent validation' using errcode = '22023';
  end if;

  if service_provisioned then
    return new;
  end if;

  if valid_consent is not true then
    raise exception 'Current Terms and Privacy Policy acceptance is required.'
      using errcode = '22023';
  end if;

  insert into public.platform_legal_acceptances (
    user_id,
    document_version,
    terms_sha256,
    privacy_sha256,
    accepted_at,
    source
  ) values (
    new.id,
    consent ->> 'version',
    consent ->> 'termsSha256',
    consent ->> 'privacySha256',
    coalesce(new.created_at, now()),
    'signup'
  )
  on conflict (user_id, document_version) do nothing;

  return new;
end;
$$;

revoke all on function public.record_signup_legal_acceptance() from public;

-- Public callers cannot request an exemption through user_metadata. Only the
-- existing service-owned raw_app_meta_data value is trusted at commit.
drop trigger on_auth_user_legal_acceptance on auth.users;
create constraint trigger on_auth_user_legal_acceptance
  after insert on auth.users
  deferrable initially deferred
  for each row execute function public.record_signup_legal_acceptance();
commit;
