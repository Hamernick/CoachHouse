import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { expect, it, vi } from "vitest"
import { createClosureDatabaseHarness, databaseUrl } from "./organization-closure-database-helpers"
import { runDataViewCommand } from "@/features/workspace-data-views/server/actions"

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: () => client }))
vi.mock("@/features/workspace-data-views/server/response-source", () => ({ runResponseDataView: vi.fn() }))
vi.mock("@/features/workspace-data-views/server/sheet-source", () => ({ runSheetDataView: vi.fn() }))

const { query, hold } = createClosureDatabaseHarness(spawn)
const org = "10000000-0000-4000-8000-000000000001"
const project = "10000000-0000-4000-8000-000000001401"
const quote = (value: unknown) => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb"
let loseAcknowledgement = false

// Every RPC opens a fresh database session. Only the HTTP transport and login
// are controlled; the parser, server action, SQL authorization and writes run.
const client = {
  auth: { getUser: async () => ({ data: { user: { id: org } }, error: null }) },
  rpc(name: string, args: { p_command: unknown }) {
    if (!["workspace_worksheet_merge", "workspace_worksheet_append", "workspace_workbook_new_sheet", "workspace_workbook", "workspace_data_view_command", "workspace_budget_grid"].includes(name)) throw Error("Unexpected RPC")
    return { abortSignal: async () => {
      const result = await query(`\\set VERBOSITY verbose\nset role authenticated; set request.jwt.claim.sub='${org}'; select public.${name}(${quote(args.p_command)});`)
      if (result.code) return { data: null, error: { code: /ERROR:\s+([A-Z0-9]{5}):/.exec(result.stderr)?.[1], message: result.stderr } }
      if (loseAcknowledgement && (name === "workspace_workbook_new_sheet" || name === "workspace_worksheet_append" || name === "workspace_worksheet_merge")) {
        loseAcknowledgement = false
        throw Error("Acknowledgement lost after commit")
      }
      return { data: JSON.parse(result.stdout), error: null }
    } }
  },
}
async function sql(statement: string) {
  const result = await query(statement)
  expect(result.code, result.stderr).toBe(0)
  return result.stdout.trim()
}

