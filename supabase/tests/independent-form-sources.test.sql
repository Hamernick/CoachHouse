\set ON_ERROR_STOP on
do $$ begin
 if current_setting('coach_house.workspace_sharing_fixture',true) is distinct from 'isolated-test-only'
  or current_database() not like 'workspace_sharing_fixture_%'
  or (inet_server_addr() is not null and inet_server_addr() not in ('127.0.0.1'::inet,'::1'::inet)) then
  raise exception 'Marked disposable local form database required'; end if;
end $$;
-- Contract schema1/fixture2 identities from tests/fixtures/organization-form-lifecycle.ts.
-- Assertions exercise actual PostgreSQL functions; no mock source/receipt store.
create function pg_temp.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed: %',message; end if; end $$;
create table public.fixture_form_projection_proof(name text primary key, graph jsonb);
create function public.fixture_independent_id(n integer) returns uuid language sql immutable as $$
 select ('a5000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function public.fixture_independent_command(actor integer,command jsonb) returns jsonb language plpgsql as $$
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_independent_id(actor))::text,true);
 return public.organization_form_source_command(public.fixture_independent_id(actor),command);
end $$;
create function public.fixture_independent_create(op integer default 40,form integer default 10) returns jsonb language sql as $$
 select jsonb_build_object('schemaVersion',1,'action','create_form_source','organizationId',public.fixture_independent_id(1),
  'formId',public.fixture_independent_id(form),'operationId',public.fixture_independent_id(op),'content',jsonb_build_object(
   'title','Volunteer availability','description','Choose a day to volunteer.','definition',jsonb_build_object('questions',jsonb_build_array(
    jsonb_build_object('id',public.fixture_independent_id(30),'type','text','label','Your name','required',true),
    jsonb_build_object('id',public.fixture_independent_id(31),'type','single_choice','label','Day','required',true,'options',jsonb_build_array('Monday','Friday'))))));
$$;
create function public.fixture_independent_read(form integer default 10) returns jsonb language sql as $$
 select jsonb_build_object('action','read_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(form));
$$;
create function public.fixture_independent_place(op integer,placement integer,canvas integer default null,form integer default 10) returns jsonb language sql as $$
 select jsonb_build_object('schemaVersion',1,'action','place_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(form),
  'placementId',public.fixture_independent_id(placement),'canvasId',case when canvas is null then null else public.fixture_independent_id(canvas) end,
  'operationId',public.fixture_independent_id(op),'expectedSourceRevision',public.fixture_independent_command(2,public.fixture_independent_read(form))->'revision',
  'layout',jsonb_build_object('position',jsonb_build_object('x',0,'y',0),'positionMode','manual','locked',false,'size','medium'));
$$;

do $$ declare source jsonb;
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_form_id(4))::text,true);
 source:=public.organization_form_source_command(public.fixture_form_id(4),jsonb_build_object('action','read_form_source','versionId',public.fixture_form_id(80)));
 perform pg_temp.assert(source->>'title'='Sign up','unmigrated version-target reader remains available');
 perform pg_temp.assert((select draft_content is null from public.organization_forms where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20)),'legacy authority remains until explicit cutover');
 begin perform public.organization_form_source_command(public.fixture_form_id(1),jsonb_build_object('action','read_form_source','versionId',public.fixture_form_id(80))); raise exception 'forged request actor accepted'; exception when insufficient_privilege then null; end;
end $$;

insert into auth.users(id,email,email_confirmed_at) select public.fixture_independent_id(n),'form'||n||'@example.org',now() from generate_series(1,6) n;
insert into public.profiles select public.fixture_independent_id(n) from generate_series(1,6) n;
insert into public.organizations(user_id,profile,public_slug,updated_at) values
 (public.fixture_independent_id(1),'{}','form-org',now()),(public.fixture_independent_id(6),'{}','foreign-org',now());
insert into public.organization_memberships(org_id,member_id,role) values
 (public.fixture_independent_id(1),public.fixture_independent_id(2),'staff'),
 (public.fixture_independent_id(1),public.fixture_independent_id(3),'staff'),
 (public.fixture_independent_id(1),public.fixture_independent_id(4),'staff'),
 (public.fixture_independent_id(6),public.fixture_independent_id(5),'staff');
insert into public.organization_workspace_boards(org_id,updated_by,state) values(public.fixture_independent_id(1),public.fixture_independent_id(2),
 jsonb_build_object('privateNeighbor','preserve','particleGraph',jsonb_build_object('schemaVersion',1,'workspaceId',public.fixture_independent_id(1),
  'revision',0,'minimumBaseRevision',0,'rootId',null,'particles','[]'::jsonb,'connections','[]'::jsonb,'receipts','[]'::jsonb),
  'workspaceCatalog',jsonb_build_object('version',1,'defaultName','Home','entries',jsonb_build_array(jsonb_build_object('id',public.fixture_independent_id(20),'name','Named','state','{}'::jsonb)))));

