-- Isolated native worksheet/canvas fixture. Run after 31000 with logical WAL enabled.
\set ON_ERROR_STOP on
do $$begin
  if current_setting('coach_house.workspace_sharing_fixture',true) is distinct from 'isolated-test-only'
     or inet_server_addr() is not null or current_setting('wal_level')<>'logical'
     or current_database() not like 'workspace_sharing_fixture_%' then raise exception 'Isolated logical fixture required'; end if;
end $$;
select pg_create_logical_replication_slot('workspace_access_revision_probe','pgoutput',true);
begin;
update public.workspace_source_audiences set canvas_private=true where org_id='10000000-0000-4000-8000-000000000001' and canvas_id='default';
update public.workspace_source_audiences set revision=revision+1 where org_id='10000000-0000-4000-8000-000000000001' and canvas_id='default';
commit;
create temporary table access_wire as select data from pg_logical_slot_get_binary_changes('workspace_access_revision_probe',null,null,
  'proto_version','1','publication_names','supabase_realtime');
do $$begin
  if (select count(*) from access_wire where get_byte(data,0) in (73,85))<>1
     or (select count(*) from access_wire where get_byte(data,0)=82 and position(convert_to('workspace_access_revisions','UTF8') in data)>0)<>1
     or (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
       where table_schema='public' and table_name='workspace_access_revisions')<>array['org_id','revision'] then
    raise exception 'Expected exactly one published content-free revision'; end if;
  if public.workspace_canvas_actor_can('10000000-0000-4000-8000-000000000001','default','10000000-0000-4000-8000-000000000004','view')
    then raise exception 'Withdrawn canvas still readable'; end if;
end $$;
begin;
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
do $$begin
  if (select count(*) from public.workspace_access_revisions)<>1 or
    public.read_workspace_access_revision('10000000-0000-4000-8000-000000000001')='00000000-0000-0000-0000-000000000000' then
    raise exception 'Member did not receive metadata';end if;
end $$;
rollback;
begin;
delete from public.organization_memberships where org_id='10000000-0000-4000-8000-000000000001' and member_id='10000000-0000-4000-8000-000000000004';
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
do $$begin
  if exists(select from public.workspace_access_revisions) then raise exception 'Nonmember still subscribed';end if;
  begin
    perform public.read_workspace_access_revision('10000000-0000-4000-8000-000000000001');
    raise exception 'Nonmember recovered a revision';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
update public.workspace_source_audiences set canvas_private=false,revision=revision-1 where org_id='10000000-0000-4000-8000-000000000001' and canvas_id='default';
select 'PASS: pgoutput, canonical scope, RLS and revoked membership';
