import { AsyncLocalStorage } from "node:async_hooks"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { chromium, expect as ui, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { createServer, mergeConfig, type ViteDevServer } from "vite"
import fixtureConfig from "./vite.config"
import { memoryId, startMemoryPostgres } from "./memory-persistence-postgres"

const mocks = vi.hoisted(() => ({ actor: vi.fn() }))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: mocks.actor }))
import { loadPersonalMemory, changePersonalMemory, loadOrganizationMemory, changeOrganizationMemory } from "@/features/workspace-ai/memory-actions"

const root = process.cwd(), evidence = resolve(root, ".tmp/memory-persistence-20261113")
const sessions = new Map<string, string>(), scope = new AsyncLocalStorage<string>()
let database: ReturnType<typeof startMemoryPostgres> | undefined
let server: ViteDevServer | undefined, browser: Browser | undefined, origin: string
const contexts: BrowserContext[] = [], pageErrors: string[] = []
const bridgeErrors: string[] = []

// Only the session/auth transport and organization label are fixtures. All
// Memory action parsing, reader policy/schema and SQL mutation rules are real.
beforeAll(async () => {
  mkdirSync(evidence, { recursive: true })
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "1")
  vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED", "1")
  database = startMemoryPostgres(root)
  mocks.actor.mockImplementation(async () => {
    const actor = scope.getStore()
    if (!actor) throw Error("Fixture session unavailable")
    const supabase = {
      rpc: async (name: string, args: Record<string, unknown>) => database!.rpc(actor, name, args),
      from: () => {
        const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { profile: { name: "Fixture organization" } }, error: null }) }
        return query
      },
    }
    return { user: { id: actor }, activeOrg: { orgId: memoryId(1), role: actor === memoryId(1) ? "owner" : "staff" }, supabase }
  })
  server = await createServer(mergeConfig(fixtureConfig, {
    configFile: false, cacheDir: resolve(evidence, "vite-cache"),
    server: { host: "127.0.0.1", port: 0, strictPort: false },
    plugins: [{ name: "real-memory-rpc-fixture", enforce: "pre", configureServer(vite: ViteDevServer) {
      vite.middlewares.use(async (request, response, next) => {
        if (!["/__fixture/personal-memory", "/__fixture/organization-memory"].includes(request.url ?? "")) return next()
        response.setHeader("Content-Type", "application/json"); response.setHeader("Cache-Control", "no-store")
        try {
          if (request.method !== "POST" || request.headers.origin !== `http://${request.headers.host}`) throw Error("Fixture request unavailable")
          const token = request.headers.cookie?.split(";").map(value => value.trim()).find(value => value.startsWith("memory-session="))?.slice("memory-session=".length)
          const actor = token && sessions.get(token)
          if (!actor) throw Error("Fixture session unavailable")
          const chunks: Buffer[] = []; let bytes = 0
          for await (const chunk of request) { bytes += chunk.length; if (bytes > 12000) throw Error("Fixture request too large"); chunks.push(Buffer.from(chunk)) }
          const input = JSON.parse(Buffer.concat(chunks).toString())
          const shared = request.url === "/__fixture/organization-memory"
          const result = await scope.run(actor, async () => input.action === "read"
            ? (shared ? loadOrganizationMemory() : loadPersonalMemory())
            : (shared ? changeOrganizationMemory(input) : changePersonalMemory(input)))
          if ("ok" in result) {
            response.statusCode = result.ok ? 200 : 409
            response.end(JSON.stringify(result.ok ? result.memory : { error: result.error }))
          } else response.end(JSON.stringify(result))
        } catch (error) { bridgeErrors.push(error instanceof Error ? `${error.name}: ${error.message}` : "Fixture bridge failed"); response.statusCode = 403; response.end(JSON.stringify({ error: "Memory is unavailable. Reload to try again." })) }
      })
    } }],
  }))
  await server.listen()
  const address = server.httpServer!.address()
  if (!address || typeof address === "string") throw Error("Missing private Vite listener")
  origin = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({ headless: true })
})
beforeEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  sessions.clear(); pageErrors.length = 0; bridgeErrors.length = 0
  database!.reset()
})
afterAll(async () => {
  try { await browser?.close() }
  finally { try { await server?.close() } finally { try { database?.stop() } finally { vi.unstubAllEnvs() } } }
  if (database) expect(existsSync(database.directory)).toBe(false)
})

