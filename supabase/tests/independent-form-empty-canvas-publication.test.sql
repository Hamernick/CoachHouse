\set ON_ERROR_STOP on
-- Run after independent-form-sources-fixture.sql and the independent-form migrations.
begin;
do $$ begin
 if current_setting('coach_house.workspace_sharing_fixture',true) is distinct from 'isolated-test-only'
  or current_database() not like 'workspace_sharing_fixture_%' or inet_server_addr() is not null then
  raise exception 'Marked disposable local form database required';
 end if;
end $$;
create function pg_temp.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed: %',message; end if; end $$;
create function pg_temp.publish_empty_form(input jsonb) returns jsonb language sql as $$
 select public.commit_workspace_page(public.fixture_form_id(4),public.fixture_form_id(1),public.fixture_form_id(1205),
  public.fixture_form_id(1206),repeat('d',64),0,'publish',input->'draft',input->'snapshot',input->'graph',
  '2026-10-16T18:30:00Z','[]',null,public.fixture_form_id(1200),'[]','[]',input->'versions');
$$;
do $$
declare org uuid:=public.fixture_form_id(1); actor uuid:=public.fixture_form_id(4);
 canvas uuid:=public.fixture_form_id(1200); form uuid:=public.fixture_form_id(1201); placement uuid:=public.fixture_form_id(1203);
 source jsonb; graph jsonb; definition jsonb; snapshot jsonb; input jsonb; result jsonb; original_board jsonb;
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',actor)::text,true);
 update public.organization_workspace_boards set state=jsonb_set(state,'{workspaceCatalog}',jsonb_build_object(
  'version',1,'defaultName','Home','entries',jsonb_build_array(jsonb_build_object('id',canvas,'name','Empty form canvas','state','{}'::jsonb)))) where org_id=org;
 select state into original_board from public.organization_workspace_boards where org_id=org;
 definition:=jsonb_build_object('questions',jsonb_build_array(jsonb_build_object('id',public.fixture_form_id(1202),'type','text','label','Name','required',false)));
 source:=public.organization_form_source_command(actor,jsonb_build_object('schemaVersion',1,'action','create_form_source','organizationId',org,
  'formId',form,'operationId',public.fixture_form_id(1210),'content',jsonb_build_object('title','Empty canvas form','description','','definition',definition)));
 perform public.organization_form_source_command(actor,jsonb_build_object('schemaVersion',1,'action','place_form_source','organizationId',org,
  'formId',form,'placementId',placement,'canvasId',canvas,'operationId',public.fixture_form_id(1211),'expectedSourceRevision',source->'revision',
  'layout','{"position":{"x":0,"y":0},"positionMode":"manual","locked":false}'::jsonb));
 select e#>'{state,particleGraph}' into graph from jsonb_array_elements(public.read_workspace_canvas_projection(org,actor)#>'{state,workspaceCatalog,entries}') e where e->>'id'=canvas::text;
 perform pg_temp.assert(jsonb_typeof(graph)='object' and jsonb_array_length(graph->'particles')=1,'one independently projected form');
 perform pg_temp.assert((select state#>'{workspaceCatalog,entries,0,state,particleGraph}' is null from public.organization_workspace_boards where org_id=org),'canonical canvas still has no graph');
 snapshot:=jsonb_build_object('version',1,'brand',jsonb_build_object('name','Community table','organizationSlug','community-table'),'title','First form','description','',
  'items',jsonb_build_array(jsonb_build_object('id',placement,'title','Empty canvas form','description','',
   'content',jsonb_build_object('kind','form','definition',definition,'intakeVersionId',public.fixture_form_id(1204)))));
 input:=jsonb_build_object('graph',graph,'snapshot',snapshot,'draft',jsonb_build_object('title','First form','description','','particleIds',jsonb_build_array(placement)),
  'versions',jsonb_build_array(jsonb_build_object('schemaVersion',1,'id',public.fixture_form_id(1204),'formId',form,'revision',1,'title','Empty canvas form','description','',
   'definition',definition,'sourceBinding',jsonb_build_object('placementId',placement,'formId',form,'sourceRevision',source->'revision'))));
 begin
  perform pg_temp.publish_empty_form(jsonb_set(input,'{graph,revision}','999999'));
  raise exception 'Stale reviewed graph accepted';
 exception when serialization_failure then null; end;
 perform pg_temp.assert(not exists(select 1 from public.organization_workspace_pages where id=public.fixture_form_id(1205)),'stale graph fails atomically');
 result:=pg_temp.publish_empty_form(input);
 perform pg_temp.assert(result#>>'{page,visibility}'='public','first form publishes on an empty canvas');
 perform pg_temp.assert((select form_id=form and source_placement_id=placement from public.organization_form_versions where id=public.fixture_form_id(1204)),'immutable version binds canonical source and placement');
 perform pg_temp.assert((pg_temp.publish_empty_form(input)->>'replayed')::boolean,'exact publication retry returns existing receipt');
 perform pg_temp.assert((select state=original_board from public.organization_workspace_boards where org_id=org),'publication does not backfill or rewrite canonical board');
end $$;
rollback;