do $$ declare created jsonb; readback jsonb; edited jsonb; command jsonb; original text; next_token text;
begin
 perform pg_temp.assert(public.fixture_independent_command(2,jsonb_build_object('action','form_source_directory','organizationId',public.fixture_independent_id(1)))->'forms'='[]'::jsonb,'empty unanchored directory');
 created:=public.fixture_independent_command(2,public.fixture_independent_create());
 readback:=public.fixture_independent_command(2,public.fixture_independent_read());
 perform pg_temp.assert(readback->>'formId'=public.fixture_independent_id(10)::text,'stable standalone ID');
 perform pg_temp.assert(readback->'definition'=public.fixture_independent_create()#>'{content,definition}','question identities/definition');
 perform pg_temp.assert(created=public.fixture_independent_command(2,public.fixture_independent_create()),'lost reply exact creation retry');
 perform pg_temp.assert((select count(*)=1 from public.organization_forms where org_id=public.fixture_independent_id(1)),'one source');
 begin perform public.fixture_independent_command(2,public.fixture_independent_create()||jsonb_build_object('formId',public.fixture_independent_id(12))); raise exception 'reused operation accepted'; exception when unique_violation then null; end;
 begin perform public.fixture_independent_command(5,public.fixture_independent_read()); raise exception 'foreign source read'; exception when insufficient_privilege then null; end;
 begin perform public.fixture_independent_command(1,public.fixture_independent_read()); raise exception 'implicit owner source access'; exception when insufficient_privilege then null; end;
 begin perform public.fixture_independent_command(3,public.fixture_independent_create()); raise exception 'ungranted actor replay'; exception when insufficient_privilege then null; end;
 original:=readback->>'revision';
 command:=jsonb_build_object('action','save_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
  'operationId',public.fixture_independent_id(42),'expectedRevision',original,'content',(public.fixture_independent_create()->'content')||'{"title":"Updated availability"}'::jsonb);
 edited:=public.fixture_independent_command(2,command);
 perform pg_temp.assert(edited=public.fixture_independent_command(2,command),'exact edit replay before CAS');
 begin perform public.fixture_independent_command(2,command||jsonb_build_object('operationId',public.fixture_independent_id(43))); raise exception 'stale source accepted'; exception when sqlstate 'PT409' then null; end;
 next_token:=edited->>'revision';
 perform public.fixture_independent_command(2,command||jsonb_build_object('operationId',public.fixture_independent_id(44),'expectedRevision',next_token,'content',public.fixture_independent_create()->'content'));
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_read())->>'revision'<>original,'ABA revision changes');
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_create())=created,'old confirmed create receipt remains exact after edits');
 perform pg_temp.assert((select state->>'privateNeighbor'='preserve' from public.organization_workspace_boards where org_id=public.fixture_independent_id(1)),'standalone does not mutate board');
end $$;

-- Source and canvas grants are independently necessary.
insert into public.organization_form_reviewers(org_id,form_id,member_id,manager_revision,granted_by,role)
 values(public.fixture_independent_id(1),public.fixture_independent_id(10),public.fixture_independent_id(3),1,public.fixture_independent_id(2),'edit');
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values(public.fixture_independent_id(1),public.fixture_independent_id(20)::text,true);
insert into public.workspace_source_audience_members(org_id,canvas_id,member_id,membership_created_at,capability)
 select org_id,public.fixture_independent_id(20)::text,member_id,created_at,'manage' from public.organization_memberships
 where org_id=public.fixture_independent_id(1) and member_id=public.fixture_independent_id(2);
