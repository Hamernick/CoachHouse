import { test, expect, type Page } from "@playwright/test"
import { emptyParticleGraph } from "../../../src/features/workspace-particles/lib/graph-validation"
import type { NoteParticleBatch } from "../../../src/features/workspace-particles/lib/particle-command"
import { notePlacementCommandSchema } from "../../../src/features/workspace-particles/lib/note-placement"
import type { NoteSource, NoteSourceCommand } from "../../../src/features/workspace-particles/lib/note-source"
import type { Particle } from "../../../src/features/workspace-particles/types"
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const org = id(1), noteId = id(2), token = (n: number) => n.toString(16).padStart(64, "0")

async function setup(page: Page, persistent = false) {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort("blockedbyclient"))
  const source: NoteSource = { organizationId: org, noteId, revision: token(1), body: { content: "Garden plan", html: "<p>Garden plan</p>" }, updatedAt: "2026-11-15T12:00:00.000Z", canEdit: true }
  const state = { sourceRead: true, sourceEdit: true, canvasRead: true, canvasEdit: true, loseNext: false, changeBeforeAdd: false,
    gate: null as Promise<void> | null, readGate: null as Promise<void> | null, reads: 0, writes: 0, revision: 0, requests: [] as { actor: string; canvasId: string | null; batch: NoteParticleBatch }[] }
  const placements = new Map<string, { canvasId: string | null; particle: Particle }>()
  const receipts = new Map<string, string>()
  const graph = (canvasId: string | null) => ({ ...emptyParticleGraph(org), revision: state.revision,
    particles: state.sourceRead && state.canvasRead ? [...placements.values()].filter(p => p.canvasId === canvasId).map(({ particle }) => {
      if (particle.type !== "activity") throw new Error("Expected note")
      return { ...particle, title: source.body.content.split("\n")[0], data: { ...particle.data, widget: { kind: "notes" as const, source: { schemaVersion: 1 as const, kind: "organization_note" as const, organizationId: org, noteId }, sourceRevision: source.revision } } }
    }) : [] })
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: { canEdit: true, canManage: true, folders: [] } }))
  await page.route("**/api/account/organization-document-library?**", route => route.fulfill({ json: { userId: new URL(route.request().url()).searchParams.get("expectedUserId"), organizationId: org, canEdit: true, documents: {}, policyEntries: [], policyProgramOptions: [], policyPeopleOptions: [], roadmapSections: [], publicSlug: null } }))
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({ json: { hasStorageAccess: false, files: [], quota: { usedBytes: 0, limitBytes: 1000 } } }))
  await page.route("**/api/integrations/google-drive/connection?**", route => route.fulfill({ json: { ok: true, connection: { connected: false } } }))
  await page.route("**/api/integrations/google-drive/documents?**", route => route.fulfill({ json: { ok: true, documents: [] } }))
  await page.route("**/api/account/workspace-notes?**", route => route.fulfill({ status: state.sourceRead ? 200 : 403, json: { notes: state.sourceRead ? [{ id: `organization-note:${noteId}`, title: source.body.content.split("\n")[0], summary: "", updatedAt: source.updatedAt, source: { kind: "organization_note", organizationId: org, noteId } }] : [], nextCursor: null } }))
  await page.route("**/__fixture/organization-note", async route => {
    const command = route.request().postDataJSON() as NoteSourceCommand
    const failure = () => route.fulfill({ json: { ok: false, code: "scope", error: "This note is no longer available.", retryable: false } })
    if (!state.sourceRead) return failure()
    if (command.action === "read") {
      state.reads++
      const value = structuredClone({ ...source, canEdit: state.sourceEdit })
      await state.readGate
      return route.fulfill({ json: { ok: true, value } })
    }
    if (command.action !== "save" || !state.sourceEdit) return failure()
    if (command.expectedRevision !== source.revision) return route.fulfill({ json: { ok: false, code: "conflict", error: "Note changed.", retryable: false } })
    source.body = command.body; source.revision = token(parseInt(source.revision, 16) + 1)
    return route.fulfill({ json: { ok: true, value: { source, receipt: { organizationId: org, noteId, operationId: command.operationId, revision: source.revision }, replayed: false } } })
  })
  await page.route("**/__fixture/note-placement**", async route => {
    if (route.request().method() === "GET") {
      const value = new URL(route.request().url()).searchParams.get("canvas")
      return route.fulfill({ json: state.canvasRead ? { ok: true, value: graph(value === "default" ? null : value) } : { ok: false, code: "scope", error: "Canvas unavailable." } })
    }
    const payload = route.request().postDataJSON()
    const batch = payload.batch as NoteParticleBatch
    state.requests.push({ actor: payload.actor, canvasId: payload.canvasId, batch })
    const command = notePlacementCommandSchema.parse({ ...batch.notePlacement, schemaVersion: 1, organizationId: org, canvasId: payload.canvasId })
    if (command.action === "read_note_placement") throw new Error("Unexpected read in mutation envelope")
    const failure = (code: "scope" | "conflict", error: string) => route.fulfill({ json: { ok: false, code, error } })
    if (!state.sourceRead || !state.sourceEdit || !state.canvasRead || !state.canvasEdit) return failure("scope", "Note placement access changed.")
    if (state.changeBeforeAdd) { state.changeBeforeAdd = false; source.revision = token(50); source.body = { content: "Collaborator revision" } }
    const key = `${payload.actor}:${payload.canvasId}:${batch.id}`, serialized = JSON.stringify(payload)
    if (receipts.has(key)) {
      if (receipts.get(key) !== serialized) return failure("conflict", "Operation changed.")
    } else {
      const placement = placements.get(command.placementId)
      if (command.action === "place_note_source") {
        if (command.expectedSourceRevision !== source.revision || placement) return failure("conflict", "Note changed. Reload before adding it.")
        const operation = batch.operations[0]
        if (operation.kind !== "put_particle") throw new Error("Expected Add")
        placements.set(command.placementId, { canvasId: payload.canvasId, particle: structuredClone(operation.particle) })
      } else {
        if (!placement || placement.particle.revision !== command.expectedPlacementRevision) return failure("conflict", "Placement changed. Refresh the canvas.")
        if (command.action === "unplace_note_source") placements.delete(command.placementId)
        else {
          const particle = placement.particle
          if (particle.type !== "activity") throw new Error("Expected note activity")
          placement.particle = { ...particle, ...command.layout, revision: particle.revision + 1 }
        }
      }
      state.writes++; state.revision++; receipts.set(key, serialized)
    }
    if (state.loseNext) { state.loseNext = false; return route.abort("connectionreset") }
    await state.gate
    return route.fulfill({ json: { ok: true, value: { graph: graph(payload.canvasId), inverse: [], replayed: false } } })
  })
  await page.goto(`/organization-note.html?placement${persistent ? "&persistent-library" : ""}`)
  const add = async () => {
    await page.getByRole("region", { name: "Documents", exact: true }).locator('[data-document-id^="organization-note:"]').hover()
    await page.getByRole("button", { name: /^Add .+ to…$/ }).click()
    await page.getByRole("menuitem", { name: "Add to Workspace", exact: true }).click()
  }
  const count = page.getByLabel("Placement count", { exact: true })
  const open = () => page.getByRole("button", { name: "Open note", exact: true }).click()
  const remove = async () => {
    await page.getByRole("button", { name: /^Actions for / }).click()
    await page.getByRole("menuitem", { name: "Remove from canvas", exact: true }).click()
  }
  return { source, state, placements, add, count, open, remove, input: page.getByLabel("Note content", { exact: true }) }
}