it.skipIf(!databaseUrl)("adds Fall records as one restricted tab with stable row, sheet and request identities", async () => {
  const viewId = randomUUID(), newViewId = randomUUID(), requestId = randomUUID(), folder = randomUUID()
  const active = { organizationId: org, viewId, canvasId: "default" }
  const old = await runDataViewCommand({ ...active, action: "create_view", requestId: randomUUID(), name: "Original",
    source: { kind: "new_table", columns: [{ key: "existing", label: "Existing", type: "text", options: [], writable: true }],
      rows: [{ existing: "Kept" }], provenance: { kind: "new", filename: null, rowCount: 1 }, audienceConfirmed: true } })
  expect(old).toMatchObject({ ok: true, data: { viewId } })
  const destinationTableId = await sql(`select table_id from public.organization_data_views where id='${viewId}'`)
  const before = await runDataViewCommand({ ...active, action: "read", budgetGrid: true })
  // Use the canonical owner, project and default canvas from the native authority fixture.
  await sql(`insert into public.project_asset_folder_libraries(project_id) values('${project}') on conflict do nothing;
    insert into public.project_asset_folders(project_id,id,name,position,audience,created_by) values('${project}','${folder}','Fall CSV ${folder}',0,'restricted','${org}');
    insert into public.workspace_source_audiences(org_id,canvas_id) values('${org}','default') on conflict do nothing;
    insert into public.project_folder_workspace_grants(project_id,folder_id,org_id,canvas_id,capability) values('${project}','${folder}','${org}','default','edit');
    set role authenticated; set request.jwt.claim.sub='${org}';
    select public.native_table_access('${org}','${destinationTableId}',0,${quote([{ columnKey: null, projectId: project, folderId: folder }])});`)
  const csv = 'Event ID,Name,Email,City,Kind,Organization,Phone\n0007,Rae Lin,rae@example.org,Chicago,Lead,"North, Inc.",\n0008,Jules Park,jules@example.org,Chicago,Lead,West Hall,\n0009,Morgan Lee,morgan@example.org,Detroit,Lead,Bridge,'
  const command = { ...active, action: "workbook_new_sheet", newViewId, destinationTableId, requestId, name: "Fall",
    filename: "fall-event.csv", csv, accessRevision: 1, audienceConfirmed: true }
  expect(await runDataViewCommand({ ...command, csv: 'A,B\n"unfinished' })).toMatchObject({ ok: false, code: "invalid" })
  expect(await runDataViewCommand({ ...command, accessRevision: 0 })).toMatchObject({ ok: false, code: "conflict" })
  expect(await sql(`select workbook_id is null from public.organization_data_views where id='${viewId}'`)).toBe("t")
  const release = await hold(`select pg_advisory_xact_lock(hashtextextended('${org}${viewId}',2))`)
  try {
    expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: "conflict" })
  } finally { await release() }
  loseAcknowledgement = true
  expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: "unavailable" })
  expect(await runDataViewCommand(command)).toEqual({ ok: true, data: { viewId: newViewId, workbookId: viewId, revision: 1 } })
  expect(await runDataViewCommand({ ...command, name: "Changed" })).toMatchObject({ ok: false, code: "conflict" })
  expect(await runDataViewCommand({ ...active, action: "workbook_tabs" })).toEqual({ ok: true, data: [
    { viewId, name: "Original" }, { viewId: newViewId, name: "Fall" },
  ] })
  expect(await runDataViewCommand({ ...active, action: "read", budgetGrid: true })).toEqual(before)
  const imported = await runDataViewCommand({ ...active, viewId: newViewId, action: "read", budgetGrid: true })
  expect(imported).toMatchObject({ ok: true, data: { view: { id: newViewId }, total: 3, provenance: { filename: "fall-event.csv", rowCount: 3 } } })
  const cells = await sql(`select json_agg(r.values order by r.grid_position) from public.organization_data_rows r
    join public.organization_data_views v on r.table_id=v.table_id where v.id='${newViewId}'`)
  expect(JSON.parse(cells)).toEqual([
    { column_1: "0007", column_2: "Rae Lin", column_3: "rae@example.org", column_4: "Chicago", column_5: "Lead", column_6: "North, Inc.", column_7: "" },
    { column_1: "0008", column_2: "Jules Park", column_3: "jules@example.org", column_4: "Chicago", column_5: "Lead", column_6: "West Hall", column_7: "" },
    { column_1: "0009", column_2: "Morgan Lee", column_3: "morgan@example.org", column_4: "Detroit", column_5: "Lead", column_6: "Bridge", column_7: "" },
  ])
  expect(await sql(`select count(*) from public.organization_data_view_receipts where org_id='${org}' and result->>'viewId'='${newViewId}'`)).toBe("1")
  await sql(`set role authenticated; set request.jwt.claim.sub='${org}'; select public.native_table_access('${org}','${destinationTableId}',1,
    ${quote([{ columnKey: "existing", projectId: project, folderId: folder }])});`)
  expect(await runDataViewCommand({ ...command, requestId: randomUUID(), newViewId: randomUUID(), accessRevision: 2 }))
    .toMatchObject({ ok: false, reason: "field_audience_mapping_required" })
  expect(await sql(`select count(*) from public.organization_data_views where workbook_id='${viewId}'`)).toBe("2")
  const third = randomUUID()
  const secondTable = await sql(`select table_id from public.organization_data_views where id='${newViewId}'`)
  expect(await runDataViewCommand({ ...command, viewId: newViewId, destinationTableId: secondTable,
    requestId: randomUUID(), newViewId: third, name: "Follow up", csv: "Name\nEllis" }))
    .toEqual({ ok: true, data: { viewId: third, workbookId: viewId, revision: 1 } })
  expect(await runDataViewCommand({ ...active, viewId: newViewId, action: "workbook_tabs" })).toMatchObject({
    ok: true, data: [{ viewId }, { viewId: newViewId }, { viewId: third }],
  })
  await sql(`delete from public.project_folder_workspace_grants where project_id='${project}' and folder_id='${folder}'`)
  expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: "denied" })
  expect(await runDataViewCommand({ ...active, viewId: newViewId, action: "read", budgetGrid: true })).toMatchObject({ ok: false, code: "denied" })
})