async function open(actor: number, narrow = false) {
  const token = randomUUID(); sessions.set(token, memoryId(actor))
  const context = await browser!.newContext({ viewport: narrow ? { width: 390, height: 844 } : { width: 1100, height: 950 } })
  contexts.push(context)
  await context.addCookies([{ name: "memory-session", value: token, url: origin, httpOnly: true, sameSite: "Strict" }])
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
  const page = await context.newPage()
  page.on("pageerror", error => pageErrors.push(error.message))
  await page.goto(`${origin}/memory.html`)
  try { await ui(page.getByText("Only you · Fixture organization", { exact: true })).toBeVisible() }
  catch (error) {
    await page.screenshot({ path: resolve(evidence, "mount-failure.png"), fullPage: true })
    console.info(JSON.stringify({ body: await page.locator("body").innerText(), pageErrors, bridgeErrors }))
    throw error
  }
  return page
}
const toggle = (page: Page) => page.getByRole("switch", { name: "Enable memory" })
async function add(page: Page, value: string) {
  await page.getByRole("button", { name: "Add guidance" }).click()
  await page.getByLabel("Guidance", { exact: true }).fill(value)
  await page.getByRole("button", { name: "Save guidance" }).click()
  await ui(page.getByText(value, { exact: true })).toBeVisible()
}
async function edit(page: Page, value: string) {
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByLabel("Guidance", { exact: true }).fill(value)
}
async function shared(page: Page) {
  await page.getByRole("combobox", { name: "Guidance scope" }).click()
  await page.getByRole("option", { name: "Organization", exact: true }).click()
  await ui(page.getByText("Organization · Fixture organization", { exact: true })).toBeVisible()
}
async function clear(page: Page) {
  await page.getByRole("button", { name: "Memory options" }).click()
  await page.getByRole("menuitem", { name: "Delete and turn off memory" }).click()
  await page.getByRole("button", { name: "Continue", exact: true }).click()
  await ui(toggle(page)).not.toBeChecked()
  await ui(page.getByText("No saved guidance. Add a preference you want to keep using.")).toBeVisible()
}

it("persists personal inspect/edit/off/delete/clear across real UI reloads and independent SQL readback", async () => {
  const page = await open(2)
  expect(database!.snapshot().personal).toEqual([])
  await toggle(page).click(); await ui(toggle(page)).toBeChecked()
  await add(page, "Keep answers concise")
  let row = database!.snapshot().personal[0]
  expect(row).toMatchObject({ org_id: memoryId(1), user_id: memoryId(2), enabled: true, revision: 2 })
  expect(row.entries[0].value).toBe("Keep answers concise")
  await page.reload(); await ui(page.getByText("Keep answers concise", { exact: true })).toBeVisible()
  await edit(page, "Use plain language")
  await page.getByRole("button", { name: "Save guidance" }).click()
  await ui(page.getByText("Use plain language", { exact: true })).toBeVisible()
  expect(database!.snapshot().personal[0].entries[0].id).toBe(row.entries[0].id)
  await toggle(page).click(); await ui(toggle(page)).not.toBeChecked()
  await page.reload(); await ui(page.getByText("Use plain language", { exact: true })).toBeVisible()
  await ui(page.getByRole("button", { name: "Add guidance" })).toBeDisabled()
  row = database!.snapshot().personal[0]
  expect(row.enabled).toBe(false); expect(row.entries[0].value).toBe("Use plain language")
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await page.getByRole("button", { name: "Continue", exact: true }).click()
  await ui(page.getByText("Use plain language", { exact: true })).toHaveCount(0)
  expect(database!.snapshot().personal[0].entries).toEqual([])
  await toggle(page).click(); await add(page, "Temporary preference")
  await clear(page); await page.reload()
  expect(database!.snapshot().personal[0]).toMatchObject({ enabled: false, entries: [] })
  await ui(page.getByText("Temporary preference", { exact: true })).toHaveCount(0)
  await page.screenshot({ path: resolve(evidence, "personal-persisted.png"), fullPage: true })
  expect(pageErrors).toEqual([])
})