do $$ declare first jsonb; second jsonb; command jsonb; changed jsonb; projection jsonb; source_revision text; i integer;
begin
 first:=public.fixture_independent_command(2,public.fixture_independent_place(45,50));
 command:=public.fixture_independent_place(41,51,20);
 second:=public.fixture_independent_command(2,command);
 perform pg_temp.assert(second=public.fixture_independent_command(2,command),'exact placement replay');
 begin perform public.fixture_independent_command(3,command||jsonb_build_object('operationId',public.fixture_independent_id(46),'placementId',public.fixture_independent_id(52))); raise exception 'source grant bypassed canvas'; exception when insufficient_privilege then null; end;
 source_revision:=public.fixture_independent_command(2,public.fixture_independent_read())->>'revision';
 changed:=public.fixture_independent_command(2,jsonb_build_object('schemaVersion',1,'action','save_form_placement','organizationId',public.fixture_independent_id(1),
  'formId',public.fixture_independent_id(10),'placementId',public.fixture_independent_id(51),'canvasId',public.fixture_independent_id(20),
  'operationId',public.fixture_independent_id(47),'expectedPlacementRevision',0,'layout',(command->'layout')||'{"position":{"x":400,"y":250}}'));
 perform pg_temp.assert(changed->>'revision'='1','placement revision increment');
 for i in 1..8 loop
  changed:=public.fixture_independent_command(2,jsonb_build_object('schemaVersion',1,'action','save_form_placement','organizationId',public.fixture_independent_id(1),
   'formId',public.fixture_independent_id(10),'placementId',public.fixture_independent_id(51),'canvasId',public.fixture_independent_id(20),
   'operationId',public.fixture_independent_id(1000+i),'expectedPlacementRevision',i,'layout',(command->'layout')||jsonb_build_object('position',jsonb_build_object('x',i,'y',250))));
 end loop;
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_read())->>'revision'=source_revision,'geometry cannot change source revision');
 perform pg_temp.assert((select layout#>>'{position,x}'='0' from public.organization_workspace_placements where org_id=public.fixture_independent_id(1) and id=public.fixture_independent_id(50)),'other canvas geometry unchanged');
 projection:=public.read_workspace_canvas_projection(public.fixture_independent_id(1),public.fixture_independent_id(2));
 perform pg_temp.assert(projection#>>'{state,particleGraph,particles,0,data,widget,source,id}'=public.fixture_independent_id(10)::text,'authorized source hydration');
 perform pg_temp.assert(projection#>>'{state,workspaceCatalog,entries,0,state,particleGraph,particles,0,id}'=public.fixture_independent_id(51)::text,'named placement identity');
 perform pg_temp.assert(projection#>>'{state,workspaceCatalog,entries,0,state,particleGraph,revision}'='10','absolute projected clock bounds placement revision');
 perform pg_temp.assert((select state#>>'{particleGraph,revision}'='0' from public.organization_workspace_boards where org_id=public.fixture_independent_id(1)),'placement edits do not fabricate raw board CAS or receipts');
 insert into public.fixture_form_projection_proof values('repeated-placement',projection#>'{state,workspaceCatalog,entries,0,state,particleGraph}');
 command:=jsonb_build_object('schemaVersion',1,'action','unplace_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
  'canvasId',public.fixture_independent_id(20),'placementId',public.fixture_independent_id(51),'operationId',public.fixture_independent_id(48),'expectedPlacementRevision',9);
 second:=public.fixture_independent_command(2,command);
 perform pg_temp.assert(second=public.fixture_independent_command(2,command),'removed placement exact replay');
 perform pg_temp.assert((select revision=11 from public.organization_form_canvas_clocks where org_id=public.fixture_independent_id(1) and canvas_id=public.fixture_independent_id(20)::text),'unplace advances clock once; exact retry does not bump');
 begin perform public.fixture_independent_command(2,public.fixture_independent_place(1050,51,20)); raise exception 'removed placement identity reused'; exception when unique_violation then null; end;
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_read())->>'revision'=source_revision,'unplace preserves source');
end $$;

-- An ordinary raw-board edit preserves the independent source, placement and
-- its links. This is SQL persistence proof; the UI writer has separate evidence.
do $$ declare before_source jsonb; before_placement jsonb; raw_graph jsonb; projected jsonb; neighbor jsonb; edge jsonb;
begin
 before_source:=public.fixture_independent_command(2,public.fixture_independent_read());
 select to_jsonb(p) into before_placement from public.organization_workspace_placements p where id=public.fixture_independent_id(50);
 neighbor:=jsonb_build_object('id',public.fixture_independent_id(90),'workspaceId',public.fixture_independent_id(1),'type','activity','title','Ordinary task','description','',
  'revision',1,'status','backlog','position',jsonb_build_object('x',0,'y',100),'positionMode','manual','locked',false,
  'createdAt','2026-11-13T00:00:00.000Z','updatedAt','2026-11-13T00:00:00.000Z','data',jsonb_build_object('template','task','steps','[]'::jsonb));
 edge:=jsonb_build_object('id',public.fixture_independent_id(92),'source',public.fixture_independent_id(90),'target',public.fixture_independent_id(50),
  'relationship','related_resource','sourceHandle','out','targetHandle','in','revision',1);
 select state->'particleGraph' into raw_graph from public.organization_workspace_boards where org_id=public.fixture_independent_id(1);
 raw_graph:=raw_graph||jsonb_build_object('revision',1,'particles',jsonb_build_array(neighbor),'connections',jsonb_build_array(edge));
 update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph}',raw_graph),updated_by=public.fixture_independent_id(2) where org_id=public.fixture_independent_id(1);
 neighbor:=neighbor||'{"title":"Edited ordinary task","revision":2}'::jsonb;
 raw_graph:=raw_graph||jsonb_build_object('revision',2,'particles',jsonb_build_array(neighbor));
 update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph}',raw_graph),updated_by=public.fixture_independent_id(2) where org_id=public.fixture_independent_id(1);
 projected:=public.read_workspace_canvas_projection(public.fixture_independent_id(1),public.fixture_independent_id(2))#>'{state,particleGraph}';
 perform pg_temp.assert(jsonb_array_length(projected->'particles')=2 and projected->'connections'=jsonb_build_array(edge),'ordinary edits retain projected forms and links');
 perform pg_temp.assert(before_source=public.fixture_independent_command(2,public.fixture_independent_read()),'ordinary edits preserve source');
 perform pg_temp.assert(before_placement=(select to_jsonb(p) from public.organization_workspace_placements p where id=public.fixture_independent_id(50)),'ordinary edits preserve placement CAS/layout');
 insert into public.fixture_form_projection_proof values('nonform-edit',projected);
end $$;

-- Revoke an editor: source read, directory, placement and saved receipt all deny.
delete from public.organization_form_reviewers where member_id=public.fixture_independent_id(3);
do $$ begin
 begin perform public.fixture_independent_command(3,public.fixture_independent_read()); raise exception 'revoked source read'; exception when insufficient_privilege then null; end;
 perform pg_temp.assert(public.fixture_independent_command(3,jsonb_build_object('action','form_source_directory','organizationId',public.fixture_independent_id(1)))->'forms'='[]'::jsonb,'revoked directory hides title');
 perform pg_temp.assert(not has_table_privilege('authenticated','public.organization_workspace_placements','SELECT'),'closed placement table');
 perform pg_temp.assert(not has_table_privilege('service_role','public.organization_workspace_placements','INSERT'),'no direct service placement writes');
 perform pg_temp.assert(not has_function_privilege('authenticated','public.organization_form_source_command(uuid,jsonb)','EXECUTE'),'no actor spoof RPC');
end $$;

-- Historical source migration and recovery keep metadata, versions and answers.
select set_config('request.jwt.claim.role','',false);
do $$ declare before_state jsonb;
begin
 select state into before_state from public.organization_workspace_boards where org_id=public.fixture_form_id(1);
 begin
  perform public.backfill_independent_form_sources(public.fixture_form_id(1));
  raise exception 'simulated migration rollback' using errcode='P0002';
 exception when no_data_found then null; end;
 perform pg_temp.assert((select state=before_state from public.organization_workspace_boards where org_id=public.fixture_form_id(1)),'cutover rollback restores board bytes');
 perform pg_temp.assert((select draft_content is null from public.organization_forms where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20)),'cutover rollback restores authority');
 perform pg_temp.assert(not exists(select 1 from public.organization_workspace_placements where org_id=public.fixture_form_id(1)),'cutover rollback removes only provisional placements');
end $$;
select public.backfill_independent_form_sources(public.fixture_form_id(1));
do $$ declare before_row record; after_forms jsonb; saved jsonb; receipt jsonb;
begin
 select * into before_row from public.fixture_form_before;
 select jsonb_agg(to_jsonb(f)-array['draft_content','draft_schema_version','draft_revision','draft_origin_canvas_id','draft_legacy','draft_quarantine','retired_placement_ids'] order by id)
  into after_forms from public.organization_forms f where org_id=public.fixture_form_id(1);
 perform pg_temp.assert(before_row.forms=after_forms,'exact existing creator/manager/grant-generation identities');
 perform pg_temp.assert(before_row.versions=(select jsonb_agg(to_jsonb(v)-array['source_placement_id','source_revision'] order by id) from public.organization_form_versions v),'immutable versions preserved');
 perform pg_temp.assert(before_row.responses=(select jsonb_agg(to_jsonb(r) order by id) from public.organization_form_responses r),'responses preserved');
 perform pg_temp.assert(before_row.reviewers=(select jsonb_agg(to_jsonb(g) order by member_id) from public.organization_form_reviewers g where org_id=public.fixture_form_id(1)),'reviewer grants and generations preserved');
 perform pg_temp.assert(before_row.invitations=(select jsonb_agg(to_jsonb(g) order by id) from public.organization_form_viewer_invitations g),'accepted invitation identities preserved');
 perform pg_temp.assert(before_row.operations=(select jsonb_agg(to_jsonb(o)-array['action','result'] order by operation_id) from public.organization_form_source_operations o where org_id=public.fixture_form_id(1)),'pre-migration source receipts preserved');
 perform pg_temp.assert((select state#>'{particleGraph,particles}'='[]'::jsonb from public.organization_workspace_boards where org_id=public.fixture_form_id(1)),'raw form bodies removed');
 begin
  update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph,particles}',(select jsonb_build_array(draft_legacy#>'{0,particle}') from public.organization_forms where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20))),updated_by=public.fixture_form_id(4) where org_id=public.fixture_form_id(1);
  raise exception 'stale board body accepted';
 exception when sqlstate 'PT409' then null; end;
 saved:=(select draft_content from public.organization_forms where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20));
 receipt:=public.backfill_independent_form_sources(public.fixture_form_id(1));
 perform pg_temp.assert(receipt->>'migrated'='0','backfill retry does not reset canonical state');
 perform pg_temp.assert(saved=(select draft_content from public.organization_forms where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20)),'forward recovery preserves content');
end $$;

-- A failed transaction after a canonical write leaves neither content nor receipt.
do $$ declare before_source jsonb; command jsonb;
begin
 before_source:=public.fixture_independent_command(2,public.fixture_independent_read());
 command:=jsonb_build_object('action','save_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
  'operationId',public.fixture_independent_id(49),'expectedRevision',before_source->'revision','content',(public.fixture_independent_create()->'content')||'{"title":"Never committed"}');
 begin
  perform public.fixture_independent_command(2,command);
  raise exception 'simulated postwrite failure' using errcode='P0002';
 exception when no_data_found then null; end;
 perform pg_temp.assert(before_source=public.fixture_independent_command(2,public.fixture_independent_read()),'postwrite rollback preserves source');
 perform pg_temp.assert(not exists(select 1 from public.organization_form_source_operations where org_id=public.fixture_independent_id(1) and operation_id=public.fixture_independent_id(49)),'postwrite rollback has no receipt');
 perform public.fixture_independent_command(2,command);
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_read())->>'title'='Never committed','exact retry after rollback commits once');
end $$;

