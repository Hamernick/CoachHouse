-- Isolated native model of GoTrue v2.197.0's INSERT -> app_metadata UPDATE.
-- This proves SQL timing/atomicity, not hosted GoTrue or browser acceptance.
begin;
set local timezone = 'UTC';
do $$ begin
  if current_database() <> 'workspace_auth_legal_fixture_20261116'
    or current_setting('coach_house.fixture', true) is distinct from 'auth-legal-20261116'
    or exists (select 1 from auth.users)
    or exists (select 1 from public.platform_legal_acceptances) then
    raise exception 'Expected empty isolated signup legal fixture';
  end if;
end $$;
create temporary table legal_assertions(label text);
grant select, insert on legal_assertions to service_role;
create function pg_temp.legal_check(ok boolean, label text) returns void
language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'Deferred legal assertion: %', label; end if;
  insert into legal_assertions values (label);
end $$;
create function pg_temp.legal_consent(version text) returns jsonb language sql as $$
  select jsonb_build_object('legal_consent', jsonb_build_object(
    'version', version, 'acceptedAt', '2026-11-16T00:00:00Z',
    'termsSha256', case version
      when '2026-08-12.1' then '405e53cfa64e4dba9ecb4e04289d82ed0b8f20b70a233a4b310996d63493e5a2'
      when '2026-08-27.1' then '51bde17c17824786259ae9fe35f5b0740c7638c4705795d3de2805d1d0d80220'
      when '2026-09-09.1' then '7976c515ea20f08a89c0334d4135733d7a0d1088780bb1e6d5768d1c7ababef0'
      when '2026-09-10.1' then '8757308d709eac552572d79642b0374f6c41ee7c5277b50b961ce9948577e03c' end,
    'privacySha256', case version
      when '2026-08-12.1' then 'c4ff2282fa5033042d4bcee3ed26ac4b1a5863b4cabd1346084c3d6097853d92'
      when '2026-08-27.1' then '4110a62f34947f3950dc75b7e6ffab87f60d9abfe48b44625c8150da5e845e62'
      when '2026-09-09.1' then '3ba370741180467b5e1b43fad91feb6b0ac393634e500487588d15951e069b9f'
      when '2026-09-10.1' then 'dd58c9175fd80b067658f07e503883f4f983c357413092e1533df8aeeccc0135' end));
$$;
create function pg_temp.legal_denied(id uuid, metadata jsonb, late_metadata jsonb default null) returns void
language plpgsql as $$ begin
  begin
    insert into auth.users(id, raw_user_meta_data) values (id, metadata);
    if late_metadata is not null then
      update auth.users set raw_app_meta_data = late_metadata where users.id = legal_denied.id;
    end if;
    set constraints auth.on_auth_user_legal_acceptance immediate;
    raise exception 'Expected consent denial for %', id;
  exception when sqlstate '22023' then null;
  end;
  perform pg_temp.legal_check(not exists(select 1 from auth.users u where u.id=legal_denied.id), 'denied account rolled back');
  perform pg_temp.legal_check(not exists(select 1 from public.platform_legal_acceptances a where a.user_id=legal_denied.id), 'denied receipt rolled back');
  set constraints auth.on_auth_user_legal_acceptance deferred;
end $$;
select pg_temp.legal_check((select tgdeferrable and tginitdeferred and tgconstraint<>0 and tgtype=5
  from pg_trigger where tgname='on_auth_user_legal_acceptance' and tgrelid='auth.users'::regclass), 'constraint trigger initially deferred');
select pg_temp.legal_check(not has_function_privilege('anon','public.record_signup_legal_acceptance()','EXECUTE')
  and not has_function_privilege('authenticated','public.record_signup_legal_acceptance()','EXECUTE'), 'trigger function remains private');