it.skipIf(!databaseUrl)("appends mapped CSV records in order with atomic rollback, field checks and one stable receipt", async () => {
  const viewId=randomUUID(), requestId=randomUUID(), folder=randomUUID()
  const active={ organizationId:org, viewId, canvasId:"default" }
  const columns=[
    { key:"event", label:"Event ID", type:"text", writable:true, options:[] },
    { key:"organization", label:"Organization", type:"text", writable:true, options:[] },
    { key:"score", label:"Score", type:"number", writable:true, options:[] },
  ]
  expect(await runDataViewCommand({ ...active, action:"create_view", requestId:randomUUID(), name:"Fall",
    source:{ kind:"new_table", columns, rows:[{ event:"kept", organization:"Original", score:5 }],
      audienceConfirmed:true, provenance:{ kind:"new", filename:null, rowCount:1 } } })).toMatchObject({ok:true})
  const table=await sql(`select table_id from public.organization_data_views where id='${viewId}'`)
  const original=await sql(`select jsonb_build_array(id,revision,values) from public.organization_data_rows where table_id='${table}'`)
  const command={ ...active, action:"workbook_append_rows", destinationTableId:table, requestId, filename:"fall-event.csv",
    viewRevision:1, accessRevision:0, audienceConfirmed:true,
    csv:'Name,Organization,Event ID,Score\nSkip this private name,"North, Inc.",0007,4\nSkip second,West Hall,0008,12',
    mapping:[{sourceKey:"column_1",destinationKey:null},{sourceKey:"column_2",destinationKey:"organization"},
      {sourceKey:"column_3",destinationKey:"event"},{sourceKey:"column_4",destinationKey:"score"}] }
  const count=()=>sql(`select count(*) from public.organization_data_rows where table_id='${table}'`)
  expect(await runDataViewCommand({...command, viewRevision:2})).toMatchObject({ok:false,code:"conflict"})
  expect(await runDataViewCommand({...command, csv:command.csv.replace("0008,12","0008,not numeric")})).toMatchObject({ok:false,code:"invalid"})
  expect(await count()).toBe("1")
  const release=await hold(`select id from public.organization_data_tables where id='${table}' for update`)
  try { expect(await runDataViewCommand(command)).toMatchObject({ok:false,code:"conflict"}) }
  finally { await release() }
  loseAcknowledgement=true
  expect(await runDataViewCommand(command)).toMatchObject({ok:false,code:"unavailable"})
  const first=await runDataViewCommand(command)
  expect(first).toMatchObject({ok:true,data:{viewId,tableId:table,workbookId:viewId,requestId,rows:[
    {sourceRecord:1,rowId:expect.any(String)},{sourceRecord:2,rowId:expect.any(String)}]}})
  expect(await runDataViewCommand(command)).toEqual(first)
  expect(await runDataViewCommand({...command,csv:command.csv.replace("West Hall","Changed")})).toMatchObject({ok:false,code:"conflict"})
  const rows=JSON.parse(await sql(`select json_agg(jsonb_build_array(id,values,grid_position) order by grid_position)
    from public.organization_data_rows where table_id='${table}' and grid_position is not null`))
  expect(first).toMatchObject({data:{rows:rows.map(([rowId]:string[],i:number)=>({rowId,sourceRecord:i+1}))}})
  expect(rows.map((r:unknown[])=>r.slice(1))).toEqual([
    [{event:"0007",organization:"North, Inc.",score:4},2],[{event:"0008",organization:"West Hall",score:12},3]])
  expect(await sql(`select jsonb_build_array(id,revision,values) from public.organization_data_rows where table_id='${table}' and grid_position is null`)).toBe(original)
  expect(await sql(`select count(*) from public.organization_data_view_receipts where org_id='${org}' and request_id='${requestId}'
    and not(command ? 'rows') and command::text not like '%Skip this private name%'`)).toBe("1")
  await sql(`insert into public.project_asset_folder_libraries(project_id) values('${project}') on conflict do nothing;
    insert into public.project_asset_folders(project_id,id,name,position,audience,created_by) values('${project}','${folder}','Append ${folder}',0,'restricted','${org}');
    set role authenticated; set request.jwt.claim.sub='${org}'; select public.native_table_access('${org}','${table}',0,
    ${quote([{columnKey:"organization",projectId:project,folderId:folder}])});`)
  expect(await runDataViewCommand(command)).toMatchObject({ok:false,code:"denied"})
  expect(await runDataViewCommand({...command,requestId:randomUUID(),accessRevision:1})).toMatchObject({ok:false,code:"denied"})
  expect(await count()).toBe("3")
})

