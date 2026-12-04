-- Apply 30000 to the local workspace-publication-replay fixture, before its
-- withdrawal cases. Form, image, document, invitations and original slug exist.
\set ON_ERROR_STOP on
begin;
do $$begin
 if current_database() not like 'workspace_sharing_fixture_%' or inet_server_addr() is not null then
   raise exception 'Dedicated local workspace-page fixture required';end if;
end $$;
-- Both RPCs are invoker-facing boundaries. Direct browser roles cannot
-- invoke the deadline-aware publication command, even with valid arguments.
do $$
declare fn regprocedure := 'public.publish_workspace_page_with_expiry(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid,jsonb,jsonb,jsonb)'::regprocedure;
begin
 if has_function_privilege('anon',fn,'execute') or has_function_privilege('authenticated',fn,'execute')
   or not has_function_privilege('service_role',fn,'execute') or (select prosecdef from pg_proc where oid=fn)
 then raise exception 'Unexpected expiry publisher privileges'; end if;
end $$;
create function pg_temp.publish_expiry(rev integer,op integer,settings jsonb,intent text default 'publish',
  force_expiry_wrapper boolean default false) returns jsonb language plpgsql as $$
declare actor uuid:=public.fixture_form_id(1); page uuid:=public.fixture_form_id(9056); operation uuid:=public.fixture_form_id(op);
  fingerprint text:=encode(sha256(convert_to(settings::text,'UTF8')),'hex'); graph jsonb; org_updated timestamptz; snapshot jsonb;
  draft jsonb:=jsonb_build_object('title','Expiry','description','','particleIds',jsonb_build_array(public.fixture_form_id(960)))||settings;
begin
 select b.state->'particleGraph',o.updated_at,
   jsonb_build_object('version',1,'brand',jsonb_build_object('name','Community table','organizationSlug',o.public_slug),
   'title','Expiry','description','','items',jsonb_build_array(jsonb_build_object('id',public.fixture_form_id(960),'title','Saved','content',jsonb_build_object('kind','text'))))
 into strict graph,org_updated,snapshot from public.organizations o join public.organization_workspace_boards b on b.org_id=o.user_id where o.user_id=actor;
 if force_expiry_wrapper or settings ? 'publicExpiresAt' then
   return public.publish_workspace_page_with_expiry(actor,actor,page,operation,fingerprint,rev,intent,draft,snapshot,graph,org_updated);
 end if;
 return public.commit_workspace_page(actor,actor,page,operation,fingerprint,rev,intent,draft,snapshot,graph,org_updated);
end $$;
-- Execute as the actual service caller and require the wrapper itself to reject
-- a missing deadline or an unrelated intent before delegating to the writer.
set local role service_role;
do $$begin
 begin perform pg_temp.publish_expiry(0,9060,'{}','publish',true); raise exception 'Unscheduled wrapper call succeeded';
 exception when invalid_parameter_value then null;end;
 begin perform pg_temp.publish_expiry(0,9060,'{"publicExpiresAt":null}','save_draft'); raise exception 'Draft via publication wrapper succeeded';
 exception when invalid_parameter_value then null;end;
end $$;
reset role;
do $$
declare page_id uuid:=public.fixture_form_id(10); test_page uuid:=public.fixture_form_id(9056); before_guest uuid; original uuid; renewed uuid;
  result jsonb; scheduled jsonb;