select pg_temp.legal_check(not has_column_privilege('authenticated','auth.users','raw_app_meta_data','UPDATE'), 'public actor cannot set trusted application metadata');
set local role service_role;
do $$ begin if current_user<>'service_role' then raise exception 'Actual non-owner service role required'; end if; end $$;
-- Same ordering as the pinned provider: app metadata is absent in the queued NEW.
insert into auth.users(id) values ('fd100000-0000-4000-8000-000000000001');
select pg_temp.legal_check(not exists(select 1 from public.platform_legal_acceptances), 'insert can precede trusted metadata without a fake receipt');
update auth.users set raw_app_meta_data='{"provider":"email","legal_consent_exempt":"service_provisioned"}' where id='fd100000-0000-4000-8000-000000000001';
set constraints auth.on_auth_user_legal_acceptance immediate;
select pg_temp.legal_check(exists(select 1 from auth.users where id='fd100000-0000-4000-8000-000000000001'), 'late trusted exemption permits account');
select pg_temp.legal_check(not exists(select 1 from public.platform_legal_acceptances), 'service exemption creates no acceptance');
set constraints auth.on_auth_user_legal_acceptance deferred;
-- Every previously accepted rollout version still receives its original receipt.
insert into auth.users(id, raw_user_meta_data, created_at) values
 ('fd200000-0000-4000-8000-000000000001',pg_temp.legal_consent('2026-08-12.1'),'2026-11-16T01:00:00Z'),
 ('fd200000-0000-4000-8000-000000000002',pg_temp.legal_consent('2026-08-27.1'),'2026-11-16T01:00:00Z'),
 ('fd200000-0000-4000-8000-000000000003',pg_temp.legal_consent('2026-09-09.1'),'2026-11-16T01:00:00Z'),
 ('fd200000-0000-4000-8000-000000000004',pg_temp.legal_consent('2026-09-10.1'),'2026-11-16T01:00:00Z');
select pg_temp.legal_check(not exists(select 1 from public.platform_legal_acceptances), 'valid receipts deferred until constraint check');
-- Preserve INSERT consent: later writable user metadata cannot change the evidence.
update auth.users set raw_user_meta_data='{}' where id='fd200000-0000-4000-8000-000000000004';
set constraints auth.on_auth_user_legal_acceptance immediate;
select pg_temp.legal_check((select count(*)=4 and bool_and(source='signup' and accepted_at='2026-11-16T01:00:00Z') from public.platform_legal_acceptances), 'all four original versions and receipt timestamps preserved');
select pg_temp.legal_check((select document_version='2026-09-10.1' from public.platform_legal_acceptances where user_id='fd200000-0000-4000-8000-000000000004'), 'receipt uses original consent rather than later writable metadata');
set constraints auth.on_auth_user_legal_acceptance deferred;
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000001','{}');
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000002','{"legal_consent_exempt":"service_provisioned"}');
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000003','{"legal_consent":null}');
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000004',pg_temp.legal_consent('invalid-version'));
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000005',jsonb_set(pg_temp.legal_consent('2026-09-10.1'),'{legal_consent,termsSha256}','"invalid"'));
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000006',jsonb_set(pg_temp.legal_consent('2026-09-10.1'),'{legal_consent,acceptedAt}','""'));
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000007','{}','{"legal_consent_exempt":"other"}');
-- Early constraint evaluation remains fail closed; it cannot anticipate a later exemption.
select pg_temp.legal_denied('fd300000-0000-4000-8000-000000000008','{}');
-- A failure rolls back both a valid receipt/account and the invalid account.
do $$ begin
  begin
    insert into auth.users(id,raw_user_meta_data) values ('fd400000-0000-4000-8000-000000000001',pg_temp.legal_consent('2026-09-10.1'));
    set constraints auth.on_auth_user_legal_acceptance immediate;
    set constraints auth.on_auth_user_legal_acceptance deferred;
    insert into auth.users(id) values ('fd400000-0000-4000-8000-000000000002');
    set constraints auth.on_auth_user_legal_acceptance immediate;
    raise exception 'Expected combined transaction failure';
  exception when sqlstate '22023' then null;
  end;
end $$;
select pg_temp.legal_check(not exists(select 1 from auth.users where id::text like 'fd400000%')
  and not exists(select 1 from public.platform_legal_acceptances where user_id::text like 'fd400000%'), 'account and receipt changes roll back together');
set constraints auth.on_auth_user_legal_acceptance deferred;
reset role;
select count(*) as legal_assertions_passed from legal_assertions;
rollback;
