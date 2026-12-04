import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join } from "node:path"

export function verifyDocumentLibraryFolders({ postgresDirectory, port, socketDirectory }) {
  const args = ["-XqAt", "-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"]
  function sql(query) {
    const result = spawnSync(join(postgresDirectory, "psql"), args, { input: query, encoding: "utf8" })
    if (result.status !== 0) throw new Error(result.stderr)
    return result.stdout.trim()
  }
  const id = n => "55000000-0000-4000-8000-" + String(n).padStart(12, "0")
  const [owner, editor, viewer, outsider, canvas, folder] = [1,2,3,4,5,6].map(id)
  const identity = actor => `set role service_role;set request.headers='{"x-coach-house-actor-id":"${actor}"}';`
  const call = (actor, command, workspace = canvas) => JSON.parse(sql(identity(actor) +
    `select document_library_folder_command('${owner}','${workspace}','${actor}','${JSON.stringify(command)}');`))
  sql(readFileSync("supabase/migrations/20261126130000_document_library_folders.sql","utf8"))
  sql(readFileSync("supabase/migrations/20261126140000_document_library_subfolders.sql","utf8"))
  sql(readFileSync("supabase/migrations/20261126150000_document_library_roadmap_moves.sql","utf8"))
  sql(readFileSync("supabase/migrations/20261126160000_document_library_upload_slots.sql","utf8"))
  sql(readFileSync("supabase/migrations/20261126190000_document_library_menu_actions.sql","utf8"))
  sql(`insert into profiles(id,role) values ('${owner}','member'),('${editor}','member'),('${viewer}','member'),('${outsider}','member');
    insert into organizations(user_id) values('${owner}');
    insert into organization_memberships(org_id,member_id,role) values('${owner}','${editor}','staff'),('${owner}','${viewer}','board'),('${owner}','${outsider}','admin');
    insert into organization_workspace_boards values('${owner}','{"workspaceCatalog":{"version":1,"entries":[{"id":"${canvas}","name":"Board","state":{}}]}}');`)
  const audience = (revision, members) => sql(identity(owner) +
    `select set_workspace_source_audience('${owner}','${canvas}','${owner}',${revision},'${JSON.stringify(members)}');`)
  const members = [{memberId: editor, capability:"edit"}, {memberId: viewer, capability:"view"}]
  audience(0, members)
  sql(`update workspace_source_audiences set canvas_private=true where org_id='${owner}';`)
  const create = {action:"create",name:"Board minutes",folderId:folder}
  const list = {action:"list"}
  const add = {action:"add",folderId:folder,items:["policy:minutes"]}
  assert.equal(call(editor,create),true)
  assert.equal(call(editor,create),true)
  assert.equal(call(editor,add),true)
  assert.equal(call(editor,add),true)
  const visible = call(viewer,list)
  assert.equal(visible.canEdit,false)
  assert.deepEqual(visible.folders,[{id:folder,parentId:null,name:create.name,revision:2,items:add.items}])
  assert.deepEqual(call(owner,list,"default").folders,[])
  assert.throws(() => call(outsider,list),/access required/)
  assert.throws(() => call(viewer,add),/editing access required/)
  assert.throws(() => call(editor,{action:"delete",folderId:folder,revision:2}),/management access required/)
  assert.throws(() => call(owner,{action:"delete",folderId:folder,revision:1}),/Folder changed/)
  assert.throws(() => sql("set role authenticated;select * from document_library_folder_items"),/permission denied/)
  assert.throws(() => sql(identity(outsider) + `select document_library_folder_command('${owner}','${canvas}','${owner}','{"action":"list"}');`),/access required/)
  assert.equal(call(owner,{action:"rename",folderId:folder,name:"Minutes",revision:2}),true)
  audience(1, members.slice(0,1))
  assert.throws(() => call(viewer,list),/access required/)
  assert.equal(call(editor,{...add,action:"remove"}),true)
  const favorite = {action:"favorite", item:"folder:" + folder, enabled:true}
  call(editor, favorite)
  assert.deepEqual(call(editor,list).favorites,[favorite.item])
  assert.deepEqual(call(owner,list).favorites,[])
  const renameFile = {action:"rename_file",item:"policy:minutes",name:"Agenda",previous:null}
  call(editor,renameFile)
  assert.equal(call(owner,list).aliases["policy:minutes"],"Agenda")
  assert.throws(() => call(owner,{...renameFile,name:"Stale"}),/File name changed/)
  const child = { ...create, action:"create_subfolder", folderId:id(7), parentId:folder }
  assert.equal(call(editor,child),true)
  assert.equal(call(editor,child),true)
  assert.equal(call(owner,list).folders.find(f => f.id === child.folderId).parentId,folder)
  assert.throws(() => call(editor,{...child,folderId:id(8)}),/unique|duplicate/)
  const moveFolder = {action:"move_folder", folderId:child.folderId, parentId:null, revision:1}
  assert.throws(() => call(editor,moveFolder),/management access required/)
  assert.throws(() => call(owner,{...moveFolder,folderId:folder,revision:4,parentId:child.folderId}),/Folder cycle/)
  call(owner,moveFolder)
  assert.throws(() => call(owner,{...moveFolder,parentId:folder}),/Folder changed/)
  call(owner,{...moveFolder,parentId:folder,revision:2})
  assert.throws(() => call(owner,{...child,folderId:id(8)},"default"),/Parent unavailable/)
  assert.throws(() => call(owner,{action:"delete",folderId:folder,revision:4}),/foreign key/)
  assert.equal(call(owner,{action:"delete",folderId:child.folderId,revision:3}),true)
  assert.equal(call(owner,{action:"delete",folderId:folder,revision:4}),true)
  assert.deepEqual(call(editor,list).folders,[])
  const seededList = {action:"list", roadmapDefaults:["roadmap:budget","roadmap:custom"]}
  const budget = "roadmap:budget"
  call(editor,create)
  call(editor,{action:"add",folderId:folder,items:[budget,"policy:minutes"]})
  audience(2,members)
  const defaults = call(viewer,seededList)
  const starter = defaults.folders.find(f => f.name === "Strategic Roadmap")
  assert.deepEqual(starter.items,[budget,"roadmap:custom"])
  assert.deepEqual(defaults.folders.find(f => f.id === folder).items,["policy:minutes"])
  const move = {action:"move",folderId:null,item:budget,fromFolderIds:[starter.id]}
  assert.throws(() => call(viewer,move),/editing access required/)
  assert.equal(call(editor,move),true)
  assert.equal(call(editor,move),true)
  assert.deepEqual(call(viewer,seededList).folders.find(f => f.id===starter.id).items,["roadmap:custom"])
  assert.throws(() => call(editor,{...move,folderId:folder}),/location changed/)
  assert.equal(call(editor,{...move,folderId:folder,fromFolderIds:[]}),true)
  assert.throws(() => call(editor,{...move,folderId:folder,fromFolderIds:[]},"default"),/unavailable/)
  assert.equal(call(owner,seededList,"default").folders.length,1)
  const cert = "upload:good-standing-certificate", bylaws = "upload:bylaws"
  call(editor, {action:"add",folderId:folder,items:[bylaws]})
  const checklist = {...seededList, roadmapDefaults:[...seededList.roadmapDefaults,cert,bylaws]}
  const withSlots = call(viewer,checklist)
  assert.equal(withSlots.roadmapFolderId,starter.id)
  assert.ok(withSlots.folders.find(f=>f.id===starter.id).items.includes(cert))
  assert.ok(!withSlots.folders.find(f=>f.id===starter.id).items.includes(bylaws))
  assert.ok(withSlots.folders.find(f=>f.id===folder).items.includes(bylaws))
  call(editor,{action:"move",item:cert,folderId:null,fromFolderIds:[starter.id]})
  assert.ok(!call(editor,checklist).folders.some(f=>f.items.includes(cert)))
  const receipt = call(editor,seededList).folders.find(f => f.id===starter.id)
  call(owner,{action:"delete",folderId:starter.id,revision:receipt.revision})
  assert.deepEqual(call(editor,seededList).folders.map(f => f.name),[create.name])

}
