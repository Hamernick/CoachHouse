/** Actual graph engine + PostgreSQL proof. Bootstrap the companion marked fixture
 * first. Explicit owned cluster JSON and optional immutable dependency root only;
 * never consumes DATABASE_URL, Supabase credentials, a shared database or provider.
 * node ...test.mjs --cluster-file .tmp/p01-form/cluster.json --module-root <repo>
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (key) => process.argv[process.argv.indexOf(key) + 1]
assert(process.argv.includes('--cluster-file'), 'Explicit private cluster identity required')
const cluster = JSON.parse(fs.readFileSync(path.resolve(arg('--cluster-file')), 'utf8'))
assert.match(cluster.cluster, /^\/private\/tmp\/ch-p01-form-[a-zA-Z0-9_-]+$/)
assert.equal(cluster.data, `${cluster.cluster}/data`)
assert.equal(cluster.socket, `${cluster.cluster}/socket`)
assert.match(cluster.database, /^workspace_sharing_fixture_[a-zA-Z0-9_]+$/)
assert.equal(Number(fs.readFileSync(`${cluster.data}/postmaster.pid`, 'utf8').split('\n')[0]), cluster.pid)
const psql = path.join(cluster.bin, 'psql')
const pgargs = ['-XqAt', '-h', cluster.socket, '-p', String(cluster.port), '-U', 'postgres', '-d', cluster.database, '-v', 'ON_ERROR_STOP=1']
const env = { ...process.env, PGOPTIONS: '-c statement_timeout=20000 -c coach_house.workspace_sharing_fixture=isolated-test-only' }
const query = (sql) => execFileSync(psql, pgargs, { input: sql, encoding: 'utf8', env, stdio: ['pipe','pipe','pipe'], maxBuffer: 8 * 1024 * 1024 }).trim()
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`
const json = (value) => `${literal(JSON.stringify(value))}::jsonb`
const identity = JSON.parse(query("select jsonb_build_object('data',current_setting('data_directory'),'db',current_database(),'address',inet_server_addr(),'marker',current_setting('coach_house.workspace_sharing_fixture'),'version',version());"))
assert.equal(identity.data, cluster.data)
assert.equal(identity.db, cluster.database)
assert.equal(identity.address, null)
assert.equal(identity.marker, 'isolated-test-only')
assert.equal(query("select to_regclass('public.fixture_form_projection_proof') is not null;"), 't', 'Run companion SQL tests first')
const dependencyRoot = process.argv.includes('--module-root') ? path.resolve(arg('--module-root')) : root
const dependencyRequire = createRequire(fs.realpathSync(path.join(dependencyRoot, 'node_modules/vite/package.json')))
const output = path.join(root, '.tmp/p01-form/engine-proof')
fs.mkdirSync(output, { recursive: true })
const bundle = dependencyRequire('esbuild').buildSync({
  stdin: { contents: 'export {readParticleGraph,emptyParticleGraph} from "./src/features/workspace-particles/lib/graph-validation"; export {applyParticleBatch} from "./src/features/workspace-particles/lib/graph-operations";', resolveDir: root },
  bundle: true, platform: 'node', format: 'cjs', outfile: path.join(output, 'engine.cjs'),
  alias: { '@': path.join(root, 'src'), zod: path.join(dependencyRoot, 'node_modules/zod'), 'server-only': path.join(dependencyRoot, 'node_modules/server-only/empty.js') }, nodePaths: [path.join(dependencyRoot, 'node_modules')], loader: { '.css': 'empty' }, metafile: true,
})
const require = createRequire(import.meta.url)
const { readParticleGraph, emptyParticleGraph, applyParticleBatch } = require(path.join(output, 'engine.cjs'))
const hashes = Object.fromEntries(Object.keys(bundle.metafile.inputs).filter(name => name !== '<stdin>' && !name.includes('node_modules')).map(name => [name, createHash('sha256').update(fs.readFileSync(path.resolve(root, name))).digest('hex')]))
const checks = []
const check = (name, condition) => { assert(condition, name); checks.push(name) }
check('service role cannot select private versions', query("select has_table_privilege('service_role','public.organization_form_versions','SELECT');") === 'f')
check('service role may execute canonical source RPC', query("select has_function_privilege('service_role','public.organization_form_source_command(uuid,jsonb)','EXECUTE');") === 't')
for (const row of JSON.parse(query("select jsonb_agg(jsonb_build_object('name',name,'graph',graph)) from public.fixture_form_projection_proof;"))) {
  check(`SQL projection parses: ${row.name}`, readParticleGraph(row.graph,row.graph.workspaceId).ok)
}
const actorSql = (actor, sql) => query(`begin; set local request.jwt.claim.role='service_role'; set local request.headers=${literal(JSON.stringify({ 'x-coach-house-actor-id': actor }))}; ${sql} commit;`)
const actorJson = (actor, expression, ownerEvidence = false) => JSON.parse(actorSql(actor, `${ownerEvidence ? '' : 'set local role service_role;'} select to_jsonb(${expression});`))
const org = randomUUID(), creator = randomUUID(), hiddenActor = randomUUID(), sourceEditor = randomUUID(), canvas = randomUUID(), form = randomUUID(), placement = randomUUID(), privatePlacement = randomUUID(), neighborId = randomUUID(), edgeId = randomUUID()
const id = (value) => `${literal(value)}::uuid`
const command = (actor, value) => actorJson(actor, `public.organization_form_source_command(${id(actor)},${json({ organizationId: org, formId: form, ...value })})`)
const readSource = (actor = creator) => command(actor, { action: 'read_form_source' })
// Owner reads are independent evidence/CAS setup only. Commands and commits run
// with actual service_role SQL privileges as well as actor-bound request headers.
const read = (actor = creator) => actorJson(actor, `jsonb_build_object('stored',(select state from public.organization_workspace_boards where org_id=${id(org)}),'updatedAt',(select updated_at from public.organization_workspace_boards where org_id=${id(org)}),'visible',public.read_workspace_canvas_projection(${id(org)},${id(actor)})->'state')`, true)
const graph = (state) => { const result = readParticleGraph(state.particleGraph, org); assert(result.ok, JSON.stringify(result)); return result.value }
const commit = (before, nextGraph, actor = creator) => actorJson(actor, `public.commit_workspace_board(${id(org)},${id(actor)},${literal(before.updatedAt)}::timestamptz,${json(before.stored)},${json({ ...before.stored, particleGraph: nextGraph })},${json(before.visible)})`)
const expectFailure = (name, message, callback) => { let failure; try { callback() } catch (error) { failure = error } check(name, failure && String(failure.stderr).includes(message)) }
query(`insert into auth.users(id,email,email_confirmed_at) values ${[org,creator,hiddenActor,sourceEditor].map(value=>`(${id(value)},${literal(`${value}@example.invalid`)},now())`).join(',')};
 insert into public.profiles(id) values ${[org,creator,hiddenActor,sourceEditor].map(value=>`(${id(value)})`).join(',')};
 insert into public.organizations(user_id,profile,public_slug,updated_at) values(${id(org)},'{}',${literal(`form-${org}`)},now());
 insert into public.organization_memberships(org_id,member_id,role) values ${[creator,hiddenActor,sourceEditor].map(value=>`(${id(org)},${id(value)},'staff')`).join(',')};`)
const now = '2026-11-13T00:00:00.000Z'
const neighbor = { id: neighborId, workspaceId: org, type: 'activity', title: 'Ordinary task', description: '', revision: 100, status: 'backlog', position: { x: 0, y: 100 }, positionMode: 'manual', locked: false, createdAt: now, updatedAt: now, data: { template: 'task', steps: [] } }
const initialGraph = { ...emptyParticleGraph(org), revision: 100, particles: [neighbor] }
const state = { privateNeighbor: 'preserve', particleGraph: initialGraph, workspaceCatalog: { version: 1, defaultName: 'Home', entries: [{ id: canvas, name: 'Private', state: { particleGraph: emptyParticleGraph(org) } }] } }
actorSql(creator, `insert into public.organization_workspace_boards(org_id,state,updated_by) values(${id(org)},${json(state)},${id(creator)});`)
const content = { title: 'Engine proof form', description: '', definition: { questions: [{ id: randomUUID(), type: 'text', label: 'Name', required: true }] } }
command(creator, { schemaVersion: 1, action: 'create_form_source', operationId: randomUUID(), content })
const layout = { position: { x: 0, y: 0 }, positionMode: 'manual', locked: false, size: 'medium' }
const place = (placementId, canvasId = null) => command(creator, { schemaVersion: 1, action: 'place_form_source', operationId: randomUUID(), placementId, canvasId, expectedSourceRevision: readSource().revision, layout })
place(placement); place(privatePlacement, canvas)
query(`insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values(${id(org)},${literal(canvas)},true);
 insert into public.workspace_source_audience_members(org_id,canvas_id,member_id,membership_created_at,capability) select org_id,${literal(canvas)},member_id,created_at,'manage' from public.organization_memberships where org_id=${id(org)} and member_id=${id(creator)};
 insert into public.organization_form_reviewers(org_id,form_id,member_id,manager_revision,granted_by,role) values(${id(org)},${id(form)},${id(sourceEditor)},1,${id(creator)},'edit');`)
const addEdgeBefore = read()
const withEdge = { ...graph(addEdgeBefore.visible), connections: [{ id: edgeId, source: neighborId, target: placement, relationship: 'related_resource', sourceHandle: 'out', targetHandle: 'in', revision: 100 }] }
check('connected form graph commit', commit(addEdgeBefore, withEdge))
const beforeSourceEdit = read(), previousSource = readSource(sourceEditor)
const edit = { action: 'save_form_source', operationId: randomUUID(), expectedRevision: previousSource.revision, content: { ...content, title: 'Source editor update' } }
command(sourceEditor, edit)
const afterSourceEdit = read()
check('source edit advances absolute canvas freshness above raw100', graph(afterSourceEdit.visible).revision > graph(beforeSourceEdit.visible).revision)
check('source-only edit preserves raw board bytes', JSON.stringify(afterSourceEdit.stored) === JSON.stringify(beforeSourceEdit.stored))
check('source-only editor cannot see private canvas', !read(sourceEditor).visible.workspaceCatalog.entries.some(item=>item.id===canvas))
const retrySourceClock = graph(afterSourceEdit.visible).revision
command(sourceEditor, edit)
check('source exact retry does not advance clock', graph(read().visible).revision === retrySourceClock)
check('stale projected CAS rejects despite unchanged raw state', !commit(beforeSourceEdit, { ...graph(beforeSourceEdit.visible), revision: graph(beforeSourceEdit.visible).revision + 1 }))
const beforeWrite = read(), current = graph(beforeWrite.visible)
const batch = { id: randomUUID(), workspaceId: org, baseRevision: current.revision, requireExactRevision: true, operations: [{ kind: 'put_particle', particle: { ...current.particles.find(item=>item.id===neighborId), title: 'Edited task' }, expectedRevision: 100 }] }
const result = await applyParticleBatch(current, batch, now)
assert(result.ok, JSON.stringify(result))
check('actual engine ordinary edit persists', commit(beforeWrite, result.value.graph))
const saved = read(), savedGraph = graph(saved.visible)
check('graph revision persists without translation', savedGraph.revision === result.value.graph.revision && saved.stored.particleGraph.revision === result.value.graph.revision)
check('ordinary edit preserves form and connected edge', savedGraph.particles.some(item=>item.id===placement) && savedGraph.connections.some(item=>item.id===edgeId))
check('canonical form body never reinserted', !saved.stored.particleGraph.particles.some(item=>item.id===placement))
check('stale raw CAS rejects despite fresh projection', !commit({ ...saved, stored: beforeWrite.stored, updatedAt: beforeWrite.updatedAt }, savedGraph))
check('failed raw CAS leaves board unchanged', JSON.stringify(read().stored)===JSON.stringify(saved.stored))
expectFailure('canonical body edit through board RPC rejected', 'Use the form source or placement command', ()=>commit(saved,{...savedGraph,particles:savedGraph.particles.map(item=>item.id===placement?{...item,title:'Forbidden body'}:item)}))
const replay = await applyParticleBatch(savedGraph, batch, now)
check('actual engine exact lost-reply retry keeps receipt', replay.ok && replay.value.replayed && replay.value.graph.revision===savedGraph.revision)
const undoBatch = { id: randomUUID(), workspaceId: org, baseRevision: savedGraph.revision, requireExactRevision: true, operations: result.value.inverse }
const undo = await applyParticleBatch(savedGraph, undoBatch, now)
assert(undo.ok, JSON.stringify(undo))
check('actual engine undo persists', commit(saved, undo.value.graph))
check('undo restores ordinary task and preserves form edge', graph(read().visible).particles.find(item=>item.id===neighborId).title==='Ordinary task' && graph(read().visible).connections.some(item=>item.id===edgeId))
const hiddenBefore = read(hiddenActor), hiddenGraph = graph(hiddenBefore.visible)
check('ungranted actor sees neither form nor its edge', !hiddenGraph.particles.some(item=>item.id===placement) && !hiddenGraph.connections.some(item=>item.id===edgeId))
const hiddenBatch = { id: randomUUID(), workspaceId: org, baseRevision: hiddenGraph.revision, requireExactRevision: true, operations: [{ kind: 'put_particle', particle: { ...hiddenGraph.particles.find(item=>item.id===neighborId), title: 'Unrelated editor change' }, expectedRevision: hiddenGraph.particles.find(item=>item.id===neighborId).revision }] }
const hiddenWrite = await applyParticleBatch(hiddenGraph, hiddenBatch, now)
assert(hiddenWrite.ok, JSON.stringify(hiddenWrite))
check('ungranted actor ordinary edit persists', commit(hiddenBefore, hiddenWrite.value.graph, hiddenActor))
check('hidden edge preserved in raw state', read().stored.particleGraph.connections.some(item=>item.id===edgeId))
check('hidden source and edge remain undisclosed', !JSON.stringify(read(hiddenActor).visible).includes(form) && !JSON.stringify(read(hiddenActor).visible).includes(edgeId))
const collisionBefore = read(hiddenActor)
expectFailure('hidden edge modification rejected', 'Connection access required', ()=>commit(collisionBefore, { ...graph(collisionBefore.visible), connections: [{ ...withEdge.connections[0], relationship: 'feedback' }] }, hiddenActor))
expectFailure('new connection to guessed invisible placement rejected', 'Connection access required', ()=>commit(collisionBefore, { ...graph(collisionBefore.visible), connections: [{ ...withEdge.connections[0], id: randomUUID() }] }, hiddenActor))
let placementRevision = 0, lastClock = graph(read().visible).revision
for (let index=0; index<4; index++) {
 command(creator, { schemaVersion: 1, action: 'save_form_placement', operationId: randomUUID(), placementId: placement, canvasId: null, expectedPlacementRevision: placementRevision++, layout: { ...layout, position: { x: index+1, y: 0 } } })
 const nextClock=graph(read().visible).revision; check(`move ${index+1} advances graph over raw timeline`, nextClock>lastClock); lastClock=nextClock
}
const remove = { schemaVersion: 1, action: 'unplace_form_source', operationId: randomUUID(), placementId: placement, canvasId: null, expectedPlacementRevision: placementRevision }
command(creator, remove)
const removedClock = graph(read().visible).revision
check('unplace advances freshness and removes projected link', removedClock>lastClock && !graph(read().visible).connections.some(item=>item.id===edgeId))
command(creator, remove)
check('unplace exact retry preserves clock', graph(read().visible).revision===removedClock)
expectFailure('retired placement cannot reincarnate', 'Placement identity retired', ()=>place(placement))
actorSql(creator, `delete from public.organization_workspace_boards where org_id=${id(org)};`)
actorSql(creator, `insert into public.organization_workspace_boards(org_id,state,updated_by) values(${id(org)},${json(state)},${id(creator)});`)
expectFailure('canvas deletion retires backdoor placement reincarnation', 'Placement identity retired', ()=>place(privatePlacement,canvas))
const proof = { node: process.version, identity, organizationId: org, checks, sourceHashes: hashes }
fs.writeFileSync(path.join(output,'result.json'), JSON.stringify(proof,null,2)+'\n')
console.log(JSON.stringify({ passed: checks.length, organizationId: org, evidence: path.join(output,'result.json') }))