for (const mobile of [false, true]) test(`Add/edit/unlink/reopen preserves one source (${mobile ? "mobile dark" : "desktop keyboard"})`, async ({ page }) => {
  if (mobile) { await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: "dark" }) }
  const { source, state, placements, count, open, remove, input } = await setup(page)
  const addButton = page.getByRole("button", { name: "Add Garden plan to…", exact: true })
  await addButton.focus(); await addButton.press("Enter")
  await page.getByRole("menuitem", { name: "Add to Workspace", exact: true }).press("Enter")
  await expect(count).toHaveText("1")
  await addButton.press("Enter")
  await expect(page.getByRole("menuitem", { name: "Added to Workspace" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Undo placement" })).toBeDisabled()
  await page.getByRole("button", { name: /^Actions for / }).click()
  await expect(page.getByRole("menuitem", { name: "Duplicate", exact: true })).toBeDisabled()
  await expect(page.getByRole("menuitem", { name: "Share…", exact: true })).toBeDisabled()
  await page.keyboard.press("Escape")
  await page.reload(); await expect(count).toHaveText("1")
  await open(); await expect(input).toHaveText("Garden plan")
  await input.fill("Canvas and library use the same note")
  await expect.poll(() => source.body.content).toBe("Canvas and library use the same note")
  await page.getByRole("button", { name: "Close notes", exact: true }).click()
  await remove(); await expect(count).toHaveText("0")
  expect(placements.size).toBe(0)
  await page.getByRole("button", { name: "Open Canvas and library use the same note", exact: true }).click()
  await expect(input).toHaveText("Canvas and library use the same note")
  expect(state.writes).toBe(2)
  expect(state.requests[0].batch.notePlacement.noteId).toBe(noteId)
  expect(state.requests[0].batch.notePlacement.placementId).not.toBe(noteId)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("lost Add and unlink replies retry exact operations while reading the current source", async ({ page }) => {
  const { state, source, add, count, open, remove, input } = await setup(page)
  state.loseNext = true; await add()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toBeVisible()
  await expect(count).toHaveText("0")
  source.body = { content: "Later accepted source edit" }; source.revision = token(5)
  await page.getByRole("button", { name: "Retry placement", exact: true }).click()
  await expect(count).toHaveText("1")
  expect(state.requests[0]).toEqual(state.requests[1])
  await open(); await expect(input).toHaveText("Later accepted source edit")
  await page.getByRole("button", { name: "Close notes", exact: true }).click()
  state.loseNext = true; await remove()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Retry placement", exact: true }).click()
  await expect(count).toHaveText("0")
  expect(state.requests[2]).toEqual(state.requests[3])
  expect(state.writes).toBe(2)
  expect(source.body.content).toBe("Later accepted source edit")
  await add(); await expect(count).toHaveText("1")
  expect(state.requests[4].batch.notePlacement.placementId).not.toBe(state.requests[0].batch.notePlacement.placementId)
})

test("current source denial clears the open editor and filtered canvas projection", async ({ page }) => {
  const { state, source, add, count, open, remove, input } = await setup(page)
  await add(); await expect(count).toHaveText("1")
  await page.reload(); await expect(count).toHaveText("1"); await open()
  await expect(input).toHaveText("Garden plan")
  state.sourceRead = false
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(input).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Canvas note editor" })).not.toContainText("Garden plan")
  await page.getByRole("button", { name: "Close notes", exact: true }).click()
  await remove()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toBeVisible()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(count).toHaveText("0") // Never restore the initially authorized graph after denial.
  state.sourceRead = true
  await page.getByRole("button", { name: "Retry placement", exact: true }).click()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toHaveCount(0)
  await expect(count).toHaveText("0")
  expect(state.requests[1]).toEqual(state.requests[2])
  expect(state.writes).toBe(2)
  expect(source.body.content).toBe("Garden plan")
})

test("late Add cannot populate another actor or canvas", async ({ page }) => {
  const { state, add, count } = await setup(page)
  let release = () => {}
  state.gate = new Promise<void>(resolve => { release = resolve })
  await add(); await expect.poll(() => state.writes).toBe(1)
  await page.getByRole("button", { name: "Switch fixture canvas" }).click()
  await page.getByRole("button", { name: "Switch fixture actor" }).click()
  state.gate = null; release()
  await expect(count).toHaveText("0")
  await expect(page.getByRole("region", { name: "Canvas note editor" })).toHaveCount(0)
  expect(state.requests).toHaveLength(1)
  expect(state.requests[0]).toMatchObject({ actor: id(3), canvasId: null })
})

test("stale source revision rejects Add without overwriting accepted content", async ({ page }) => {
  const { state, source, add, count } = await setup(page)
  state.changeBeforeAdd = true
  await add()
  await expect(page.getByLabel("Note canvas", { exact: true }).getByRole("alert")).toContainText("Note changed")
  await expect(count).toHaveText("0")
  expect(state.writes).toBe(0)
  expect(source.body.content).toBe("Collaborator revision")
  await page.reload(); await add(); await expect(count).toHaveText("1")
  expect(state.writes).toBe(1)
})

for (const change of ["canvas", "actor"] as const) test(`delayed source read cannot dispatch after a mounted library changes ${change}`, async ({ page }) => {
  const { state, add, count } = await setup(page, true)
  const library = await page.getByRole("region", { name: "Documents", exact: true }).elementHandle()
  let release = () => {}
  state.readGate = new Promise<void>(resolve => { release = resolve })
  await add(); await expect.poll(() => state.reads).toBe(1)
  await page.getByRole("button", { name: `Switch fixture ${change}` }).click()
  expect(await library!.evaluate(element => element.isConnected)).toBe(true)
  const finished = page.waitForResponse(response => response.url().endsWith("/__fixture/organization-note"))
  state.readGate = null; release(); await finished
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByRole("button", { name: "Add Garden plan to…", exact: true })).toBeEnabled()
  expect(state.requests).toHaveLength(0)
  await expect(count).toHaveText("0")
  await add(); await expect(count).toHaveText("1")
  expect(state.requests[0]).toMatchObject({ actor: change === "actor" ? id(9) : id(3), canvasId: change === "canvas" ? id(8) : null })
  await page.getByRole("button", { name: `Switch fixture ${change}` }).click()
  await expect(page.getByRole("button", { name: "Add Garden plan to…", exact: true })).toBeEnabled()
})

test("an uncertain Add stays bound to its original mounted-library scope", async ({ page }) => {
  const { state, add, count } = await setup(page, true)
  state.loseNext = true; await add()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toBeVisible()
  const original = state.requests[0]
  const library = await page.getByRole("region", { name: "Documents", exact: true }).elementHandle()
  await page.getByRole("button", { name: "Switch fixture canvas" }).click()
  expect(await library!.evaluate(element => element.isConnected)).toBe(true)
  await expect(page.getByRole("button", { name: "Add Garden plan to…", exact: true })).toBeEnabled()
  await expect(page.getByRole("button", { name: "Retry placement", exact: true })).toHaveCount(0)
  await add(); await expect(count).toHaveText("1")
  expect(state.requests).toHaveLength(2)
  expect(state.requests[1].canvasId).toBe(id(8))
  expect(state.requests[1].batch.id).not.toBe(original.batch.id)
  expect(state.requests[1].batch.notePlacement.placementId).not.toBe(original.batch.notePlacement.placementId)
})
