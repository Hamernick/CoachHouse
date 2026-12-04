import assert from 'node:assert/strict'

export function verifyWorkspaceAiSourceContext({sql,migration,org,viewer,project,folder,canvas,identity,readFile}) {
 const file='92000000-0000-4000-8000-000000000001'
 const other='92000000-0000-4000-8000-000000000002'
 // Native-file table prerequisites are controlled; audience functions and
 // canonical binding guards below come from the actual production migration.
 sql(`create table organization_document_files(id uuid primary key,org_id uuid,name text,document_kind text,storage_path text,deleted_at timestamptz);
 alter table organization_document_files enable row level security;`)
 migration('20261106040000_document_file_folder_reads')
 migration('20261107170000_workspace_ai_source_context')
 sql(`insert into organization_document_files values('${file}','${org}','Private',null,'${org}/library/source',null),
 ('${other}','${org}','Shared',null,'${org}/library/shared',null);
 insert into document_file_folder_authorities values('${file}','${project}','${folder}');
 insert into workspace_source_audience_members select '${org}','${canvas}',member_id,created_at,'view'
 from organization_memberships where org_id='${org}' and member_id='${viewer}';`)
 const query=(actor=viewer,scope=canvas,as=actor)=>`${identity(actor)}select filter_workspace_ai_sources('${org}','${scope}','${as}',array['${file}','${other}']::uuid[],array['good','bad','vision']);`
 const read=(...args)=>JSON.parse(sql(query(...args)))
 const shared={fileIds:[other],sectionIds:['vision']}
 const full={fileIds:[file,other],sectionIds:['good','vision']}
 // Exercise the alias projection against this harness's actual core binding,
 // copy lineage and workspace grants. Parent membership is a controlled prerequisite.
 const placementMigration=readFile('supabase/migrations/20261123000000_folder_document_placements.sql')
 sql(placementMigration.slice(placementMigration.indexOf('create function public.project_placement_legacy_file'),
   placementMigration.indexOf('create policy project_folder_placement_source')))
 sql(`alter table organization_projects add column option_settings jsonb default '{}';
 create table project_asset_folder_placements(project_id uuid,file_key text,folder_id uuid);
 create function public.can_read_member_workspace_org(p_org uuid) returns boolean language sql stable
   as $$select public.can_read_workspace_particle_origins(p_org,auth.uid())$$;
 insert into project_asset_folder_placements values('${project}','core:good','${folder}'),('${project}','core:bad','${folder}');`)
 const alias=(actor,key)=>sql(`set fixture.actor='${actor}';set role authenticated;
 select public.can_read_project_document_alias('${project}','${key}');`)
 assert.equal(alias(viewer,'core:good'),'t','Current core grant reveals the actual alias')
 assert.equal(alias(viewer,'core:bad'),'f','Private copy lineage vetoes an otherwise visible alias')
 assert.equal(alias(viewer,'core:vision'),'f','An invented placement is indistinguishable from an inaccessible one')
 assert.equal(alias('91000000-0000-4000-8000-000000000002','core:good'),'f','No source grant reveals no alias')
 assert.equal(sql(`select has_function_privilege('authenticated','project_document_placement_actor_visible(uuid,text,uuid)','execute');`),'f')
 const privatePath=org+'/policies/budget/current'
 sql(`insert into organization_document_files values('92000000-0000-4000-8000-000000000003','${org}','Policy','policy:budget','${privatePath}',null);
 update organizations set profile=jsonb_set(jsonb_set(profile,'{policies}',jsonb_build_array(jsonb_build_object('id','budget','document',jsonb_build_object('path','${privatePath}')))),
   '{documents}',jsonb_build_object('verificationLetter',jsonb_build_object('path','unmatched'))) where user_id='${org}';`)
 assert.equal(sql(`select file_id from project_placement_legacy_file('${org}','policy:budget');`),'92000000-0000-4000-8000-000000000003')
 assert.equal(sql(`select valid from project_placement_legacy_file('${org}','upload:verification-letter');`),'f','Mismatched canonical upload path withholds the slot alias')
 assert.deepEqual(read(),full)
 assert.deepEqual(read(org),full)
 assert.deepEqual(read(viewer,'default'),shared,'Personal folder access is not default-chat context')
 assert.deepEqual(read(org,'default'),shared,'Owner retains source access, not implicit context in every chat')
 assert.equal(sql(`select document_file_folder_actor_can('${file}','${org}','view');`),'t')
 assert.throws(()=>sql(query(viewer,canvas,org)),/Workspace context unavailable/)
 assert.throws(()=>sql(query(viewer,other)),/Workspace context unavailable/)
 for(const role of ['anon','authenticated']) assert.equal(sql(`select has_function_privilege('${role}','filter_workspace_ai_sources(uuid,text,uuid,uuid[],text[])','execute');`),'f')
 for(const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_function_privilege('${role}','workspace_ai_folder_available(uuid,text,uuid,uuid,uuid)','execute');`),'f')
 // Board reads both restricted folders; Communications reads only its own.
 const communications = '92000000-0000-4000-8000-000000000003'
 const communicationsFolder = '92000000-0000-4000-8000-000000000004'
 const communicationsFile = '92000000-0000-4000-8000-000000000005'
 const communicationsSection = 'communications-guide'
 sql(`${identity(org)}update organizations set profile=jsonb_set(profile,'{roadmap,sections}',
 (profile#>'{roadmap,sections}')||jsonb_build_array(jsonb_build_object(
   'id','${communicationsSection}','slug','${communicationsSection}','title','Communications guide',
   'content','<p>Send the workshop brief on Thursday.</p>'))) where user_id='${org}';`)
 sql(`update organization_workspace_boards
 set state=jsonb_set(state,'{workspaceCatalog,entries}',jsonb_build_array(
   jsonb_build_object('id','${canvas}','name','Board'),
   jsonb_build_object('id','${communications}','name','Communications')))
 where org_id='${org}';
 insert into workspace_source_audiences values('${org}','${communications}');
 insert into workspace_source_audience_members select '${org}','${communications}',member_id,created_at,'view'
 from organization_memberships where org_id='${org}' and member_id='${viewer}';
 insert into project_asset_folders values('${project}','${communicationsFolder}','restricted','${org}',null);
 insert into project_folder_workspace_grants values
 ('${project}','${communicationsFolder}','${org}','${canvas}','view'),
 ('${project}','${communicationsFolder}','${org}','${communications}','view');
 insert into organization_document_files values
 ('${communicationsFile}','${org}','Communications brief',null,'${org}/library/communications',null);
 insert into document_file_folder_authorities values('${communicationsFile}','${project}','${communicationsFolder}');
 insert into core_document_folder_authorities values('${org}','${communicationsSection}','${project}','${communicationsFolder}');`)
 const readBothFolders = (actor, workspace) => JSON.parse(sql(`${identity(actor)}
 select filter_workspace_ai_sources('${org}','${workspace}','${actor}',
 array['${file}','${communicationsFile}']::uuid[],array['good','${communicationsSection}']);`))
 const communicationsOnly = {fileIds:[communicationsFile],sectionIds:[communicationsSection]}
 const boardOnly = {fileIds:[file],sectionIds:['good']}
 for (const actor of [viewer, org]) {
  assert.deepEqual(readBothFolders(actor, canvas), {
   fileIds:[file,communicationsFile],sectionIds:[communicationsSection,'good'],
  }, 'Board chat can read both folders')
  assert.deepEqual(readBothFolders(actor, communications), communicationsOnly,
   'Communications chat cannot read Board sources even when the actor can personally read them')
 }
 sql(`delete from project_folder_workspace_grants
 where project_id='${project}' and folder_id='${communicationsFolder}' and canvas_id='${canvas}';`)
 assert.deepEqual(readBothFolders(org, canvas), boardOnly,'Revoking one workspace grant removes only that folder')
 assert.deepEqual(readBothFolders(org, communications), communicationsOnly,'The other workspace grant remains valid')
 sql(`delete from project_folder_workspace_grants where project_id='${project}';`)
 assert.deepEqual(read(),shared,'Revoking workspace eligibility removes both source types despite personal access')
 sql(`insert into project_folder_workspace_grants values('${project}','${folder}','${org}','${canvas}','view');
 delete from workspace_source_audience_members where member_id='${viewer}';`)
 assert.deepEqual(read(),shared,'Personal invitation cannot bypass workspace audience removal')
 assert.deepEqual(read(org),full,'Owner retains membership in explicitly granted context')
 sql(`update project_asset_folders set audience='inherited' where project_id='${project}' and id='${folder}';`)
 assert.deepEqual(read(viewer,'default'),full,'Existing inherited organization sources preserve eligibility')
 sql(`update project_asset_folders set audience='restricted' where project_id='${project}' and id='${folder}';
 delete from organization_memberships where org_id='${org}' and member_id='${viewer}';`)
 assert.throws(()=>sql(query()),/Workspace context unavailable/)
 assert.throws(()=>sql(`${identity(org)}select filter_workspace_ai_sources('${org}','${canvas}','${org}',array_fill('${file}'::uuid,array[501]),'{}');`),/Invalid context source request/)
 assert.throws(()=>sql(`${identity(org)}select filter_workspace_ai_sources('${org}','${canvas}','${org}','{}',array[null]::text[]);`),/Invalid document source request/)
 sql(`delete from organization_workspace_boards where org_id='${org}';`)
 assert.deepEqual(read(org,'default'),shared,'Initial unsaved default canvas keeps inherited sources only')
 assert.throws(()=>sql(query(org,canvas)),/Workspace context unavailable/)
 console.log('Passed: AI context actor AND workspace eligibility, Board/Communications folder grants, owner retention, native/core parity, inherited migration, revocation, stale canvas, spoof/ACL and bounded inputs.')
}
