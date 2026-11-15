/** Real-role native composition/races. Explicit marked private cluster only.
 * Bootstrap companion fixture, then run companion rollback SQL once separately.
 * This proof retains its synthetic sources/placements and never touches M1a.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
const arg = name => process.argv[process.argv.indexOf(name) + 1]
assert(process.argv.includes('--cluster-file') && process.argv.includes('--receipt'))
const c=JSON.parse(fs.readFileSync(arg('--cluster-file'),'utf8'))
assert.equal(c.database,'workspace_sharing_fixture_p01_note_placements_20261115')
assert.equal(c.marker,'p01-note-placements-20261115')
assert.equal(c.data,`${c.cluster}/data`);assert.equal(c.socket,`${c.cluster}/socket`)
assert.equal(fs.readFileSync(`${c.data}/postmaster.pid`,'utf8').split('\n')[0],String(c.pid))
const receipt=arg('--receipt');fs.writeFileSync(receipt,JSON.stringify({status:'running',database:c.database}),{flag:'wx',mode:0o600})
const args=['-XqAt','-h',c.socket,'-p',String(c.port),'-U','postgres','-d',c.database,'-v','ON_ERROR_STOP=1']
const env={PATH:'/usr/bin:/bin',LANG:'C',PGCONNECT_TIMEOUT:'3',PGOPTIONS:'-c statement_timeout=15000 -c coach_house.workspace_sharing_fixture=isolated-test-only'}
const q=sql=>execFileSync(`${c.bin}/psql`,args,{input:sql,encoding:'utf8',env,stdio:['pipe','pipe','pipe']}).trim()
const lit=v=>`'${String(v).replaceAll("'","''")}'`,json=v=>`${lit(JSON.stringify(v))}::jsonb`,uuid=v=>`${lit(v)}::uuid`
const identity=JSON.parse(q("select jsonb_build_object('db',current_database(),'data',current_setting('data_directory'),'marker',current_setting('coach_house.fixture'),'address',inet_server_addr());"))
assert.deepEqual(identity,{db:c.database,data:c.data,marker:c.marker,address:null})
const id=n=>`e0300000-0000-4000-8000-${String(n).padStart(12,'0')}`,org=id(1)
const prefix=(actor=org)=>`begin;set local timezone='UTC';set local role service_role;set local request.jwt.claim.role='service_role';set local request.headers=${lit(JSON.stringify({'x-coach-house-actor-id':actor}))};`
const call=(fn,command,actor=org)=>JSON.parse(q(prefix(actor)+`select public.${fn}(${uuid(actor)},${json(command)});commit;`))
const source=cmd=>call('organization_note_source_command',{organizationId:org,...cmd})
const form=cmd=>call('organization_form_source_command',{organizationId:org,...cmd})
const note=cmd=>call('organization_note_placement_command',{schemaVersion:1,organizationId:org,canvasId:null,...cmd})
const read=(actor=org)=>JSON.parse(q(prefix(actor)+`select public.read_workspace_canvas_projection(${uuid(org)},${uuid(actor)})->'state';commit;`))
const raw=()=>JSON.parse(q(`select jsonb_build_object('state',state,'updatedAt',updated_at) from public.organization_workspace_boards where org_id=${uuid(org)};`))
const commitSQL=(before,next,visible)=>`select public.commit_workspace_board(${uuid(org)},${uuid(org)},${lit(before.updatedAt)}::timestamptz,${json(before.state)},${json(next)},${json(visible)});`
const checks=[];const check=(name,ok)=>{assert(ok,name);checks.push(name)}
const failure=(name,fn)=>{let error;try{fn()}catch(e){error=e}check(name,Boolean(error));return error}
// Holding and competing sessions have distinct real service-role backends.
async function hold(sql,compete){
 const child=spawn(`${c.bin}/psql`,args,{env,stdio:['pipe','pipe','pipe']});let output='',errors='';let readyResolve,readyReject
 const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject})
 child.stdout.on('data',chunk=>{output+=chunk;if(output.includes('LOCK_READY'))readyResolve()});child.stderr.on('data',chunk=>{errors+=chunk})
 const done=new Promise((resolve,reject)=>child.on('close',code=>code===0?resolve():reject(new Error(errors))))
 child.on('error',readyReject);child.on('close',code=>{if(!output.includes('LOCK_READY'))readyReject(new Error(errors||String(code)))})
 child.stdin.end(prefix()+sql+"select 'LOCK_READY';select pg_sleep(1);commit;")
 await ready;let result;try{result=compete()}finally{await done}return result
}
try{
 const noteId=source({action:'create',operationId:randomUUID(),body:{content:'Placement race note\nNever in graph',html:'<p>Never in graph</p>'}}).source.noteId
 const current=()=>source({action:'read',noteId})
 const placementId=randomUUID(),formId=randomUUID(),formPlacement=randomUUID(),legacyId=randomUUID(),edgeId=randomUUID()
 const layout={position:{x:0,y:0},positionMode:'manual',locked:false,size:'medium'}
 const at=new Date().toISOString();const legacy={id:legacyId,workspaceId:org,type:'activity',title:'Legacy neighbor',description:'',status:'backlog',revision:0,position:{x:50,y:50},positionMode:'manual',locked:false,createdAt:at,updatedAt:at,data:{template:'task',steps:[]}}
 q(`update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph,particles}',${json([legacy])}) where org_id=${uuid(org)};`)
 form({schemaVersion:1,action:'create_form_source',formId,operationId:randomUUID(),content:{title:'Shared-clock form',description:'',definition:{questions:[{id:randomUUID(),type:'text',label:'Name',required:true}]}}})
 const formRead=()=>form({action:'read_form_source',formId})
 form({schemaVersion:1,action:'place_form_source',formId,placementId:formPlacement,canvasId:null,operationId:randomUUID(),expectedSourceRevision:formRead().revision,layout})
 const add={action:'place_note_source',noteId,placementId,operationId:randomUUID(),expectedSourceRevision:current().revision,layout}
 note(add)
 let visible=read();check('same canvas has note,form and legacy',visible.particleGraph.particles.length===3)
 const get=(state,target)=>state.particleGraph.particles.find(p=>p.id===target)
 const originalForm=get(visible,formPlacement),originalLegacy=get(visible,legacyId)
 const beforeEdge=raw();const withEdge=structuredClone(visible);withEdge.particleGraph.connections=[{id:edgeId,source:legacyId,target:placementId,relationship:'related_resource',sourceHandle:'out',targetHandle:'in',revision:0}]
 check('ordinary graph commit accepts current canonical nodes',q(prefix()+commitSQL(beforeEdge,withEdge,visible)+'commit;')==='t')
 visible=read();check('note connection survives form then note projection',visible.particleGraph.connections.some(e=>e.id===edgeId))
 const beforeMove=visible.particleGraph.revision
 note({action:'save_note_placement',noteId,placementId,operationId:randomUUID(),expectedPlacementRevision:0,layout:{...layout,position:{x:20,y:30}}})
 visible=read();check('note move advances shared absolute clock',visible.particleGraph.revision>beforeMove)
 check('note move preserves form and legacy',JSON.stringify(get(visible,formPlacement))===JSON.stringify(originalForm)&&JSON.stringify(get(visible,legacyId))===JSON.stringify(originalLegacy))
 const beforeForm=visible.particleGraph.revision,noteBeforeForm=get(visible,placementId),f=formRead()
 form({action:'save_form_source',formId,operationId:randomUUID(),expectedRevision:f.revision,content:{title:'Changed form',description:f.description,definition:f.definition}})
 visible=read();check('form source edit advances same clock and preserves note',visible.particleGraph.revision>beforeForm&&JSON.stringify(get(visible,placementId))===JSON.stringify(noteBeforeForm))
 const beforeRace=raw(),raceProjection=read(),saved=current()
 await hold(`select public.organization_note_source_command(${uuid(org)},${json({action:'save',organizationId:org,noteId,operationId:randomUUID(),expectedRevision:saved.revision,body:{content:'Race title\nStill private'}})});`,()=>failure('concurrent note source update fences stale graph writer',()=>q(prefix()+commitSQL(beforeRace,raceProjection,raceProjection)+'commit;')))
 check('stale graph CAS rejected after source race',q(prefix()+commitSQL(beforeRace,raceProjection,raceProjection)+'commit;')==='f')
 // Opposite family: a form update also invalidates the same graph projection.
 const beforeFormRace=raw(),formProjection=read(),oldForm=formRead()
 await hold(`select public.organization_form_source_command(${uuid(org)},${json({action:'save_form_source',organizationId:org,formId,operationId:randomUUID(),expectedRevision:oldForm.revision,content:{title:'Form race title',description:oldForm.description,definition:oldForm.definition}})});`,()=>failure('concurrent form source update fences shared graph writer',()=>q(prefix()+commitSQL(beforeFormRace,formProjection,formProjection)+'commit;')))
 check('stale cross-family graph CAS rejected',q(prefix()+commitSQL(beforeFormRace,formProjection,formProjection)+'commit;')==='f')
 // Exact operation contenders cannot duplicate placements.
 const otherId=randomUUID(),other={schemaVersion:1,organizationId:org,canvasId:null,action:'place_note_source',noteId,placementId:otherId,operationId:randomUUID(),expectedSourceRevision:current().revision,layout}
 await hold(`select public.organization_note_placement_command(${uuid(org)},${json(other)});`,()=>failure('concurrent identical placement cannot double-apply',()=>call('organization_note_placement_command',other)))
 const replay=call('organization_note_placement_command',other);check('post-race exact replay confirms one placement',replay.placementId===otherId&&Number(q(`select count(*) from public.organization_note_placements where org_id=${uuid(org)} and id=${uuid(otherId)};`))===1)
 // Actor still has canvas membership but loses the note source's supported role.
 q(`update public.organization_memberships set role='coach' where org_id=${uuid(org)} and member_id=${uuid(id(4))};`)
 const hidden=read(id(4));check('source revocation hides note title/reference and edge',!JSON.stringify(hidden).includes(noteId)&&!JSON.stringify(hidden).includes('Race title')&&!hidden.particleGraph.connections.some(e=>e.id===edgeId))
 const beforeUnlink=current(),unlink={action:'unplace_note_source',noteId,placementId,operationId:randomUUID(),expectedPlacementRevision:1}
 note(unlink);visible=read();check('unlink preserves source accepted work',JSON.stringify(current())===JSON.stringify(beforeUnlink))
 check('unlink preserves form and legacy and removes only selected note',!get(visible,placementId)&&get(visible,otherId)&&get(visible,formPlacement)&&get(visible,legacyId))
 check('unlink replay confirms removed placement',note(unlink).removed===true)
 const rows=JSON.parse(q(`select jsonb_build_object('placements',(select count(*) from public.organization_note_placements where org_id=${uuid(org)}),'receipts',(select count(*) from public.organization_note_placement_operations where org_id=${uuid(org)}),'rpc',md5(prosrc)) from pg_proc where oid='public.organization_note_placement_command(uuid,jsonb)'::regprocedure;`))
 fs.writeFileSync(receipt,JSON.stringify({status:'passed',database:c.database,checks,rows,retained:{noteId,placementId,otherId,formId,formPlacement,legacyId},providerCalls:0,realRoles:true,limits:'Synthetic local native proof; no browser/provider/production claim.'},null,2)+'\n')
 console.log(JSON.stringify({status:'passed',checks:checks.length,receiptSha256:createHash('sha256').update(fs.readFileSync(receipt)).digest('hex')}))
}catch(error){fs.writeFileSync(receipt,JSON.stringify({status:'failed_preserve_fixture',checks,error:String(error),stderr:error.stderr?.toString()},null,2));throw error}