-- Two placements of one form publish distinct immutable version IDs; private
-- bindings are stored relationally and never enter public version JSON.
create function pg_temp.legacy_source(command jsonb) returns jsonb language plpgsql as $$
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_form_id(4))::text,true);
 return public.organization_form_source_command(public.fixture_form_id(4),command);
end $$;
create function pg_temp.publish_form(input jsonb) returns jsonb language plpgsql as $$
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_form_id(4))::text,true);
 return public.commit_workspace_page(public.fixture_form_id(4),public.fixture_form_id(1),public.fixture_form_id(10),
  (input->>'operationId')::uuid,input->>'hash',(input->>'revision')::integer,'publish',input->'draft',input->'snapshot',input->'graph',
  '2026-10-16T18:30:00Z','[]',null,null,'[]','[]',input->'versions');
end $$;
create temporary table publication_input(value jsonb);
select pg_temp.assert(pg_temp.legacy_source(command)=receipt,'pre-migration exact receipt replay after cutover') from public.fixture_old_source_operation;
do $$ declare source jsonb; graph jsonb; snapshot jsonb; versions jsonb; input jsonb; result jsonb; command jsonb;
begin
 source:=pg_temp.legacy_source(jsonb_build_object('action','read_form_source','versionId',public.fixture_form_id(80)));
 perform pg_temp.legacy_source(jsonb_build_object('schemaVersion',1,'action','place_form_source','organizationId',public.fixture_form_id(1),'formId',public.fixture_form_id(20),
  'placementId',public.fixture_form_id(201),'canvasId',null,'operationId',public.fixture_form_id(202),'expectedSourceRevision',source->'revision',
  'layout',jsonb_build_object('position',jsonb_build_object('x',400,'y',0),'positionMode','manual','locked',false)));
 graph:=public.read_workspace_canvas_projection(public.fixture_form_id(1),public.fixture_form_id(4))#>'{state,particleGraph}';
 select jsonb_build_object('version',1,'brand',jsonb_build_object('name','Community table','organizationSlug','community-table'),'title','Forms','description','',
  'items',jsonb_agg(jsonb_build_object('id',p->'id','title',source->'title','description',source->'description',
   'content',jsonb_build_object('kind','form','definition',source->'definition','intakeVersionId',public.fixture_form_id(80+n::integer))) order by n))
  into snapshot from jsonb_array_elements(graph->'particles') with ordinality x(p,n);
 select jsonb_agg(jsonb_build_object('schemaVersion',1,'id',i#>'{content,intakeVersionId}','formId',public.fixture_form_id(20),'revision',2,
  'title',source->'title','description',source->'description','definition',source->'definition',
  'sourceBinding',jsonb_build_object('placementId',i->'id','formId',public.fixture_form_id(20),'sourceRevision',source->'revision')) order by n)
  into versions from jsonb_array_elements(snapshot->'items') with ordinality x(i,n);
 input:=jsonb_build_object('operationId',public.fixture_form_id(203),'hash',repeat('b',64),'revision',1,'graph',graph,'snapshot',snapshot,'versions',versions,
  'draft',jsonb_build_object('title','Forms','description','','particleIds',(select jsonb_agg(i->'id' order by n) from jsonb_array_elements(snapshot->'items') with ordinality x(i,n))));
 -- Omitted/replaced review revisions and foreign source bindings fail atomically.
 begin perform pg_temp.publish_form(jsonb_set(input,'{versions,0,sourceBinding,sourceRevision}',to_jsonb(repeat('f',64)))); raise exception 'stale publication source accepted'; exception when sqlstate 'PT409' then null; end;
 perform pg_temp.assert((select revision=1 from public.organization_workspace_pages where id=public.fixture_form_id(10)),'publication source failure rolls back page effects');
 begin perform pg_temp.publish_form(jsonb_set(input,'{versions,0,sourceBinding,formId}',to_jsonb(public.fixture_independent_id(10)))); raise exception 'foreign publication source accepted'; exception when invalid_parameter_value then null; end;
 result:=pg_temp.publish_form(input);
 insert into publication_input values(input);
 perform pg_temp.assert((select count(*)=2 from public.organization_form_versions where source_placement_id is not null),'two placement-specific versions');
 perform pg_temp.assert(not exists(select 1 from public.organization_form_versions where version ? 'sourceBinding'),'private binding excluded from version JSON');
 perform pg_temp.assert((select count(distinct form_id)=1 from public.organization_form_versions where source_placement_id is not null),'one canonical published source identity');
 command:=jsonb_build_object('action','save_form_source','organizationId',public.fixture_form_id(1),'formId',public.fixture_form_id(20),
  'operationId',public.fixture_form_id(204),'expectedRevision',source->'revision','content',jsonb_build_object('title','Changed after publication','description','','definition',source->'definition'));
 perform pg_temp.legacy_source(command);
 perform pg_temp.assert((pg_temp.publish_form(input)->>'replayed')::boolean,'confirmed publication retry survives later source edit');
 perform pg_temp.assert((select version->>'title'='Sign up' from public.organization_form_versions where id=public.fixture_form_id(81)),'published bytes stay immutable');
