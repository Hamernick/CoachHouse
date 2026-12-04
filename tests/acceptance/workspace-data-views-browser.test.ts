import { spawn } from "node:child_process"
import path from "node:path"
import type { AddressInfo } from "node:net"
import { readFile, mkdir } from "node:fs/promises"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { chromium, type Browser } from "@playwright/test"
import { createServer, type ViteDevServer } from "vite"
import { dataViewCommandSchema } from "@/features/workspace-data-views/lib/schema"
import { createClosureDatabaseHarness, databaseUrl } from "./organization-closure-database-helpers"
import { exportNativeTableCsv } from "@/features/workspace-data-views/server/table-export"
import type { TableAnalysisSnapshot } from "@/features/workspace-data-views/lib/table-analysis"
import type { DataViewCommand, DataViewPage } from "@/features/workspace-data-views/lib/schema"

const exportSession = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: exportSession.user }, rpc: exportSession.rpc }) }))

const db = createClosureDatabaseHarness(spawn)
const id = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, "0")}`

// Real picker/editor/controller with synthetic auth and domain replies. No DB or provider access.
describe("native saved views controlled browser", () => {
  let server: ViteDevServer, browser: Browser, origin: string
  let commands: DataViewCommand[], rows: DataViewPage["rows"], count: number, denied: boolean, wrongActor: boolean, canEdit: boolean
  let directoryHold: Promise<void> | null, mutationHold: Promise<void> | null
  let releaseDirectory: (() => void) | null, releaseMutation: (() => void) | null
  let receipts: Set<string>
  let created: Map<string, Extract<DataViewCommand, { action: "create_view" }>>, creationHold: Promise<void> | null, releaseCreation: (() => void) | null
  let creationFailure: "returned" | "thrown"
  const config = { columns: ["name", "score"], filter: { column: "name", value: "Ada" }, sort: { column: "score", direction: "desc" as const } }
  beforeEach(() => {
    commands = []; count = 2; denied = false; wrongActor = false; canEdit = true
    directoryHold = null; mutationHold = null; releaseDirectory = null; releaseMutation = null; receipts = new Set()
    created = new Map(); creationHold = null; releaseCreation = null; creationFailure = "returned"
    rows = [{ id: id(4001), revision: "7", values: { name: "Ada current", score: 9 } }]
  })
  beforeAll(async () => {
    await mkdir(".tmp/p04-native/browser", { recursive: true })
    server = await createServer({ configFile: false, root: process.cwd(), cacheDir: path.resolve(".tmp/p04-native/vite-cache"),
      define: { "process.env": "{}" }, optimizeDeps: { entries: ["tests/acceptance/fixtures/workspace-data-views-browser.tsx"] },
      resolve: { alias: { "@": path.resolve("src") } }, esbuild: { jsx: "automatic" },
      server: { host: "127.0.0.1", port: 0, watch: null }, plugins: [{ name: "native-directory-controlled", enforce: "pre", transform(_code, module) {
        if (module.endsWith("/lib/supabase/client.ts")) return `
          window.fixtureActor='${id(1)}';
          export function createSupabaseBrowserClient(){return {auth:{
            getUser:async()=>({data:{user:window.fixtureActor?{id:window.fixtureActor}:null},error:null}),
            onAuthStateChange(callback){const listener=event=>{window.fixtureActor=event.detail;callback('USER_UPDATED',event.detail?{user:{id:event.detail}}:null)};
              window.addEventListener('fixture-auth',listener);return {data:{subscription:{unsubscribe(){window.removeEventListener('fixture-auth',listener)}}}}}
          }}};`
        if (module.endsWith("/workspace-data-views/source-actions.ts")) return `
          export const runDataViewCommand=async input=>{const result=await(await fetch('/native-command',{method:'POST',headers:{'content-type':'application/json','x-fixture-actor':window.fixtureActor||''},body:JSON.stringify(input)})).json();if(result.fixtureThrow)throw Error('Synthetic transport failure');return result};
          export const exportNativeTableCsv=async()=>({ok:false,code:'unavailable',error:'Outside this fixture.'});`
        if (module.endsWith("/workspace-particles/note-actions.ts")) return `
          export const loadPersonalNote=()=>{throw Error('Notes unavailable in this fixture')};
          export const writePersonalNote=loadPersonalNote;`
        if (module.endsWith("/workspace-particles/note-source-actions.ts")) return `
          export const executeNoteSourceAction=()=>{throw Error('Notes unavailable in this fixture')};`
        if (module.endsWith("/hooks/use-workspace-file-library.ts")) return `
          export const uploaded={id:'fixture-file',name:'Workspace roster.csv',previewPath:'/fixture-download?file=roster',deleted:false};
          export const useWorkspaceFileLibrary=()=>({items:[uploaded],loading:false,failed:false});`
        if (module.endsWith("/fixtures/workspace-data-views-browser.tsx")) return `
          import React from 'react';import {createRoot} from 'react-dom/client';
          import {NativeSavedViews, WorkspaceDataViewPreview} from '@/features/workspace-data-views';
          import {DataViewFileLibraryScopeContext} from '@/features/workspace-data-views/hooks/data-view-canvas-context';
          import {ParticleTablePreview} from '@/features/workspace-particles/components/particle-table-preview';
          import {ParticleLibraryDragProvider} from '@/features/workspace-particles/components/particle-library-drag-provider';
          import {ParticleDocumentLibrarySource} from '@/features/workspace-particles/components/particle-document-library-source';
          import {uploaded} from '@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library';
          import {readLibraryFile} from '@/components/organization/org-profile-card/tabs/documents-tab/components/document-library-download';
          import {WorkspaceEditorStatusProvider} from '@/components/workspace/workspace-editor-status';import '@/app/globals.css';
          function EmptyTable({org}){
            const scope=React.useMemo(()=>({organizationId:org,userId:'${id(1)}'}),[org]);
            return <DataViewFileLibraryScopeContext.Provider value={scope}><ParticleLibraryDragProvider canvas={document.body} workspaceId={org} onPlace={()=>Promise.resolve(false)}>
              <div className="flex flex-wrap gap-5">
                <div style={{width:268,height:170}} aria-label="Data view particle" role="group">
                  <ParticleTablePreview organizationId={org} viewId='${id(5011)}' editable />
                </div>
                <ParticleDocumentLibrarySource disabled={false} document={{fileId:'${id(6001)}',name:uploaded.name,mimeType:'text/csv',size:20}}
                  spreadsheet={{...scope,read:signal=>readLibraryFile(uploaded,scope,signal,1000000)}}>
                  <div data-particle-drag-surface style={{padding:12}}>Workspace roster.csv</div>
                </ParticleDocumentLibrarySource>
              </div>
            </ParticleLibraryDragProvider></DataViewFileLibraryScopeContext.Provider>;
          }
          function Fixture(){const [org,setOrg]=React.useState('${id(10)}'),[hidden,setHidden]=React.useState(false);
            return <WorkspaceEditorStatusProvider><main style={{maxWidth:900,padding:16}}>
              <button onClick={()=>setHidden(!hidden)}>Toggle library</button>
              <button onClick={()=>setOrg('${id(11)}')}>Switch organization</button>
              <button onClick={()=>window.dispatchEvent(new CustomEvent('fixture-auth',{detail:'${id(2)}'}))}>Switch account</button>
              <button onClick={()=>window.dispatchEvent(new CustomEvent('fixture-auth',{detail:null}))}>Sign out</button>
              {new URLSearchParams(window.location.search).has('particle-preview') && <div style={{width:192}} aria-label="Data view particle" role="group">
                <WorkspaceDataViewPreview key={org} organizationId={org} viewId='${id(2001)}'/>
              </div>}
              {new URLSearchParams(window.location.search).has('empty-table') && <EmptyTable key={org} org={org}/>}
              <div hidden={hidden} inert={hidden}><NativeSavedViews organizationId={org}/></div>
            </main></WorkspaceEditorStatusProvider>};createRoot(document.getElementById('root')).render(<Fixture/>);`
      }, configureServer(instance) {
        instance.middlewares.use(async (request, response, next) => {
          if (request.url?.split("?", 1)[0] === "/") { response.setHeader("Content-Type", "text/html"); response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/acceptance/fixtures/workspace-data-views-browser.tsx"></script></body></html>'); return }
          const fixtureUrl = new URL(request.url ?? "/", "http://127.0.0.1")
          if (fixtureUrl.pathname === "/fixture-download") {
            if (fixtureUrl.searchParams.get("organizationId") !== id(10) || fixtureUrl.searchParams.get("expectedUserId") !== id(1)) {
              response.statusCode = 403; response.end(); return
            }
            response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify({ url: "/fixture-spreadsheet" })); return
          }
          if (fixtureUrl.pathname === "/fixture-spreadsheet") {
            response.setHeader("Content-Type", "text/csv"); response.end("Name,Hours\nRobin,12\n"); return
          }
          if (request.url !== "/native-command" || request.method !== "POST") return next()
          let body = ""; for await (const chunk of request) body += chunk
          const command = dataViewCommandSchema.parse(JSON.parse(body)); commands.push(command)
          const actorId = String(request.headers["x-fixture-actor"])
          let result: unknown
          if (command.action === "native_table_views") {
            const views = Array.from({ length: count }, (_, index) => ({ viewId: id(2001 + index), tableId: id(3001),
              name: `Saved ${command.organizationId === id(11) ? "B" : actorId === id(2) ? "account B" : "A"} ${index + 1}`,
              tableName: "Existing people table", viewRevision: 3, source: "table" }))
              .concat([...created.values()].filter(item => item.organizationId === command.organizationId).map(item => ({ viewId: item.viewId, tableId: id(3099), name: item.name, tableName: item.name, viewRevision: 1, source: "table" })))
              .sort((left, right) => left.viewId.localeCompare(right.viewId))
              .filter(view => !command.cursor || view.viewId > command.cursor)
            result = denied ? { ok: false, code: "denied", error: "Access changed." } : { ok: true, data: {
              organizationId: command.organizationId, actorId: wrongActor ? id(99) : actorId,
              views: views.slice(0, 50), nextCursor: views.length > 50 ? views[49].viewId : null } }
            if (directoryHold && command.organizationId === id(10) && actorId === id(1)) await directoryHold
          } else if (command.action === "read") {
            const saved = created.get(command.viewId), native = saved?.source.kind === "new_table" ? saved.source : null
            const existing = Array.from({ length: count }, (_, index) => id(2001 + index)).includes(command.viewId)
            result = { ok: true, data: { view: { id: command.viewId, tableId: id(3001), revision: 3, source: "table", name: "Current saved view", config },
              columns: [{ key: "name", label: "Name", type: "text", options: [], writable: true }, { key: "score", label: "Score", type: "number", options: [], writable: true }],
              rows: rows.filter(row => String(row.values.name).includes("Ada")), total: rows.filter(row => String(row.values.name).includes("Ada")).length,
              page: 0, canEdit, provenance: null } }
            if (!existing) result = { ok: true, data: { view: native && saved ? { id: saved.viewId, tableId: id(3099), revision: 1, source: "table", name: saved.name,
              config: { columns: native.columns.map(column => column.key), filter: null, sort: { column: native.columns[0].key, direction: "asc" } } } : null,
              columns: native?.columns ?? [], rows: native ? rows : [], total: native ? rows.length : 0, page: 0, canEdit, provenance: native?.provenance ?? null } }
            if (denied) result = { ok: false, code: "denied", error: "Access changed." }
          } else if (command.action === "create_view" && command.source.kind === "new_table") {
            if (!canEdit) result = { ok: false, code: "denied", error: "Dataset editing required." }
            else if (created.has(command.viewId) && JSON.stringify(created.get(command.viewId)) !== JSON.stringify(command)) result = { ok: false, code: "conflict", error: "View already exists." }
            else {
              if (!created.has(command.viewId)) {
                created.set(command.viewId, command)
                rows = command.source.rows.map((values, index) => ({ id: id(4101 + index), revision: "1", values }))
              }
              const waiting = creationHold; if (waiting) await waiting
              result = waiting ? creationFailure === "thrown" ? { fixtureThrow: true } : { ok: false, code: "unavailable", error: "Result unknown; retry the same request." } : { ok: true, data: { viewId: command.viewId, revision: 1 } }
            }
          } else if (command.action === "edit_cell") {
            rows = rows.map(row => row.id === command.rowId ? { ...row, revision: "8", values: { ...row.values, [command.column]: command.value } } : row)
            result = { ok: true, data: {} }
          } else if (command.action === "add_row") {
            if (!receipts.has(command.requestId)) { receipts.add(command.requestId); rows.push({ id: id(4099), revision: "1", values: {} }) }
            const waiting = mutationHold
            if (waiting) await waiting
            result = waiting ? { ok: false, code: "unavailable", error: "Result unknown; retry the same request." } : { ok: true, data: {} }
          } else result = { ok: false, code: "invalid", error: "Unexpected operation in existing-view fixture." }
          response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify(result))
        })
      } }],
    })
    await server.listen(); origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
    console.info(`P04 native saved views PID ${process.pid}, origin ${origin}, cwd ${process.cwd()}`)
    browser = await chromium.launch({ headless: true })
  }, 30000)
  afterAll(async () => { releaseDirectory?.(); releaseMutation?.(); releaseCreation?.(); await browser?.close(); await server?.close() })
  async function open(wait = true, query = "") {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.goto(`${origin}/${query}`, { waitUntil: "domcontentloaded" })
    if (wait) await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).waitFor()
    return page
  }
  it.each(["computer drop", "Files drop", "Files picker"] as const)("fills the empty table through %s", async method => {
    const page = await open(false, "?empty-table")
    try {
      const particle = page.getByRole("group", { name: "Data view particle" })
      const target = particle.locator("[aria-label='Table source']")
      const add = particle.getByRole("button", { name: "Add source" })
      await add.waitFor()
      const targetBox = (await target.boundingBox())!, addBox = (await add.boundingBox())!
      expect(Math.abs(addBox.x + addBox.width / 2 - (targetBox.x + targetBox.width / 2))).toBeLessThan(1)
      if (method === "computer drop") {
        await page.setViewportSize({ width: 320, height: 850 })
        await page.screenshot({ path: ".tmp/p04-native/browser/empty-table.png", animations: "disabled" })
        const drop = async (filename: string) => {
          const transfer = await page.evaluateHandle(name => {
            const data = new DataTransfer()
            data.items.add(new File(["Name,Hours\nRobin,12\n"], name))
            return data
          }, filename)
          await target.dispatchEvent("dragover", { dataTransfer: transfer })
          await target.dispatchEvent("drop", { dataTransfer: transfer })
          await transfer.dispose()
        }
        await drop("notes.txt")
        await particle.getByRole("alert").filter({ hasText: "Choose a CSV or XLSX file." }).waitFor()
        await drop("Computer roster.csv")
      } else if (method === "Files picker") {
        await add.press("Enter")
        await page.getByRole("button", { name: "Workspace roster.csv", exact: true }).click()
      } else {
        const handle = page.locator("[data-particle-drag-surface]")
        await handle.click({ trial: true })
        expect(await handle.locator("..").getAttribute("data-draggable")).toBe("true")
        const source = (await handle.boundingBox())!
        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
        await page.mouse.down()
        await page.mouse.move(source.x + source.width / 2 - 12, source.y + source.height / 2)
        await page.locator("[data-particle-library-drag-preview]").waitFor({ timeout: 5000 })
        const dropBox = (await target.boundingBox())!
        await page.mouse.move(dropBox.x + dropBox.width / 2, dropBox.y + dropBox.height / 2, { steps: 12 })
        await target.and(page.locator("[data-library-drag-over]")).waitFor({ timeout: 5000 })
        await page.mouse.up()
      }
      const review = page.getByRole("dialog", { name: "Import table source" })
      await review.getByText("1 rows · 2 columns", { exact: false }).waitFor()
      expect(created.size).toBe(0)
      await review.getByRole("checkbox").check()
      await review.getByRole("button", { name: "Create saved view" }).click()
      await particle.getByRole("cell", { name: "Robin", exact: true }).waitFor()
      expect(created.has(id(5011))).toBe(true)
    } finally {
      await page.close()
    }
  }, 45_000)
  it("renders saved rows in the particle, reflects edits, and clears rows after revocation", async () => {
    rows = [
      { id: id(4001), revision: "7", values: { name: "Ada current", score: 9 } },
      { id: id(4002), revision: "7", values: { name: "Ada next", score: 4 } },
    ]
    const page = await open(false, "?particle-preview")
    try {
      const particle = page.getByRole("group", { name: "Data view particle" })
      const table = particle.getByRole("table", { name: "Current saved view" })
      await table.getByRole("cell", { name: "Ada current", exact: true }).waitFor()
      expect(await table.getByRole("columnheader", { name: /^(Name|Score)$/ }).count()).toBe(2)
      expect(await table.getByRole("row").filter({ hasText: "Ada" }).count()).toBe(2)
      expect(await particle.getByRole("button").count()).toBe(0)
      expect(await table.getByRole("cell", { name: "9", exact: true }).count()).toBe(1)
      await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).click()
      await page.locator('input[aria-label^="Name, row "][title="Ada current"]').click()
      await page.locator('input[aria-label^="Name, row "]:focus').fill("Ada updated")
      await page.keyboard.press("Enter")
      await page.getByRole("button", { name: "All saved tables", exact: true }).click()
      await table.getByRole("cell", { name: "Ada updated", exact: true }).waitFor()
      denied = true
      await page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", {
        detail: { orgId },
      })), id(10))
      await particle.getByRole("status").filter({ hasText: "Data unavailable." }).waitFor()
      expect(await table.count()).toBe(0)
    } finally {
      await page.close()
    }
  }, 45_000)
  it("standalone native creation saves, edits and reopens the same table/view without canvas", async () => {
    const page = await open()
    await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByRole("textbox", { name: "View name", exact: true }).fill("Donations")
    expect(await page.getByRole("combobox", { name: "Source", exact: true }).locator("option").allTextContents()).toEqual(["New workspace table", "Import CSV or Excel…"])
    await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await page.getByRole("alert").filter({ hasText: "confirm the audience" }).waitFor()
    expect(created.size).toBe(0)
    await page.getByRole("checkbox").check()
    await page.setViewportSize({ width: 320, height: 900 }); await page.emulateMedia({ reducedMotion: "reduce" })
    for (const dark of [false, true]) {
      await page.evaluate(value => { document.documentElement.classList.toggle("dark", value); document.documentElement.style.fontSize = "200%" }, dark)
      await page.screenshot({ path: `.tmp/p04-native/browser/create-${dark ? "dark" : "light"}.png`, animations: "disabled" })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = "" }); await page.setViewportSize({ width: 1100, height: 850 })
    await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await page.getByRole("button", { name: "Add row", exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title=""]').click()
    await page.locator('input[aria-label^="Name, row "]:focus').fill("Ada donation")
    await page.keyboard.press("Enter")
    await page.locator('input[aria-label^="Name, row "][title="Ada donation"]').waitFor()
    await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Donations Donations", exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada donation"]').waitFor()
    const creation = [...created.values()][0]
    expect(creation.source).toMatchObject({ kind: "new_table", rows: [], audienceConfirmed: true, provenance: { kind: "new", filename: null, rowCount: 0 } })
    expect(commands.filter(command => command.action === "read").every(command => command.viewId === creation.viewId)).toBe(true)
    expect(commands.filter(command => command.action === "create_view")).toHaveLength(1)
    expect(commands.some(command => command.action === "sources")).toBe(false); await page.close()
  })
  it("imports a CSV copy from standalone tables and ignores a late file after switching to a blank table", async () => {
    const page = await open()
    await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByLabel("Source", { exact: true }).selectOption("import")
    await page.getByLabel("CSV or Excel file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from("Name,City\nAda,Boston\nGrace,Chicago") })
    await page.getByText("2 rows · 2 columns", { exact: false }).waitFor()
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await page.getByRole("button", { name: "Add row", exact: true }).waitFor()
    expect([...created.values()][0].source).toMatchObject({ kind: "new_table", rows: [{ column_1: "Ada", column_2: "Boston" }, { column_1: "Grace", column_2: "Chicago" }], provenance: { kind: "csv_copy", filename: "people.csv", rowCount: 2 } })
    await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByLabel("Source", { exact: true }).selectOption("import")
    await page.evaluate(() => { File.prototype.arrayBuffer = () => new Promise<ArrayBuffer>(resolve => { (window as unknown as { finishFile: () => void }).finishFile = () => resolve(new TextEncoder().encode("Name\nUnexpected").buffer) }) })
    await page.getByLabel("CSV or Excel file").setInputFiles({ name: "late.csv", mimeType: "text/csv", buffer: Buffer.from("Name\nUnexpected") })
    await page.getByLabel("Source", { exact: true }).selectOption("new")
    await page.evaluate(() => (window as unknown as { finishFile: () => void }).finishFile())
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await page.getByRole("button", { name: "Add row", exact: true }).waitFor()
    expect([...created.values()][1].source).toMatchObject({ rows: [], provenance: { kind: "new", filename: null, rowCount: 0 } })
    await page.close()
  })
  it("standalone native creation retains drafts while hidden and cancels explicitly", async () => {
    const page = await open(); await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByRole("textbox", { name: "View name", exact: true }).fill("Unsaved table")
    await page.getByRole("textbox", { name: "Column 1 name", exact: true }).fill("Donor")
    expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isDisabled()).toBe(true)
    await page.getByText("Toggle library", { exact: true }).dispatchEvent("click"); await page.getByText("Toggle library", { exact: true }).dispatchEvent("click")
    expect(await page.getByRole("textbox", { name: "Column 1 name", exact: true }).inputValue()).toBe("Donor")
    await page.getByRole("button", { name: "Cancel new table", exact: true }).click()
    await vi.waitFor(async () => expect(await page.getByRole("button", { name: "New table", exact: true }).evaluate(element => element === document.activeElement)).toBe(true))
    await page.getByRole("button", { name: "New table", exact: true }).click()
    expect(await page.getByRole("textbox", { name: "View name", exact: true }).inputValue()).toBe("My table")
    expect(created.size).toBe(0); await page.close()
  })
  it.each(["returned", "thrown"] as const)("standalone native creation freezes %s unknown drafts and reconciles the exact request", async failure => {
    creationFailure = failure
    creationHold = new Promise(resolve => { releaseCreation = resolve })
    const page = await open(); await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByRole("textbox", { name: "View name", exact: true }).fill("Retry table"); await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await vi.waitFor(() => expect(created.size).toBe(1))
    expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isDisabled()).toBe(true)
    expect(await page.getByRole("button", { name: "Cancel new table", exact: true }).isDisabled()).toBe(true)
    releaseCreation!(); creationHold = null
    await page.getByRole("button", { name: "Retry the same request", exact: true }).waitFor()
    expect(await page.getByRole("textbox", { name: "View name", exact: true }).inputValue()).toBe("Retry table")
    expect(await page.getByRole("textbox", { name: "View name", exact: true }).isDisabled()).toBe(true)
    expect(await page.getByRole("button", { name: "Cancel new table", exact: true }).isDisabled()).toBe(true)
    await page.getByRole("button", { name: "Retry the same request", exact: true }).click()
    await page.getByRole("button", { name: "Add row", exact: true }).waitFor()
    const attempts = commands.filter(command => command.action === "create_view")
    expect(attempts).toHaveLength(2); expect(attempts[1]).toEqual(attempts[0]); expect(created.size).toBe(1)
    await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Retry table Retry table", exact: true }).waitFor(); await page.close()
  })
  it("standalone native creation respects reader authority and fences late replies after account changes", async () => {
    canEdit = false
    const page = await open(); await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByText("An editor can configure this saved view.", { exact: true }).waitFor()
    expect(await page.getByRole("button", { name: "Create saved view", exact: true }).count()).toBe(0)
    canEdit = true; await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    await page.getByRole("button", { name: "New table", exact: true }).click()
    await page.getByRole("textbox", { name: "View name", exact: true }).fill("Private draft")
    creationFailure = "thrown"; creationHold = new Promise(resolve => { releaseCreation = resolve })
    await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Create saved view", exact: true }).click()
    await vi.waitFor(() => expect(created.size).toBe(1))
    const oldReply = page.waitForResponse(response => response.url().endsWith("/native-command") && response.request().postDataJSON().action === "create_view")
    await page.getByText("Switch account", { exact: true }).dispatchEvent("click")
    await page.getByRole("button", { name: "Saved account B 1 Existing people table", exact: true }).waitFor()
    releaseCreation!(); await (await oldReply).finished()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(await page.getByRole("textbox", { name: "View name", exact: true }).count()).toBe(0)
    expect(await page.getByRole("button", { name: "Retry the same request", exact: true }).count()).toBe(0)
    expect(created.size).toBe(1); await page.close()
  })
  it("reopens an orphaned existing view with current rows, saved filter/sort and exact edit identities", async () => {
    const page = await open()
    await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada current"]').click()
    await page.locator('input[aria-label^="Name, row "]:focus').fill("Ada corrected")
    expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isDisabled()).toBe(true)
    expect(await page.getByRole("button", { name: "Refresh saved tables", exact: true, includeHidden: true }).isDisabled()).toBe(true)
    await page.getByText("Toggle library", { exact: true }).dispatchEvent("click")
    await page.getByText("Toggle library", { exact: true }).dispatchEvent("click")
    expect(await page.locator('input[aria-label^="Name, row "]:focus').inputValue()).toBe("Ada corrected")
    await page.keyboard.press("Enter")
    await page.locator('input[aria-label^="Name, row "][title="Ada corrected"]').waitFor()
    await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    const saved = page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true })
    expect(await saved.evaluate(element => element === document.activeElement)).toBe(true)
    await page.keyboard.press("Enter")
    await page.locator('input[aria-label^="Name, row "][title="Ada corrected"]').waitFor()
    const toolbar = page.getByRole("group", { name: "Table toolbar", exact: true })
    expect(await toolbar.getByRole("button", { name: "Columns", exact: true }).count()).toBe(1)
    await toolbar.getByRole("button", { name: "Sort", exact: true }).click()
    expect(await page.getByRole("combobox", { name: "Sort column", exact: true }).inputValue()).toBe("score")
    expect(await page.getByRole("combobox", { name: "Sort direction", exact: true }).inputValue()).toBe("desc")
    await page.keyboard.press("Escape")
    await toolbar.getByRole("button", { name: /^Filter/ }).click()
    expect(await page.getByRole("textbox", { name: "Filter contains", exact: true }).inputValue()).toBe("Ada")
    expect(await page.getByRole("columnheader", { name: "Score", exact: true }).getAttribute("aria-sort")).toBe("descending")
    expect(await page.getByRole("button", { name: /^(View settings|Refresh|Reload source)$/ }).count()).toBe(0)
    expect(await page.getByText("Owners and admins only.", { exact: false }).count()).toBe(0)
    expect(commands.filter(command => command.action === "edit_cell")).toEqual([expect.objectContaining({ organizationId: id(10), viewId: id(2001), rowId: id(4001), revision: "7", column: "name", value: "Ada corrected" })])
    expect(commands.every(command => ["native_table_views", "read", "edit_cell"].includes(command.action))).toBe(true)
    expect(commands.filter(command => command.action === "read").every(command => command.viewId === id(2001))).toBe(true)
    await page.close()
  })
  it("retains pending/unknown add-row requests and retries exactly once without creating a duplicate", async () => {
    mutationHold = new Promise(resolve => { releaseMutation = resolve })
    const page = await open()
    await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).click()
    await page.getByRole("button", { name: "Add row", exact: true }).click()
    await vi.waitFor(() => expect(commands.filter(command => command.action === "add_row")).toHaveLength(1))
    expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isDisabled()).toBe(true)
    releaseMutation!(); mutationHold = null
    await page.getByRole("button", { name: "Retry the same request", exact: true }).waitFor()
    expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isDisabled()).toBe(true)
    await page.getByText("Toggle library", { exact: true }).dispatchEvent("click")
    await page.getByText("Toggle library", { exact: true }).dispatchEvent("click")
    await page.getByRole("button", { name: "Retry the same request", exact: true }).click()
    await vi.waitFor(async () => expect(await page.getByRole("button", { name: "All saved tables", exact: true }).isEnabled()).toBe(true))
    const additions = commands.filter(command => command.action === "add_row")
    expect(additions).toHaveLength(2); expect(additions[1]).toEqual(additions[0]); expect(receipts.size).toBe(1); expect(rows).toHaveLength(2)
    await page.close()
  })
  it("pages every saved view without deduplicating shared tables and preserves keyboard/mobile access", async () => {
    count = 51
    const page = await open()
    expect(await page.getByRole("button", { name: /Existing people table/ }).count()).toBe(50)
    await page.getByRole("button", { name: "Next saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Saved A 51 Existing people table", exact: true }).waitFor()
    expect(await page.getByRole("button", { name: "Next saved tables", exact: true }).isDisabled()).toBe(true)
    expect(commands.filter(command => command.action === "native_table_views").at(-1)).toMatchObject({ cursor: id(2050) })
    await page.getByRole("button", { name: "Previous saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Saved A 2 Existing people table", exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada current"]').waitFor()
    expect(commands.filter(command => command.action === "read").at(-1)).toMatchObject({ viewId: id(2002) })
    await page.getByRole("button", { name: "All saved tables", exact: true }).click()
    await page.setViewportSize({ width: 320, height: 900 })
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.style.fontSize = "200%" }, scheme === "dark")
      await page.screenshot({ path: `.tmp/p04-native/browser/${scheme}-mobile.png`, fullPage: false })
      const overflow = await page.evaluate(() => [...document.querySelectorAll("body *")].filter(element => element.getBoundingClientRect().right > innerWidth).map(element => ({ tag: element.tagName, text: element.textContent?.slice(0, 90), right: element.getBoundingClientRect().right })))
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(overflow)).toBe(true)
    }
    await page.close()
  })
  it.each(["Switch organization", "Switch account"])("discards late directory replies after %s", async action => {
    directoryHold = new Promise(resolve => { releaseDirectory = resolve })
    const page = await open(false)
    await vi.waitFor(() => expect(commands.some(command => command.action === "native_table_views")).toBe(true))
    const oldReply = page.waitForResponse(response => response.url().endsWith("/native-command") && response.request().postDataJSON().organizationId === id(10) && response.request().headers()["x-fixture-actor"] === id(1))
    await page.getByRole("button", { name: action, exact: true }).click()
    const title = action === "Switch organization" ? "Saved B 1 Existing people table" : "Saved account B 1 Existing people table"
    await page.getByRole("button", { name: title, exact: true }).waitFor()
    releaseDirectory!(); await (await oldReply).finished()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(await page.getByRole("button", { name: /Saved A / }).count()).toBe(0)
    await page.getByRole("button", { name: title, exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada current"]').waitFor()
    await page.getByText("Sign out", { exact: true }).dispatchEvent("click")
    await page.getByRole("status").filter({ hasText: "Sign in to open saved tables." }).waitFor()
    expect(await page.locator('input[aria-label^="Name, row "]').count()).toBe(0)
    await page.close()
  })
  it("rejects actor mismatch, recovers directory, and clears the editor on revocation", async () => {
    wrongActor = true
    const page = await open(false)
    await page.getByRole("alert").filter({ hasText: "could not be confirmed" }).waitFor()
    expect(await page.getByRole("button", { name: /Existing people table/ }).count()).toBe(0)
    wrongActor = false
    await page.getByRole("button", { name: "Refresh saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada current"]').waitFor()
    denied = true
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await page.getByRole("alert").filter({ hasText: "Access changed." }).waitFor()
    expect(await page.getByRole("button", { name: /Existing people table/ }).count()).toBe(0)
    expect(await page.locator('input[aria-label^="Name, row "]').count()).toBe(0)
    denied = false
    await page.getByRole("button", { name: "Refresh saved tables", exact: true }).click()
    await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).waitFor()
    await page.close()
  })
  it("retains the existing read-only permission boundary", async () => {
    canEdit = false
    const page = await open()
    await page.getByRole("button", { name: "Saved A 1 Existing people table", exact: true }).click()
    await page.getByRole("cell", { name: "Ada current", exact: true }).waitFor()
    expect(await page.locator('input[aria-label^="Name, row "]').count()).toBe(0)
    expect(await page.getByRole("button", { name: /^Add row$|^Columns$|^Sort$|^Filter/ }).count()).toBe(0)
    await page.close()
  })
})

describe.skipIf(!databaseUrl)("saved views real browser and disposable SQL", () => {
  let server: ViteDevServer, browser: Browser, origin: string
  beforeAll(async () => {
    const reset = await db.query("select public.fixture_data_views();")
    expect(reset.code, reset.stderr).toBe(0)
    server = await createServer({ configFile: false, root: process.cwd(), cacheDir: path.resolve(".tmp/m2-tables/sql-browser-vite-cache"), define: { "process.env": "{}" }, optimizeDeps: { entries: ["tests/acceptance/fixtures/workspace-data-views-browser.tsx"] }, resolve: { alias: { "@": path.resolve("src") } }, esbuild: { jsx: "automatic" },
      server: { host: "127.0.0.1", port: 0, watch: null }, plugins: [{ name: "isolated-data-view-action", enforce: "pre", transform(_code, module) {
        if (module.endsWith("/workspace-data-views/server/actions.ts")) return `export async function runDataViewCommand(command) { const response = await fetch('/fixture-command', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(command) }); return response.json(); }`
        // Fixed synthetic auth bridge; actual named export service and SQL gate execute below.
        if (module.endsWith("/workspace-data-views/server/table-export.ts")) return `export async function exportNativeTableCsv(input) { return (await fetch('/fixture-export', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})).json(); }`
      }, configureServer(instance) {
        instance.middlewares.use(async (request, response, next) => {
          if (request.url === "/") { response.setHeader("Content-Type", "text/html"); response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/acceptance/fixtures/workspace-data-views-browser.tsx"></script></body></html>'); return }
          if (request.url === "/fixture-export" && request.method === "POST") {
            let body = ""; for await (const chunk of request) body += chunk
            exportSession.user.mockResolvedValue({ data: { user: { id: id(1) } }, error: null })
            exportSession.rpc.mockImplementation((name: string, args: Record<string, unknown>) => ({ abortSignal: async () => {
              expect(name).toBe("export_workspace_table_snapshot")
              const quote = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`
              const result = await db.query(`set role authenticated; set request.jwt.claim.sub='${id(1)}'; select public.export_workspace_table_snapshot(${quote(args.p_org)}::uuid,${quote(args.p_view)}::uuid,${quote(args.p_table)}::uuid,${Number(args.p_view_revision)});`)
              expect(result.code, result.stderr).toBe(0)
              return { data: JSON.parse(result.stdout.trim()), error: null }
            } }))
            response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify(await exportNativeTableCsv(JSON.parse(body)))); return
          }
          if (request.url !== "/fixture-command" || request.method !== "POST") return next()
          let body = ""; for await (const chunk of request) body += chunk
          const parsed = dataViewCommandSchema.safeParse(JSON.parse(body))
          response.setHeader("Content-Type", "application/json")
          if (!parsed.success) { response.end(JSON.stringify({ ok: false, code: "invalid", error: "Invalid command" })); return }
          // Fixed synthetic owner only; this bridge is never an app route/auth substitute.
          const rpc = parsed.data.action === "read" && parsed.data.budgetGrid ? "workspace_budget_grid" : "workspace_data_view_command"
          const result = await db.query(`set role authenticated; set request.jwt.claim.sub='${id(1)}'; select public.${rpc}('${JSON.stringify(parsed.data).replaceAll("'", "''")}'::jsonb);`)
          response.end(JSON.stringify(result.code === 0 ? { ok: true, data: JSON.parse(result.stdout.trim()) } : { ok: false, code: result.stderr.includes("changed") ? "conflict" : "denied", error: result.stderr.includes("changed") ? "Source changed. Draft preserved; review the latest value." : "Source unavailable." }))
        })
      } }],
    })
    await server.listen()
    origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
    browser = await chromium.launch({ headless: true })
  }, 30000)
  afterAll(async () => { await browser?.close(); await server?.close(); for (const child of db.clients) child.kill() })
  it("creates/imports, edits, saves settings, reloads and preserves a conflicted draft", async () => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.goto(origin)
    try { await page.getByLabel("Source", { exact: true }).waitFor({ timeout: 5000 }) }
    catch { throw new Error(JSON.stringify({ errors, body: await page.locator("body").innerText() })) }
    await page.getByLabel("Source", { exact: true }).selectOption({ label: "Import CSV or Excel…" })
    await page.getByLabel("View name").fill("Imported people")
    await page.getByLabel("CSV or Excel file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from("Name,City\nAda,Boston\nGrace,Chicago") })
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: "Create saved view" }).click()
    await page.locator('input[aria-label^="Name, row "][title="Ada"]').waitFor()
    await page.locator('input[aria-label^="Name, row "][title="Ada"]').click()
    await page.locator('input[aria-label^="Name, row "]:focus').fill("Ada Lovelace")
    await page.keyboard.press("Enter")
    await page.locator('input[aria-label^="Name, row "][title="Ada Lovelace"]').waitFor()
    await page.getByRole("button", { name: "Columns", exact: true }).click()
    await page.getByRole("checkbox", { name: "City", exact: true }).uncheck()
    await page.keyboard.press("Escape")
    await page.setViewportSize({ width: 320, height: 900 })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); document.documentElement.style.fontSize = "200%" }, colorScheme === "dark")
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
      expect(await page.getByRole("button", { name: "Save view", exact: true }).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
      await page.screenshot({ path: `/tmp/ch-b1-data-view-${colorScheme}.png`, fullPage: true })
    }
    await page.evaluate(() => { document.documentElement.classList.remove("dark"); document.documentElement.style.fontSize = "" })
    await page.setViewportSize({ width: 1100, height: 850 })
    await page.getByRole("button", { name: "Save view", exact: true }).click()
    await page.getByRole("button", { name: "Save view", exact: true }).waitFor({ state: "hidden" })
    await page.reload()
    await page.locator('input[aria-label^="Name, row "][title="Ada Lovelace"]').waitFor()
    expect(await page.getByRole("columnheader", { name: "Name", exact: true }).count()).toBe(1)
    expect(await page.getByRole("columnheader", { name: "City", exact: true }).count()).toBe(0)
    await page.getByRole("button", { name: "Columns", exact: true }).click()
    await page.getByRole("checkbox", { name: "City", exact: true }).check()
    await page.keyboard.press("Escape")
    const changedView = await db.query("update public.organization_data_views set revision=revision+1,config=jsonb_set(config,'{sort,direction}','\"desc\"')")
    expect(changedView.code, changedView.stderr).toBe(0)
    await page.getByRole("button", { name: "Save view" }).click()
    await page.getByRole("alert").waitFor()
    await page.getByRole("button", { name: "Use latest view revision" }).waitFor()
    await page.getByRole("button", { name: "Columns", exact: true }).click()
    expect(await page.getByRole("checkbox", { name: "City", exact: true }).isChecked()).toBe(true)
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Use latest view revision" }).click()
    await page.getByRole("button", { name: "Save view" }).click()
    await page.getByRole("button", { name: "Save view", exact: true }).waitFor({ state: "hidden" })

    await page.locator('input[aria-label^="Name, row "][title="Ada Lovelace"]').click()
    await page.locator('input[aria-label^="Name, row "]:focus').fill("My unsaved draft")
    const external = await db.query("update public.organization_data_rows set values=jsonb_set(values,'{column_1}','\"Other editor\"'),revision=revision+1 where values->>'column_1'='Ada Lovelace'")
    expect(external.code, external.stderr).toBe(0)
    await page.keyboard.press("Enter")
    await page.getByRole("alert").waitFor()
    expect(await page.locator('input[aria-label^="Name, row "][value="My unsaved draft"]').count()).toBe(1)
    await page.getByRole("button", { name: "Save my edit against latest revision" }).waitFor()
    expect(await page.locator('input[aria-label^="Name, row "][value="My unsaved draft"]').count()).toBe(1)
    await page.getByRole("button", { name: "Save my edit against latest revision" }).click()
    await page.locator('input[aria-label^="Name, row "][title="My unsaved draft"]').waitFor()
    const persisted = await db.query("select values->>'column_1' from public.organization_data_rows where values->>'column_1'='My unsaved draft'")
    expect(persisted.stdout.trim()).toBe("My unsaved draft")
    await page.getByRole("button", { name: /^Filter/ }).click()
    await page.getByLabel("Filter column", { exact: true }).selectOption("column_2")
    await page.getByLabel("Filter contains", { exact: true }).fill("Chicago")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Sort", exact: true }).click()
    await page.getByLabel("Sort direction", { exact: true }).selectOption("desc")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Save view" }).click()
    await page.getByRole("button", { name: "Save view", exact: true }).waitFor({ state: "hidden" })
    await page.reload()
    await page.locator('input[aria-label^="Name, row "][title="Grace"]').waitFor()
    expect(await page.locator('input[aria-label^="Name, row "][title="My unsaved draft"]').count()).toBe(0)
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Export CSV", exact: true }).click()
    const file = await download
    expect(await readFile((await file.path())!, "utf8")).toBe('\uFEFF"Name","City"\r\n"Grace","Chicago"\r\n')
    const storedView = await db.query("select config from public.organization_data_views where id='10000000-0000-4000-8000-000000002001'")
    expect(JSON.parse(storedView.stdout.trim())).toMatchObject({ filter: { column: "column_2", value: "Chicago" }, sort: { direction: "desc" } })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(errors).toEqual([])
    await page.close()
  }, 30000)
})