it.skipIf(!databaseUrl)("merges only reviewed matches and fields, reconciles a lost acknowledgement and rejects stale candidates", async () => {
  const viewId=randomUUID(),requestId=randomUUID(),folder=randomUUID()
  const active={organizationId:org,viewId,canvasId:"default"}
  const columns=["event","name","company","private"].map(key=>({key,label:key,type:"text",options:[],writable:true}))
  expect(await runDataViewCommand({...active,action:"create_view",requestId:randomUUID(),name:"Merge events",
    source:{kind:"new_table",columns,rows:[{event:"0007",name:"Rae",company:"North, Inc.",private:"Hidden original"},
      {event:"0007",name:"Different person",company:"Other",private:"Private second"}],audienceConfirmed:true,
      provenance:{kind:"new",filename:null,rowCount:2}}})).toMatchObject({ok:true})
  const table=await sql(`select table_id from public.organization_data_views where id='${viewId}'`)
  await sql(`insert into public.project_asset_folder_libraries(project_id) values('${project}') on conflict do nothing;
    insert into public.project_asset_folders(project_id,id,name,position,audience,created_by) values('${project}','${folder}','Merge ${folder}',0,'restricted','${org}');
    set role authenticated; set request.jwt.claim.sub='${org}'; select public.native_table_access('${org}','${table}',0,
    ${quote([{columnKey:"private",projectId:project,folderId:folder}])});`)
  const command={...active,action:"workbook_merge_preview",requestId,destinationTableId:table,viewRevision:1,accessRevision:1,
    mergeKey:"event",filename:"follow-up.csv",audienceConfirmed:true,
    csv:'ID,Name,Company\n0007,Rae Lin,North Inc\n0015,Ellis Ray,East Hall\n0015,Second Ellis,East Hall\n,No ID,Missing',
    mapping:[{sourceKey:"column_1",destinationKey:"event"},{sourceKey:"column_2",destinationKey:"name"},
      {sourceKey:"column_3",destinationKey:"company"}]}
  type Preview={ previewToken:string; rows:{matches:{rowId:string;revision:number;current:{name:string}}[]}[] }
  const preview=async()=>{
    const result=await runDataViewCommand(command)
    expect(result).toMatchObject({ok:true,data:{rows:[{status:"matched",matches:[expect.anything(),expect.anything()]},
      {status:"unmatched",sameKeyRecords:2},{status:"unmatched",sameKeyRecords:2},{status:"missing_key"}]}})
    if(!result.ok) throw Error(result.error)
    expect(JSON.stringify(result.data)).not.toContain("Hidden original")
    return result.data as Preview
  }
  const initial=await preview()
  const rae=initial.rows[0].matches.find(row=>row.current.name==="Rae")!
  const apply=(p:Preview)=>({...command,action:"workbook_merge_rows",previewToken:p.previewToken,decisions:[
    {sourceRecord:1,action:"update",rowId:rae.rowId,rowRevision:p.rows[0].matches.find(row=>row.rowId===rae.rowId)!.revision,columns:["name"]},
    {sourceRecord:2,action:"insert"},{sourceRecord:3,action:"skip"},{sourceRecord:4,action:"skip"}]})
  expect(await sql(`select count(*) from public.organization_data_view_receipts where request_id='${requestId}'`)).toBe("0")
  expect(await runDataViewCommand({...active,action:"edit_cell",requestId:randomUUID(),rowId:rae.rowId,revision:String(rae.revision),
    column:"company",value:"North Cooperative"})).toMatchObject({ok:true})
  expect(await runDataViewCommand(apply(initial))).toMatchObject({ok:false,code:"conflict"})
  const current=await preview()
  const chosen=apply(current)
  expect(await runDataViewCommand({...chosen,decisions:chosen.decisions.map(d=>d.sourceRecord===3?{sourceRecord:3,action:"insert"}:d)}))
    .toMatchObject({ok:false,code:"invalid"})
  expect(await sql(`select count(*) from public.organization_data_rows where table_id='${table}'`)).toBe("2")
  loseAcknowledgement=true
  expect(await runDataViewCommand(chosen)).toMatchObject({ok:false,code:"unavailable"})
  const saved=await runDataViewCommand(chosen)
  expect(saved).toMatchObject({ok:true,data:{rows:[{sourceRecord:1,action:"update",rowId:rae.rowId},
    {sourceRecord:2,action:"insert",rowId:expect.any(String)},{sourceRecord:3,action:"skip",rowId:null},{sourceRecord:4,action:"skip",rowId:null}]}})
  expect(await runDataViewCommand(chosen)).toEqual(saved)
  expect(JSON.parse(await sql(`select values from public.organization_data_rows where id='${rae.rowId}'`)))
    .toEqual({event:"0007",name:"Rae Lin",company:"North Cooperative",private:"Hidden original"})
  expect(await sql(`select count(*) from public.organization_data_rows where table_id='${table}'`)).toBe("3")
  expect(await sql(`select count(*) from public.organization_data_view_receipts where request_id='${requestId}' and not command?'rows'`)).toBe("1")
  await sql(`set role authenticated; set request.jwt.claim.sub='${org}'; select public.native_table_access('${org}','${table}',1,
    ${quote([{columnKey:"company",projectId:project,folderId:folder}])});`)
  expect(await runDataViewCommand(chosen)).toMatchObject({ok:false, code:"denied"})
  expect(await runDataViewCommand({...command,accessRevision:2})).toMatchObject({ok:false,code:"denied"})
})