end $$;

do $$ declare version jsonb; original jsonb; corrected jsonb; p record;
begin
 select v.version into version from public.organization_form_versions v where id=public.fixture_form_id(82);
 original:=jsonb_build_object('versionId',public.fixture_form_id(82),'id',public.fixture_form_id(83),'version',version);
 perform public.fixture_form_command('submit',null,original);
 perform public.fixture_form_command('correct',4,original||jsonb_build_object('operationId',public.fixture_form_id(205),
  'answers',jsonb_build_array(jsonb_build_object('questionId',public.fixture_form_id(90),'value','Corrected'))));
 perform public.fixture_form_command('submit',null,original);
 perform pg_temp.assert((select answers#>>'{0,value}'='Corrected' from public.organization_form_responses where version_id=public.fixture_form_id(82) and id=public.fixture_form_id(83)),'original submission retry cannot undo correction');
 for p in select * from public.organization_workspace_placements where org_id=public.fixture_form_id(1) loop
  perform pg_temp.legacy_source(jsonb_build_object('schemaVersion',1,'action','unplace_form_source','organizationId',p.org_id,'formId',p.form_id,'placementId',p.id,
   'canvasId',null,'operationId',gen_random_uuid(),'expectedPlacementRevision',p.revision));
 end loop;
 perform pg_temp.assert(public.fixture_form_command('version',null,original)=version,'published intake survives all placement deletion');
 perform pg_temp.assert((select count(*)=3 from public.organization_form_versions where org_id=public.fixture_form_id(1)),'all version identities survive unplace');
 perform pg_temp.assert((select count(*)=2 from public.organization_form_responses),'all responses survive unplace');
 begin
  perform pg_temp.legacy_source(jsonb_build_object('schemaVersion',1,'action','place_form_source','organizationId',public.fixture_form_id(1),'formId',public.fixture_form_id(20),
   'placementId',public.fixture_form_id(20),'canvasId',null,'operationId',public.fixture_form_id(206),
   'expectedSourceRevision',public.independent_form_revision((select f from public.organization_forms f where org_id=public.fixture_form_id(1) and id=public.fixture_form_id(20))),
   'layout','{"position":{"x":0,"y":0},"positionMode":"manual","locked":false}'::jsonb));
  raise exception 'backfilled placement identity reincarnated';
 exception when unique_violation then null; end;
end $$;

-- Canvas removal owns placements, never the canonical source or receipt history.
select set_config('request.jwt.claim.role','service_role',false);
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_independent_id(2))::text,false);
delete from public.organization_workspace_boards where org_id=public.fixture_independent_id(1);
do $$ begin
 perform pg_temp.assert(not exists(select 1 from public.organization_workspace_placements where org_id=public.fixture_independent_id(1)),'canvas deletion prunes layout rows');
 perform pg_temp.assert((select public.fixture_independent_id(50)=any(retired_placement_ids) from public.organization_forms where org_id=public.fixture_independent_id(1) and id=public.fixture_independent_id(10)),'canvas deletion retires placement identity');
 perform pg_temp.assert(public.fixture_independent_command(2,public.fixture_independent_read())->>'title'='Never committed','source reopens after canvas deletion');