it("keeps personal scope private and enforces shared owner/member authority through actual actions and SQL", async () => {
  const member = await open(2, true)
  await toggle(member).click(); await add(member, "Member private preference")
  const privateBefore = database!.snapshot().personal
  const owner = await open(1)
  await ui(owner.getByText("Member private preference", { exact: true })).toHaveCount(0)
  await shared(owner); await toggle(owner).click(); await add(owner, "Shared terminology")
  await shared(member); await ui(member.getByText("Shared terminology", { exact: true })).toBeVisible()
  await ui(toggle(member)).toBeDisabled(); await ui(member.getByRole("button", { name: "Edit", exact: true })).toBeDisabled()
  const snapshot = database!.snapshot(), current = snapshot.shared[0]
  const denied = await member.request.post(`${origin}/__fixture/organization-memory`, { headers: { origin }, data: {
    action: "save", organizationId: memoryId(1), revision: current.revision, id: current.entries[0].id, value: "Unauthorized overwrite",
  } })
  expect(denied.status()).toBe(409); expect((await denied.json()).error).toBeTruthy()
  expect(database!.snapshot()).toEqual(snapshot)
  await edit(owner, "Corrected shared terminology"); await owner.getByRole("button", { name: "Save guidance" }).click()
  await ui(owner.getByText("Corrected shared terminology", { exact: true })).toBeVisible()
  await owner.reload(); await shared(owner)
  await ui(owner.getByText("Corrected shared terminology", { exact: true })).toBeVisible()
  await toggle(owner).click(); await ui(toggle(owner)).not.toBeChecked()
  await owner.reload(); await shared(owner)
  await ui(owner.getByText("Corrected shared terminology", { exact: true })).toBeVisible()
  await clear(owner)
  expect(database!.snapshot().personal).toEqual(privateBefore)
  expect(database!.snapshot().shared[0]).toMatchObject({ enabled: false, entries: [] })
  await member.reload(); await ui(member.getByText("Member private preference", { exact: true })).toBeVisible()
  expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(pageErrors).toEqual([])
})

it("retains conflicting drafts, prevents deleted guidance resurrection and refuses a revoked member on reload", async () => {
  const first = await open(2)
  await toggle(first).click(); await add(first, "Original preference")
  const second = await open(2, true)
  await edit(first, "First correction"); await edit(second, "Second correction")
  await first.getByRole("button", { name: "Save guidance" }).click()
  await ui(first.getByText("First correction", { exact: true })).toBeVisible()
  await second.getByRole("button", { name: "Save guidance" }).click()
  await ui(second.getByRole("alert")).toContainText("Memory changed")
  await ui(second.getByLabel("Guidance", { exact: true })).toHaveValue("Second correction")
  expect(database!.snapshot().personal[0].entries[0].value).toBe("First correction")
  await second.getByRole("button", { name: "Reload memory" }).click()
  await second.getByRole("button", { name: "Save guidance" }).click()
  await ui(second.getByText("Second correction", { exact: true })).toBeVisible()
  await edit(second, "Do not resurrect")
  await first.reload(); await first.getByRole("button", { name: "Delete", exact: true }).click()
  await first.getByRole("button", { name: "Continue", exact: true }).click()
  await ui(first.getByText("Second correction", { exact: true })).toHaveCount(0)
  await second.getByRole("button", { name: "Save guidance" }).click()
  await ui(second.getByRole("alert")).toContainText("Memory changed")
  await ui(second.getByLabel("Guidance", { exact: true })).toHaveValue("Do not resurrect")
  expect(database!.snapshot().personal[0].entries).toEqual([])
  const preserved = database!.snapshot()
  database!.sql(`delete from public.organization_memberships where org_id='${memoryId(1)}' and member_id='${memoryId(2)}'`)
  await second.getByRole("button", { name: "Reload memory" }).click()
  await ui(second.getByLabel("Guidance", { exact: true })).toHaveCount(0)
  await ui(second.getByText("Memory is unavailable. Reload to try again.", { exact: true })).toBeVisible()
  expect(database!.snapshot()).toEqual(preserved)
  expect(pageErrors).toEqual([])
})
