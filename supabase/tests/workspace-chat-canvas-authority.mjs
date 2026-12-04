import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'

// Actual chat RPC bodies and canvas authority. Minimal AI rows and a counted
// recovery stub isolate access/lifecycle behavior; this is not ledger proof.
export async function verifyWorkspaceChatCanvasAuthority({ postgresDirectory, port, socketDirectory }) {
  const args=['-XqAt','-h',socketDirectory,'-p',port,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1']
  const run=query=>spawnSync(join(postgresDirectory,'psql'),args,{input:query,encoding:'utf8'})
  const sql=query=>{const result=run(query);assert.equal(result.status,0,result.stderr);return result.stdout.trim()}
  const denied=(query,pattern=/Chat unavailable|Verified chat actor|permission denied/)=>{
    const result=run(query);assert.notEqual(result.status,0,query);assert.match(result.stderr,pattern)
  }
  const file=name=>readFileSync(`supabase/migrations/${name}.sql`,'utf8')
  const id=n=>`99200000-0000-4000-8000-${String(n).padStart(12,'0')}`
  const owner=id(1),editor=id(2),outsider=id(3),canvas=id(10),root=id(20),other=id(21),child=id(22),legacy=id(23),defaultRoot=id(24)
  const context=actor=>`set role service_role;set request.headers='{"x-coach-house-actor-id":"${actor}"}';`
  const metering=file('20261022120000_workspace_ai_metering')
  sql(metering.slice(metering.indexOf('create function public.can_use_workspace_ai'),metering.indexOf('create function public.reserve_workspace_ai_run')))
  sql(`create function can_read_workspace_ai(uuid,uuid) returns boolean language sql as $$select public.can_use_workspace_ai($1,$2)$$;
    create table workspace_ai_runs(id uuid primary key,org_id uuid,actor_id uuid,task text,target jsonb,status text,
      prompt text,proposal text,created_at timestamptz default now(),conversation_messages jsonb);
    create table workspace_ai_document_applications(run_id uuid);
    create table fixture_chat_recovery(calls integer);insert into fixture_chat_recovery values(0);
    create function recover_workspace_ai_runs(uuid) returns void language sql as $$update public.fixture_chat_recovery set calls=calls+1$$;`)
  sql(file('20261105180000_workspace_chat_controls'))
  const revisions=file('20261105200000_workspace_chat_plan_revisions')
  sql(revisions.slice(revisions.indexOf('create or replace function public.list_workspace_research_conversation'),revisions.lastIndexOf('commit;')))
  const replies=file('20261105220000_workspace_chat_replies')
  sql(replies.slice(replies.indexOf('create or replace function public.page_workspace_research_conversation'),replies.indexOf('-- Read-only replies never')))
  const research=file('20261030190000_workspace_new_objective_research')
  sql(research.slice(research.indexOf('create or replace function public.list_workspace_research_runs')).replaceAll('public.can_use_workspace_ai(','public.can_read_workspace_ai('))
  const read=file('20261022130000_workspace_ai_document_application')
  sql(read.slice(read.indexOf('create or replace function public.read_workspace_ai_run'),read.indexOf('revoke all on function public.commit_workspace_ai_document')).replaceAll('public.can_use_workspace_ai(','public.can_read_workspace_ai('))
  sql(`revoke all on function read_workspace_ai_run(uuid,uuid,uuid),list_workspace_research_conversation(uuid,uuid,text,uuid) from public,anon,authenticated;
    grant execute on function read_workspace_ai_run(uuid,uuid,uuid),list_workspace_research_conversation(uuid,uuid,text,uuid) to service_role;`)
  sql(file('20261107200000_workspace_chat_canvas_authority'))
  sql(`insert into profiles values('${owner}','member'),('${editor}','member'),('${outsider}','member');
    insert into organizations(user_id) values('${owner}');
    insert into organization_memberships(org_id,member_id,role) values('${owner}','${editor}','staff'),('${owner}','${outsider}','admin');
    insert into organization_workspace_boards values('${owner}','{"workspaceCatalog":{"version":1,"defaultName":"Main","entries":[{"id":"${canvas}","name":"Private","state":{}}]}}');`)
  const audience=(revision,members)=>`${context(owner)}select set_workspace_source_audience('${owner}','${canvas}','${owner}',${revision},'${JSON.stringify(members)}');`
  sql(audience(0,[{memberId:editor,capability:'view'}]))
  sql(`update workspace_source_audiences set canvas_private=true where org_id='${owner}';`)
  const insert=(runId,actor,canvasId=canvas,parent=null,turn=1)=>{
    const target={kind:'particle_research',mode:'new_objective',organizationId:owner,userId:actor,canvasId,
      conversation:{id:parent?root:runId,parentId:parent,turn,draftRevision:0}}
    sql(`insert into workspace_ai_runs(id,org_id,actor_id,task,target,status,prompt,proposal) values
      ('${runId}','${owner}','${actor}','plan','${JSON.stringify(target)}','succeeded','Private prompt','Private proposal');`)
  }
  insert(root,editor);insert(child,editor,canvas,root,2);insert(other,owner);insert(defaultRoot,editor,null)
  insert(legacy,editor);sql(`update workspace_ai_runs set target=target-'canvasId' where id='${legacy}';`)
  const manage=(actor,operation='read',revision=0,title='Renamed',pinned=true,runId=root,scope=canvas)=>
    `${context(actor)}select manage_workspace_research_conversation('${owner}','${actor}',${scope===null?'null':`'${scope}'`},'${runId}','${operation}',${revision},'${title}',${pinned});`
  const list=(actor,scope=canvas)=>`${context(actor)}select list_workspace_research_conversation('${owner}','${actor}',${scope===null?'null':`'${scope}'`},null);`
  const page=actor=>`${context(actor)}select page_workspace_research_conversation('${owner}','${actor}','${canvas}','${root}');`
  const history=actor=>`${context(actor)}select list_workspace_research_runs('${owner}','${actor}',null,'${canvas}',null);`
  const readRun=(actor,runId=root)=>`${context(actor)}select read_workspace_ai_run('${runId}','${owner}','${actor}');`
  const parsed=query=>JSON.parse(sql(query))
  assert.equal(parsed(manage(editor)).revision,0)
  assert.equal(parsed(manage(editor,'rename')).title,'Renamed')
  assert.equal(parsed(manage(editor,'pin',1)).pinned,true)
  denied(manage(editor,'rename',0),/Chat changed/)
  assert.equal(parsed(list(editor))[0].id,child)
  assert.equal(parsed(page(editor)).length,2)
  assert.equal(parsed(history(editor)).length,2)
  assert.equal(parsed(readRun(editor)).prompt,'Private prompt')
  assert.equal(parsed(list(editor,null))[0].id,defaultRoot)
  assert.equal(parsed(manage(owner,'read',0,'',false,other)).revision,0)
  const recents = (actor, cursor) => {
    const before = cursor ? `${cursor.pinned},'${cursor.createdAt}','${cursor.id}'` : 'null,null,null'
    return `${context(actor)}select page_workspace_recent_chats('${owner}','${actor}','${canvas}',${before});`
  }
  sql(`update workspace_ai_runs set conversation_messages=jsonb_build_array(
    jsonb_build_object('id',id::text||':user','role','user',
      'parts',jsonb_build_array(jsonb_build_object('type','text','text',prompt)))) where id='${root}';`)
  const storedHistory = () => parsed(`select jsonb_build_object(
    'runs',(select jsonb_agg(to_jsonb(r) order by id) from workspace_ai_runs r),
    'chats',(select jsonb_agg(to_jsonb(c) order by root_id) from workspace_research_chats c));`)
  // Use the new reader's UTC format for an exact comparison, including microseconds.
  const beforeMigration = {
    history: storedHistory(), recent: parsed(`set timezone='UTC';${list(editor)}`),
    turns: parsed(page(editor)), run: parsed(readRun(editor)),
  }
  assert.equal(beforeMigration.run.conversation_messages[0].id, `${root}:user`)
  denied(list(outsider))
  denied(manage(owner))

  sql(file('20261123090000_workspace_recent_chat_pages'))
  assert.deepEqual(storedHistory(), beforeMigration.history, 'Paging migration preserves existing run and chat rows')
  assert.deepEqual(parsed(recents(editor)), beforeMigration.recent)
  assert.deepEqual(parsed(page(editor)), beforeMigration.turns)
  assert.deepEqual(parsed(readRun(editor)), beforeMigration.run)
  denied(recents(outsider))
  denied(manage(owner))
  console.log('[workspace-recent-chats] Migrating existing chats preserved their rows, IDs, transcript and private access.')

  const extraRoots = Array.from({ length: 15 }, (_, i) => id(100 + i))
  for (const chatId of extraRoots) insert(chatId, editor)
  // Equal timestamps must paginate deterministically by run UUID. The older
  // pinned chat stays first and the deleted root never consumes a page slot.
  sql(`update workspace_ai_runs set created_at='2026-11-23T15:00:00.123456Z' where id in (${extraRoots.map(chatId => `'${chatId}'`).join(',')});`)
  sql(manage(editor, 'delete', 0, '', false, extraRoots[0]))
  const first = parsed(recents(editor))
  assert.equal(first.length, 13, '12 visible entries plus a lookahead')
  assert.equal(first[0].id, child)
  assert.equal(first[0].customTitle, 'Renamed')
  const visible = first.slice(0, 12)
  const older = parsed(recents(editor, visible.at(-1)))
  assert.deepEqual([...visible, ...older].map(entry => entry.id), [child, ...extraRoots.slice(1).reverse()])
  assert.deepEqual(parsed(recents(editor, older.at(-1))), [])
  assert.deepEqual(parsed(recents(owner)).map(entry => entry.id), [other])
  assert.deepEqual(parsed(recents(owner, visible.at(-1))).filter(entry => entry.id !== other), [])
  denied(recents(outsider))
  denied(`set role authenticated;select page_workspace_recent_chats('${owner}','${editor}','${canvas}',null,null,null);`)
  denied(`${context(outsider)}select page_workspace_recent_chats('${owner}','${editor}','${canvas}',null,null,null);`)
  denied(`${context(editor)}select page_workspace_recent_chats('${owner}','${editor}','${canvas}',true,null,null);`, /Invalid chat cursor/)
  for (const chatId of extraRoots.slice(1)) sql(manage(editor, 'delete', 0, '', false, chatId))
  console.log('[workspace-recent-chats] Pinned/latest order, microsecond cursor ties, complete private pages, renamed and deleted roots, verified actor and canvas denials passed.')
  // This fixture supplies an open organization. The canvas, conversation,
  // authenticated actor and RPC privilege checks are the production functions.
  sql(`insert into auth.users(id) values('${owner}') on conflict do nothing;`)
  const supplyOpenOrganization = sql("select to_regprocedure('public.guard_uploaded_document_organization(uuid)') is null") === "t"
  if (supplyOpenOrganization)
    sql("create function public.guard_uploaded_document_organization(uuid) returns void language plpgsql as $$begin return; end$$;")
  sql(file('20261123070000_private_chat_attachments'))
  sql(file('20261203170000_private_chat_attachment_extraction'))
  const attachment=(actor,thread,existing,fileValue,reference,selectedCanvas=canvas,sourceHash=null)=> {
    const arg=value=>value ? `'${JSON.stringify(value)}'::jsonb` : "null"
    return `${context(actor)}select public.private_chat_attachment('${owner}','${actor}','${selectedCanvas}','${thread}',${existing},${arg(fileValue)},${arg(reference)}${sourceHash ? ",'"+sourceHash+"'" : ""});`
  }
  const fileValue={name:'agenda.md',content:'Opening question'}, draftChat=id(25)
  const upload=attachment(owner,draftChat,false,fileValue,null)
  const receipt=parsed(upload)
  assert.deepEqual(parsed(upload),receipt)
  assert.deepEqual(parsed(attachment(owner,draftChat,false,null,receipt.reference)),fileValue)
  assert.deepEqual(parsed(attachment(owner,other,true,fileValue,null)).name,fileValue.name)
  denied(attachment(owner,other,true,null,receipt.reference),/no rows/)
  denied(attachment(editor,draftChat,false,null,receipt.reference))
  denied(attachment(owner,root,true,fileValue,null))
  denied(attachment(owner,id(99),true,fileValue,null))
  denied(attachment(owner,draftChat,false,null,{...receipt.reference,revision:id(99)}),/no rows/)
  const doc={name:'agenda.docx',content:'Extracted agenda text'}
  const saveDoc=(hash)=>attachment(owner,draftChat,false,doc,null,canvas,hash)
  const firstDoc=parsed(saveDoc('a'.repeat(64))), secondDoc=parsed(saveDoc('b'.repeat(64)))
  assert.deepEqual(parsed(saveDoc('a'.repeat(64))),firstDoc)
  assert.notDeepEqual(firstDoc.reference,secondDoc.reference)
  assert.deepEqual(parsed(attachment(owner,draftChat,false,null,secondDoc.reference)),doc)
  denied(saveDoc(null),/Invalid file source/)
  denied(saveDoc('invalid'),/Invalid file source/)
  denied(attachment(owner,other,true,null,firstDoc.reference),/no rows/)
  denied(attachment(owner,draftChat,false,null,{...firstDoc.reference,revision:secondDoc.reference.revision}),/no rows/)
  denied(attachment(editor,draftChat,false,null,firstDoc.reference))
  console.log('[private-chat-documents] Byte-identical retry, changed source bytes, exact private actor/chat/revision, and legacy reads passed.')
  denied("set role authenticated;select content from public.workspace_chat_attachments;",/permission denied/)
  if (supplyOpenOrganization) sql("drop function public.guard_uploaded_document_organization(uuid)")
  console.log('[private-chat-attachments] Full text, immutable retry, actor/chat/revision scope and direct read denial passed.')
  denied(manage(owner),/Chat unavailable/,'Owner cannot read another actor\'s personal chat')
  denied(readRun(editor,legacy))
  const recoveryBefore=sql('select calls from fixture_chat_recovery')
  denied(`${context(outsider)}select read_workspace_ai_run('${root}','${owner}','${editor}');`)
  denied(`${context(outsider)}select manage_workspace_research_conversation('${owner}','${editor}','${canvas}','${root}','read');`)
  denied(`set role authenticated;select list_workspace_research_conversation('${owner}','${editor}','${canvas}',null);`)
  denied(`${context(editor)}select assert_workspace_chat_canvas('${owner}','${editor}','${canvas}');`)
  for(const query of [list(outsider),history(outsider),page(outsider),manage(outsider)])denied(query)
  assert.equal(sql('select calls from fixture_chat_recovery'),recoveryBefore,'Denied readers do not trigger recovery')
  sql(audience(1,[]))
  for(const query of [recents(editor, visible.at(-1)),manage(editor),manage(editor,'rename',2),manage(editor,'pin',2),manage(editor,'delete',2),list(editor),page(editor),history(editor),readRun(editor)])denied(query)
  assert.equal(sql(`select revision from workspace_research_chats where root_id='${root}'`),'2')
  assert.equal(sql('select calls from fixture_chat_recovery'),recoveryBefore)
  // Missing/deleted canvases keep retained private authority; no inherited reset.
  sql(`${context(owner)}update organization_workspace_boards set state='{}' where org_id='${owner}';`)
  denied(readRun(editor));assert.equal(parsed(readRun(owner,other)).prompt,'Private prompt')
  sql(`${context(owner)}update organization_workspace_boards set state='{"workspaceCatalog":{"version":1,"defaultName":"Main","entries":[{"id":"${canvas}","name":"Private","state":{}}]}}' where org_id='${owner}';`)
  sql(audience(2,[{memberId:editor,capability:'view'}]))
  sql(`delete from organization_memberships where org_id='${owner}' and member_id='${editor}';
    insert into organization_memberships(org_id,member_id,role) values('${owner}','${editor}','staff');`)
  denied(readRun(editor))
  sql(audience(4,[{memberId:editor,capability:'view'}]))
  // Real race: a revocation owns the org lock before a rename begins.
  let signal;const locked=new Promise(resolve=>{signal=resolve})
  const revoke=new Promise((resolve,reject)=>{
    const child=spawn(join(postgresDirectory,'psql'),args);let out='',err=''
    child.stdout.on('data',data=>{out+=data;if(out.includes('locked'))signal()});child.stderr.on('data',data=>{err+=data})
    child.on('error',reject);child.on('close',code=>code===0?resolve():reject(new Error(err)))
    child.stdin.end(`begin;${audience(5,[])}select 'locked';select pg_sleep(0.3);commit;`)
  })
  await Promise.race([locked,revoke.then(()=>{throw new Error('Missing lock marker')})])
  denied(manage(editor,'rename',2));await revoke
  assert.equal(sql(`select revision from workspace_research_chats where root_id='${root}'`),'2')
  sql(audience(6,[{memberId:editor,capability:'view'}]))
  sql(`update workspace_ai_runs set status='running' where id='${child}';`)
  denied(manage(editor,'delete',2),/Wait for this chat/)
  sql(`update workspace_ai_runs set status='succeeded' where id='${child}';`)
  assert.equal(parsed(manage(editor,'delete',2)).deleted,true)
  assert.deepEqual(parsed(list(editor)),[])
  denied(page(editor),/Chat deleted/)
  assert.match(run(page(editor)).stderr, /DETAIL: +workspace_chat_root_unavailable/)
  const missingRootPage = page(editor).replace(root, id(999))
  assert.match(run(missingRootPage).stderr, /DETAIL: +workspace_chat_root_unavailable/)
  assert.doesNotMatch(run(page(outsider)).stderr, /workspace_chat_root_unavailable/)
  assert.equal(sql(`select count(*) from workspace_ai_runs where id in ('${root}','${child}')`),'2','Metadata delete preserves accounting runs')
  console.log('[workspace-chat-canvas-authority] Personal ownership, View-only metadata, revisions, rename/pin/delete, history, verified actors, revocation, deleted canvas, rejoin, running/deleted lifecycle and revoke-before-rename passed. Minimal run schema; ledger/release proof remains separate.')
}