// Actual panel + named export service + serializer; controlled session/RPC only.
// No database reset, provider, authenticated-browser or native-role claim.
describe("native CSV controlled browser", () => {
  let server: ViteDevServer, browser: Browser, origin: string
  let failure: string | null, hold: Promise<void> | null, release: (() => void) | null, calls: number
  let source: "table" | "sheets" | "responses", canEdit: boolean
  function snapshot(viewId = id(2001)): TableAnalysisSnapshot {
    return {
      view: { id: viewId, name: viewId === id(2001) ? "People" : "Other table", revision: 3, source: "table", tableId: id(3001),
        config: { columns: ["name", "amount"], filter: null, sort: { column: "amount", direction: "desc" } } },
      columns: [{ key: "name", label: "Name", type: "text", options: [], writable: true }, { key: "amount", label: "Amount", type: "number", options: [], writable: true }],
      rows: Array.from({ length: 30 }, (_, index) => ({ id: id(4000 + index), revision: "1", values: { name: index === 0 ? "=2+2" : `Person ${index}`, amount: index } })),
      total: 30, complete: true,
    }
  }
  beforeEach(() => {
    failure = null; hold = null; release = null; calls = 0; source = "table"; canEdit = true
    exportSession.user.mockResolvedValue({ data: { user: { id: id(1) } }, error: null })
    exportSession.rpc.mockImplementation((name, args) => {
      expect(name).toBe("export_workspace_table_snapshot")
      calls++
      const data = snapshot(args.p_view), code = failure, waiting = hold
      return { abortSignal: async () => { if (waiting) await waiting; return { data: code ? null : data, error: code ? { code, message: "private backend details" } : null } } }
    })
  })
  beforeAll(async () => {
    await mkdir(".tmp/p04/csv-browser", { recursive: true })
    server = await createServer({ configFile: false, root: process.cwd(), cacheDir: path.resolve(".tmp/p04/csv-vite-cache"), define: { "process.env": "{}" },
      optimizeDeps: { entries: ["tests/acceptance/fixtures/workspace-data-views-browser.tsx"] },
      resolve: { alias: { "@": path.resolve("src") } }, esbuild: { jsx: "automatic" },
      server: { host: "127.0.0.1", port: 0, watch: null },
      plugins: [{ name: "controlled-native-csv", enforce: "pre", transform(_code, module) {
        if (module.endsWith("/workspace-data-views/source-actions.ts")) return `
          const call = async (route, input) => (await fetch(route, {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(input)})).json();
          export const runDataViewCommand = input => call('/csv-read', input);
          export const exportNativeTableCsv = input => call('/csv-export', input);`
        if (module.endsWith("/fixtures/workspace-data-views-browser.tsx")) return `
          import React from 'react'; import {createRoot} from 'react-dom/client';
          import {WorkspaceDataViewsPanel} from '@/features/workspace-data-views';
          import {WorkspaceEditorStatusProvider} from '@/components/workspace/workspace-editor-status';
          import '@/app/globals.css';
          function Fixture(){const [view,setView]=React.useState('${id(2001)}'),[open,setOpen]=React.useState(true);
            return <WorkspaceEditorStatusProvider><main style={{maxWidth:900,padding:16}}>
              <button onClick={()=>setView('${id(2002)}')}>Switch table</button><button onClick={()=>setOpen(false)}>Close table</button>
              {open&&<WorkspaceDataViewsPanel organizationId='${id(1)}' viewId={view}/>}</main></WorkspaceEditorStatusProvider>}
          createRoot(document.getElementById('root')).render(<Fixture/>);`
      }, configureServer(instance) {
        instance.middlewares.use(async (request, response, next) => {
          if (request.url === "/") { response.setHeader("Content-Type", "text/html"); response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/acceptance/fixtures/workspace-data-views-browser.tsx"></script></body></html>'); return }
          if (!["/csv-read", "/csv-export"].includes(request.url ?? "") || request.method !== "POST") return next()
          let body = ""; for await (const chunk of request) body += chunk
          const command = JSON.parse(body)
          response.setHeader("Content-Type", "application/json")
          if (request.url === "/csv-export") { response.end(JSON.stringify(await exportNativeTableCsv(command))); return }
          const data = snapshot(command.viewId)
          response.end(JSON.stringify({ ok: true, data: { view: { ...data.view, source }, columns: data.columns,
            rows: data.rows.slice(0, 25), total: data.total, page: 0, canEdit, provenance: null } }))
        })
      } }],
    })
    await server.listen(); origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
    console.info(`P04 CSV browser server PID ${process.pid}, origin ${origin}, cwd ${process.cwd()}`)
    browser = await chromium.launch({ headless: true })
  }, 30000)
  afterAll(async () => { release?.(); await browser?.close(); await server?.close() })
  async function open() {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 }, acceptDownloads: true })
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.goto(origin, { waitUntil: "domcontentloaded" })
    try { await page.getByText("People", { exact: true }).waitFor({ timeout: 5000 }) }
    catch { throw new Error(JSON.stringify({ errors, body: await page.locator("body").innerText() })) }
    return page
  }
  it("downloads all 30 saved rows with formula safety through keyboard activation; fits narrow light/dark layouts", async () => {
    const page = await open(), errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    const button = page.getByRole("button", { name: "Export CSV", exact: true })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width: 320, height: 900 }); await page.emulateMedia({ colorScheme })
      await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); document.documentElement.style.fontSize = "200%" }, colorScheme === "dark")
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await page.screenshot({ path: `.tmp/p04/csv-browser/${colorScheme}-mobile.png`, fullPage: true })
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = "" }); await page.setViewportSize({ width: 1100, height: 850 })
    await button.focus(); expect(await button.evaluate(element => element === document.activeElement)).toBe(true)
    const downloadEvent = page.waitForEvent("download"); await page.keyboard.press("Enter")
    const download = await downloadEvent; await download.saveAs(".tmp/p04/csv-browser/people.csv")
    const csv = await readFile(".tmp/p04/csv-browser/people.csv", "utf8")
    expect(csv.split("\r\n")).toHaveLength(32)
    expect(csv).toContain('"\'=2+2","0"'); expect(csv).toContain('"Person 29","29"')
    expect(csv.indexOf("Person 29")).toBeLessThan(csv.indexOf("Person 28"))
    await page.getByRole("status").filter({ hasText: "30 saved rows" }).waitFor()
    expect(calls).toBe(1); expect(errors).toEqual([]); await page.close()
  }, 30000)
  it("blocks export while a cell draft is unsaved and restores it on cancel", async () => {
    const page = await open(), button = page.getByRole("button", { name: "Export CSV", exact: true })
    await page.locator('input[aria-label^="Name, row "][title="=2+2"]').click()
    await page.locator('input[aria-label^="Name, row "]:focus').fill("Unsaved")
    expect(await button.isDisabled()).toBe(true); expect(calls).toBe(0)
    await page.keyboard.press("Escape")
    await vi.waitFor(async () => expect(await button.isEnabled()).toBe(true)); await page.close()
  })
  it.each([["42501", "Only current organization owners"], ["40001", "The saved view changed during export."], ["22023", "500 rows and 1 MB"]])("shows explicit %s refusal and never downloads", async (code, message) => {
    failure = code
    const page = await open(), downloads: string[] = []
    page.on("download", download => downloads.push(download.suggestedFilename()))
    await page.getByRole("button", { name: "Export CSV", exact: true }).click()
    await page.getByRole("alert").filter({ hasText: message }).waitFor()
    expect(downloads).toEqual([]); expect(calls).toBe(1); await page.close()
  })
  it("does not infer export denial from edit-disabled state when the named gate permits owner export", async () => {
    canEdit = false
    const page = await open(), download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Export CSV", exact: true }).click(); await download
    expect(calls).toBe(1); await page.close()
  })
  it.each(["sheets", "responses"] as const)("does not expose native CSV for %s", async kind => {
    source = kind; canEdit = false
    const page = await open()
    expect(await page.getByRole("button", { name: "Export CSV", exact: true }).count()).toBe(0)
    expect(calls).toBe(0); await page.close()
  })
  it.each(["Switch table", "Close table"])("discards a late export after %s", async action => {
    hold = new Promise<void>(resolve => { release = resolve })
    const page = await open(), downloads: string[] = []
    page.on("download", download => downloads.push(download.suggestedFilename()))
    const reply = page.waitForResponse(response => response.url().endsWith("/csv-export"))
    await page.getByRole("button", { name: "Export CSV", exact: true }).click()
    await vi.waitFor(() => expect(calls).toBe(1))
    expect(await page.getByRole("button", { name: "Export CSV", exact: true }).isDisabled()).toBe(true)
    await page.getByRole("button", { name: action, exact: true }).click()
    if (action === "Switch table") await page.getByText("Other table", { exact: true }).waitFor()
    release!(); await (await reply).finished()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(downloads).toEqual([]); expect(await page.getByText(/Download started:/).count()).toBe(0)
    await page.close()
  })
})