begin
 scheduled:=jsonb_build_object('publicExpiresAt',to_char((now()+interval '1 day') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 if public.read_workspace_page_public('community-table',page_id) is null or public.fixture_form_command('version') is null
   or public.read_workspace_page_image(public.fixture_form_id(60),'public',null) is null
   or public.read_workspace_page_document(public.fixture_form_id(61),'public',null) is null then raise exception 'Incomplete public fixture';end if;
 select guest_grant_id into before_guest from public.organization_workspace_pages where id=page_id;
 -- Simulate elapsed wall time on the seeded publication, without sleeps.
 update public.organization_workspace_pages set public_expires_at=clock_timestamp()-interval '1 second' where id=page_id;
 if public.read_workspace_page_public('community-table',page_id) is not null
   or public.read_workspace_page_image(public.fixture_form_id(60),'public',null) is not null
   or public.read_workspace_page_document(public.fixture_form_id(61),'public',null) is not null then raise exception 'Expired public read';end if;
 begin
   if public.fixture_form_command('version') is not null then raise exception 'Expired form exposed';end if;
 exception when insufficient_privilege then null;end;
 if public.read_workspace_page_image(public.fixture_form_id(60),'guest',public.fixture_form_id(3)) is null
   or public.read_workspace_page_document(public.fixture_form_id(61),'guest',public.fixture_form_id(3)) is null
   or public.workspace_page_guest_command(public.fixture_form_id(3),page_id,'{"action":"read"}',null) is null
   or (select guest_grant_id from public.organization_workspace_pages where id=page_id) is distinct from before_guest then
   raise exception 'Independent guest grant changed';end if;
 -- A public URL rotation never invalidates the accepted signed-in page grant.
 update public.organization_workspace_pages set link_id=gen_random_uuid(),public_expires_at=null where id=page_id;
 if (select guest_grant_id from public.organization_workspace_pages where id=page_id) is distinct from before_guest
   or public.workspace_page_guest_command(public.fixture_form_id(3),page_id,'{"action":"read"}',null) is null then
   raise exception 'Public URL rotation withdrew independent guest access';end if;
 set local role service_role;
 result:=pg_temp.publish_expiry(0,9060,scheduled);
 reset role;
 original:=(result#>>'{page,link_id}')::uuid;
 if (result#>>'{page,public_expires_at}')::timestamptz is distinct from (scheduled->>'publicExpiresAt')::timestamptz
   or public.read_workspace_page_public('community-table',original) is null then raise exception 'Public deadline was not committed';end if;
 if pg_temp.publish_expiry(0,9060,scheduled)->'replayed' is distinct from 'true'::jsonb then raise exception 'Lost response';end if;
 begin perform pg_temp.publish_expiry(0,9060,'{"publicExpiresAt":null}');raise exception 'Conflicting replay succeeded';
 exception when invalid_parameter_value then null;end;
 begin perform pg_temp.publish_expiry(0,9061,'{}');raise exception 'Stale revision wrote expiry';
 exception when serialization_failure then null;end;
 begin perform pg_temp.publish_expiry(1,9061,'{"publicExpiresAt":"2000-01-01T00:00:00Z"}');raise exception 'Past deadline accepted';
 exception when invalid_parameter_value then null;end;
 result:=pg_temp.publish_expiry(1,9061,'{}');
 if (result#>>'{page,link_id}')::uuid<>original or (result#>>'{page,public_expires_at}')::timestamptz is distinct from (scheduled->>'publicExpiresAt')::timestamptz
   then raise exception 'Legacy publisher changed an active deadline';end if;
 update public.organization_workspace_pages set public_expires_at=clock_timestamp()-interval '1 second' where id=test_page;
 if pg_temp.publish_expiry(1,9061,'{}')->'replayed' is distinct from 'true'::jsonb
   or public.read_workspace_page_public('community-table',original) is not null then raise exception 'Replay reopened expired link';end if;
 result:=pg_temp.publish_expiry(2,9062,'{}');renewed:=(result#>>'{page,link_id}')::uuid;
 if renewed=original or result#>>'{page,public_expires_at}' is not null or public.read_workspace_page_public('community-table',original) is not null
   or public.read_workspace_page_public('community-table',renewed) is null then raise exception 'Republish reused retired URL';end if;
 perform pg_temp.publish_expiry(3,9063,'{}','make_private');
 result:=pg_temp.publish_expiry(4,9064,'{"publicExpiresAt":null}');
 if (result#>>'{page,link_id}')::uuid=renewed or public.read_workspace_page_public('community-table',renewed) is not null then
   raise exception 'Withdrawn link returned';end if;
end $$;
rollback;