end $$;

-- Actual role-level denial, independently of function assertions.
-- Deliberately seed an ambiguous historical state as fixture administrator.
-- Only the old form trigger is suspended for seeding; restored before cutover.
alter table public.organization_workspace_boards disable trigger workspace_form_source_guard;
do $$ declare a jsonb; b jsonb; valid jsonb; graph jsonb;
begin
 a:=jsonb_build_object('id',public.fixture_independent_id(70),'type','activity','title','Conflicting A','description','',
  'revision',7,'position',jsonb_build_object('x',10,'y',20),'positionMode','manual','locked',true,
  'createdAt','2026-10-01T00:00:00Z','updatedAt','2026-11-01T00:00:00Z','data',jsonb_build_object('template','task','steps','[]'::jsonb,
  'widget',jsonb_build_object('kind','form','definition',public.fixture_independent_create()#>'{content,definition}')));
 b:=a||'{"title":"Conflicting B"}'::jsonb;
 valid:=a||jsonb_build_object('id',public.fixture_independent_id(71),'title','Same source');
 graph:=jsonb_build_object('schemaVersion',1,'workspaceId',public.fixture_independent_id(6),'revision',5,'minimumBaseRevision',0,'rootId',null,
  'particles',jsonb_build_array(a,valid),'connections',jsonb_build_array(jsonb_build_object('id',public.fixture_independent_id(73),'source',public.fixture_independent_id(70),'target',public.fixture_independent_id(71))),
  'receipts','[]'::jsonb);
 insert into public.organization_workspace_boards(org_id,updated_by,state) values(public.fixture_independent_id(6),public.fixture_independent_id(5),
  jsonb_build_object('untouched','neighbor','particleGraph',graph,'workspaceCatalog',jsonb_build_object('version',1,'defaultName','Home','entries',jsonb_build_array(
   jsonb_build_object('id',public.fixture_independent_id(72),'name','Other','state',jsonb_build_object('particleGraph',graph||jsonb_build_object('particles',jsonb_build_array(b,valid))))))));
 insert into public.organization_forms(org_id,id,intake_manager,creator_id) values
  (public.fixture_independent_id(6),public.fixture_independent_id(70),public.fixture_independent_id(5),public.fixture_independent_id(5)),
  (public.fixture_independent_id(6),public.fixture_independent_id(71),public.fixture_independent_id(5),public.fixture_independent_id(5));
end $$;
alter table public.organization_workspace_boards enable trigger workspace_form_source_guard;
create temporary table mixed_before as select state from public.organization_workspace_boards where org_id=public.fixture_independent_id(6);
select public.backfill_independent_form_sources(public.fixture_independent_id(6));
do $$ declare raw jsonb; mapping uuid;
begin
 perform pg_temp.assert((select state='mixed' from public.organization_form_source_cutovers where org_id=public.fixture_independent_id(6)),'ambiguous source leaves mixed state');
 perform pg_temp.assert((select draft_content is null and jsonb_array_length(draft_quarantine->'occurrences')=2 from public.organization_forms where org_id=public.fixture_independent_id(6) and id=public.fixture_independent_id(70)),'conflicting bytes quarantined without overwrite');
 perform pg_temp.assert((select count(*)=2 from public.organization_workspace_placements where org_id=public.fixture_independent_id(6) and form_id=public.fixture_independent_id(71)),'two equal legacy appearances migrate once');
 perform pg_temp.assert((select count(*)=1 from public.organization_forms where org_id=public.fixture_independent_id(6) and draft_content is not null),'no duplicate source');
 select state into raw from public.organization_workspace_boards where org_id=public.fixture_independent_id(6);
 perform pg_temp.assert(raw->>'untouched'='neighbor' and raw#>>'{particleGraph,particles,0,title}'='Conflicting A' and raw#>>'{workspaceCatalog,entries,0,state,particleGraph,particles,0,title}'='Conflicting B','unrelated and quarantined raw bytes retained');
 select id into mapping from public.organization_workspace_placements where org_id=public.fixture_independent_id(6) and canvas_id=public.fixture_independent_id(72)::text;
 perform pg_temp.assert(mapping<>public.fixture_independent_id(71) and raw#>>'{workspaceCatalog,entries,0,state,particleGraph,connections,0,target}'=mapping::text,'ambiguous placement ID mapped with connections');
 perform pg_temp.assert((select bool_and(revision=7 and created_at='2026-10-01T00:00:00Z' and updated_at='2026-11-01T00:00:00Z') from public.organization_workspace_placements where org_id=public.fixture_independent_id(6)),'legacy revisions and timestamps preserved');
 perform pg_temp.assert((select draft_legacy#>'{0,particle}'=(select state#>'{particleGraph,particles,1}' from mixed_before) from public.organization_forms where org_id=public.fixture_independent_id(6) and id=public.fixture_independent_id(71)),'exact original particle backup');
end $$;

set role authenticated;
do $$ begin
 begin perform 1 from public.organization_workspace_placements; raise exception 'authenticated table disclosure'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Real concurrent PostgreSQL sessions. dblink is installed only in this marked
-- disposable test database and connects to this same private Unix socket.
create extension dblink;
create temporary table race_inputs(kind text primary key,command jsonb);
insert into race_inputs values('create',public.fixture_independent_create(61,60));
insert into race_inputs select 'save',jsonb_build_object('action','save_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
 'operationId',public.fixture_independent_id(62),'expectedRevision',public.fixture_independent_command(2,public.fixture_independent_read())->'revision',
 'content',(public.fixture_independent_create()->'content')||'{"title":"Concurrent winner"}');
do $$ declare connection text; command jsonb; first jsonb; second jsonb; waited boolean; i integer;
begin
 connection:=format('host=%s port=%s dbname=%s user=postgres options=%L',current_setting('unix_socket_directories'),current_setting('port'),current_database(),'-c statement_timeout=5000');
 perform dblink_connect('winner',connection||' application_name=p01_winner');
 perform dblink_connect('waiter',connection||' application_name=p01_waiter');
 -- Identical lost-reply create requests serialize into one source and receipt.
 select r.command into command from race_inputs r where kind='create';
 perform dblink_exec('winner','begin');
 select value into first from dblink('winner',format('select public.fixture_independent_command(2,%L::jsonb)',command::text)) as t(value jsonb);
 perform dblink_send_query('waiter',format('select public.fixture_independent_command(2,%L::jsonb)',command::text));
 waited:=false;
 for i in 1..50 loop
  if exists(select 1 from pg_stat_activity where application_name='p01_waiter' and cardinality(pg_blocking_pids(pid))>0) then waited:=true; exit; end if;
  perform pg_sleep(0.02);
 end loop;
 perform pg_temp.assert(waited,'duplicate create waits on actual writer lock');
 perform dblink_exec('winner','commit');
 select value into second from dblink_get_result('waiter') as t(value jsonb);
 perform pg_temp.assert(first=second,'concurrent exact retry returns same receipt');
 perform pg_temp.assert((select count(*)=1 from public.organization_forms where org_id=public.fixture_independent_id(1) and id=public.fixture_independent_id(60)),'concurrent creation has one identity');
 -- Drain the async completion before reusing the connection.
 perform * from dblink_get_result('waiter') as t(value jsonb);
 select r.command into command from race_inputs r where kind='save';
 perform dblink_exec('winner','begin');
 select value into first from dblink('winner',format('select public.fixture_independent_command(2,%L::jsonb)',command::text)) as t(value jsonb);
 perform dblink_send_query('waiter',format('select public.fixture_independent_command(2,%L::jsonb)',(command||jsonb_build_object('operationId',public.fixture_independent_id(63)))::text));
 waited:=false;
 for i in 1..50 loop
  if exists(select 1 from pg_stat_activity where application_name='p01_waiter' and cardinality(pg_blocking_pids(pid))>0) then waited:=true; exit; end if;
  perform pg_sleep(0.02);
 end loop;
 perform pg_temp.assert(waited,'stale writer waits behind admitted writer');
 perform dblink_exec('winner','commit');
 perform * from dblink_get_result('waiter',false) as t(value jsonb);
 perform pg_temp.assert(strpos(dblink_error_message('waiter'),'Form changed')>0,'queued stale writer rejected after winner commit');
 perform pg_temp.assert(not exists(select 1 from public.organization_form_source_operations where operation_id=public.fixture_independent_id(63)),'stale writer has no receipt');
 perform dblink_disconnect('winner'); perform dblink_disconnect('waiter');
end $$;

select set_config('request.jwt.claim.role','service_role',false);
select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',public.fixture_independent_id(2))::text,false);
select public.organization_form_review_access(public.fixture_independent_id(2),jsonb_build_object('action','grant_reviewer',
 'organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),'email','form3@example.org','role','edit',
 'operationId',public.fixture_independent_id(80),'expectedRevision',1));
insert into race_inputs select 'revoked-replay',jsonb_build_object('action','save_form_source','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
 'operationId',public.fixture_independent_id(81),'expectedRevision',public.fixture_independent_command(3,public.fixture_independent_read())->'revision',
 'content',(public.fixture_independent_create()->'content')||'{"title":"Editor confirmed"}');
select public.fixture_independent_command(3,command) from race_inputs where kind='revoked-replay';
do $$ declare connection text; command jsonb; revocation jsonb; waited boolean; i integer;
begin
 connection:=format('host=%s port=%s dbname=%s user=postgres options=%L',current_setting('unix_socket_directories'),current_setting('port'),current_database(),'-c statement_timeout=5000');
 perform dblink_connect('revoker',connection||' application_name=p01_revoker');
 perform dblink_connect('replayer',connection||' application_name=p01_replayer');
 select r.command into command from race_inputs r where kind='revoked-replay';
 revocation:=jsonb_build_object('action','revoke_reviewer','organizationId',public.fixture_independent_id(1),'formId',public.fixture_independent_id(10),
  'memberId',public.fixture_independent_id(3),'operationId',public.fixture_independent_id(82),'expectedRevision',2);
 perform dblink_exec('revoker','begin');
 perform * from dblink('revoker',format('select public.organization_form_review_access(public.fixture_independent_id(2),%L::jsonb)',revocation::text)) as t(value jsonb);
 perform dblink_send_query('replayer',format('select public.fixture_independent_command(3,%L::jsonb)',command::text));
 waited:=false;
 for i in 1..50 loop
  if exists(select 1 from pg_stat_activity where application_name='p01_replayer' and cardinality(pg_blocking_pids(pid))>0) then waited:=true; exit; end if;
  perform pg_sleep(0.02);
 end loop;
 perform pg_temp.assert(waited,'replay waits behind actual grant revocation');
 perform dblink_exec('revoker','commit');
 perform * from dblink_get_result('replayer',false) as t(value jsonb);
 perform pg_temp.assert(strpos(dblink_error_message('replayer'),'Form editing access required')>0,'revoked actor cannot recover old receipt');
 perform pg_temp.assert((select count(*)=1 from public.organization_form_source_operations where operation_id=public.fixture_independent_id(81)),'confirmed pre-revocation receipt preserved');
 perform dblink_disconnect('revoker'); perform dblink_disconnect('replayer');
end $$;
select 'independent form assertions and three concurrent-session races passed' as result;
