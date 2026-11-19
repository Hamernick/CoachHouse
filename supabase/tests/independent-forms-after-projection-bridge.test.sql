-- Run only after the forward migration in its isolated metadata-replay database.
-- Runtime form behavior remains covered by independent-form-sources.test.sql.
begin;
do $$ begin
 if current_setting('coach_house.fixture',true) is distinct from 'm2-forms-bridge-20261118' then
  raise exception 'Owned M2 fixture required';
 end if;
end $$;
set local role service_role;
do $$
declare name text; signature text;
begin
 foreach name in array array['organization_workspace_placements','organization_form_canvas_clocks','organization_form_source_cutovers'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname=name and c.relrowsecurity and c.relforcerowsecurity) then
   raise exception 'Missing forced RLS: %',name;
  end if;
  if has_table_privilege('service_role','public.'||name,'SELECT,INSERT,UPDATE,DELETE')
   or has_table_privilege('anon','public.'||name,'SELECT,INSERT,UPDATE,DELETE')
   or has_table_privilege('authenticated','public.'||name,'SELECT,INSERT,UPDATE,DELETE') then
   raise exception 'Direct form storage exposed: %',name;
  end if;
 end loop;
 foreach signature in array array[
  'public.organization_form_source_command(uuid,jsonb)',
  'public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb)'
 ] loop
  if not has_function_privilege('service_role',signature,'EXECUTE')
   or has_function_privilege('anon',signature,'EXECUTE')
   or has_function_privilege('authenticated',signature,'EXECUTE') then
   raise exception 'Invalid RPC admission privileges: %',signature;
  end if;
 end loop;
 foreach signature in array array[
  'public.commit_workspace_board_before_forms(uuid,uuid,timestamptz,jsonb,jsonb)',
  'public.organization_form_source_command_legacy(uuid,jsonb)',
  'public.organization_form_source_command_before_closure(uuid,jsonb)',
  'public.merge_independent_form_canvas(uuid,text,jsonb,jsonb,jsonb,boolean)',
  'public.backfill_independent_form_sources(uuid)'
 ] loop
  if has_function_privilege('service_role',signature,'EXECUTE')
   or has_function_privilege('anon',signature,'EXECUTE')
   or has_function_privilege('authenticated',signature,'EXECUTE') then
   raise exception 'Internal helper exposed: %',signature;
  end if;
 end loop;
 raise notice '3 private tables, 2 service-only RPCs, 5 private helpers verified as service_role';
end $$;
rollback;
