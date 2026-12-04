import { test, expect, type Page } from "@playwright/test"
import type { NoteSource, NoteSourceCommand, NoteSourceWriteResult } from "../../../src/features/workspace-particles/lib/note-source"

const organizationId = "00000000-0000-4000-8000-000000000001"
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const revision = (n: number) => n.toString(16).padStart(64, "0")

async function setup(page: Page) {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort("blockedbyclient"))
  const state = { denied: false, transientRead: false, canEdit: true, loseCreate: false, loseSave: false,
    gate: null as Promise<void> | null, createWrites: 0, saveWrites: 0, reads: 0, requests: [] as NoteSourceCommand[] }
  const notes = new Map<string, NoteSource>()
  const receipts = new Map<string, NoteSourceWriteResult>()
  const entries = () => [...notes.values()].map(source => ({ id: `organization-note:${source.noteId}`,
    title: source.body.content.split("\n")[0] || "New note", summary: source.body.content.split("\n").slice(1).join("\n"), updatedAt: source.updatedAt,
    source: { kind: "organization_note", organizationId, noteId: source.noteId } }))
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: { canEdit: true, canManage: true, folders: [] } }))
  await page.route("**/api/account/organization-document-library?**", route => {
    const userId = new URL(route.request().url()).searchParams.get("expectedUserId")
    return route.fulfill({ status: state.denied ? 403 : 200, json: { userId, organizationId, canEdit: true, documents: {}, policyEntries: [], policyProgramOptions: [], policyPeopleOptions: [], roadmapSections: [], publicSlug: null } })
  })
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({ json: { hasStorageAccess: false, files: [], quota: { usedBytes: 0, limitBytes: 1000000 } } }))
  await page.route("**/api/integrations/google-drive/connection?**", route => route.fulfill({ json: { ok: true, connection: { connected: false } } }))
  await page.route("**/api/integrations/google-drive/documents?**", route => route.fulfill({ json: { ok: true, documents: [] } }))
  await page.route("**/api/account/workspace-notes?**", route => route.fulfill({ status: state.denied ? 403 : 200, json: { notes: entries(), nextCursor: null } }))
  await page.route("**/__fixture/organization-note", async route => {
    const command = route.request().postDataJSON() as NoteSourceCommand
    state.requests.push(command)
    const failure = (code: "scope" | "unavailable" | "conflict", retryable = false) => route.fulfill({ json: { ok: false, code, retryable, error: code === "scope" ? "This note is no longer available." : code === "conflict" ? "This note changed. Load the latest version." : "Unable to confirm this request. Retry." } })
    if (state.denied) return failure("scope")
    if (command.action === "read") {
      state.reads++
      if (state.transientRead) return failure("unavailable")
      const value = structuredClone(notes.get(command.noteId))
      if (!value) return failure("scope")
      await state.gate
      return route.fulfill({ json: { ok: true, value: { ...value, canEdit: state.canEdit } } })
    }
    if (command.action === "list") return route.fulfill({ json: { ok: true, value: { notes: [], next: null } } })
    if (command.action === "versions" || command.action === "version") {
      const versions = [...receipts.values()].map(receipt => receipt.source).filter(source => source.noteId === command.noteId)
      if (!versions.length) return failure("scope")
      if (command.action === "version") {
        const prior = versions.find(source => source.revision === command.revision)
        return prior ? route.fulfill({ json: { ok: true, value: { organizationId, noteId: command.noteId, revision: prior.revision, body: prior.body } } }) : failure("scope")
      }
      const page = versions.map((source, index) => ({ version: index + 1, revision: source.revision, updatedAt: source.updatedAt })).reverse()
      return route.fulfill({ json: { ok: true, value: { organizationId, noteId: command.noteId, versions: page, next: null } } })
    }
    if (!state.canEdit) return failure("scope")
    const earlier = receipts.get(command.operationId)
    if (earlier) {
      if (notes.get(earlier.source.noteId)?.revision !== earlier.source.revision) {
        if (command.action === "create") return route.fulfill({ json: { ok: false, code: "conflict", retryable: false,
          error: "The created note changed. Read its current version.", recovery: { kind: "created_note", organizationId, noteId: earlier.source.noteId, operationId: command.operationId, originalRevision: earlier.receipt.revision } } })
        return failure("conflict")
      }
      return route.fulfill({ json: { ok: true, value: { ...earlier, replayed: true } } })
    }
    if (command.action === "save" && notes.get(command.noteId)?.revision !== command.expectedRevision) return failure("conflict")
    if (command.action === "create") state.createWrites++
    else state.saveWrites++
    const noteId = command.action === "create" ? id(100 + state.createWrites) : command.noteId
    const source: NoteSource = { organizationId, noteId, body: command.body, revision: revision(state.createWrites + state.saveWrites), updatedAt: "2026-11-15T12:00:00.000Z", canEdit: true }
    const value = { source, receipt: { organizationId, noteId, operationId: command.operationId, revision: source.revision }, replayed: false }
    notes.set(noteId, source); receipts.set(command.operationId, structuredClone(value))
    if (command.action === "create" ? state.loseCreate : state.loseSave) {
      state.loseCreate = false; state.loseSave = false
      await state.gate
      return route.abort("connectionreset")
    }
    await state.gate
    return route.fulfill({ json: { ok: true, value } })
  })
  await page.goto("/organization-note.html")
  const create = async () => {
    await page.getByRole("button", { name: "New", exact: true }).click()
    await page.getByRole("menuitem", { name: "Note", exact: true }).click()
  }
  const input = page.getByLabel("Note content", { exact: true })
  return { state, notes, create, input }
}

for (const mobile of [false, true]) test(`native note create/save/reopen preserves rich content without canvas (${mobile ? "mobile dark" : "desktop light"})`, async ({ page }) => {
  if (mobile) { await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: "dark" }) }
  const { state, notes, create, input } = await setup(page)
  await create()
  await expect(input).toBeEditable()
  await expect(page.getByRole("button", { name: "Delete note", exact: true })).toHaveCount(0)
  await input.fill("Garden meeting")
  await input.press("ControlOrMeta+a"); await input.press("ControlOrMeta+b")
  await expect.poll(() => [...notes.values()][0]?.body.html).toContain("<strong>Garden meeting</strong>")
  await page.getByRole("button", { name: "Close notes", exact: true }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "New", exact: true })).toBeFocused()
  await page.reload()
  const card = page.getByRole("button", { name: "Open Garden meeting", exact: true })
  await card.focus(); await card.press("Enter")
  await expect(input).toHaveText("Garden meeting")
  await expect(input.locator("strong")).toHaveText("Garden meeting")
  await expect(page.getByRole("button", { name: /Add .* to workspace/ })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(state.createWrites).toBe(1)
})

test("creation retries automatically and an uncertain save recovers its exact draft", async ({ page }) => {
  const { state, create, input } = await setup(page)
  state.loseCreate = true
  await create()
  await expect(input).toBeEditable()
  await expect(page.getByRole("button", { name: "Retry note creation", exact: true })).toHaveCount(0)
  const creates = state.requests.filter(command => command.action === "create")
  expect(creates).toHaveLength(2)
  expect(creates[0]).toEqual(creates[1])
  expect(state.createWrites).toBe(1)
  state.loseSave = true
  await input.fill("Keep my exact draft")
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("confirm")
  await input.fill("Newer words before confirmation")
  await page.getByRole("dialog").getByRole("button", { name: "Retry", exact: true }).click()
  await expect(page.getByRole("dialog").getByText("Saved", { exact: true })).toBeVisible()
  await expect(input).toHaveText("Newer words before confirmation")
  const saves = state.requests.filter(command => command.action === "save")
  expect(saves).toHaveLength(3)
  expect(saves[0]).toEqual(saves[1])
  expect(saves[2].operationId).not.toBe(saves[0].operationId)
  expect(saves[2].body.content).toBe("Newer words before confirmation")
  expect(state.saveWrites).toBe(2)
})

test("confirmed create denial stops automatic retries", async ({ page }) => {
  await page.clock.install()
  const { state, create, input } = await setup(page)
  state.canEdit = false
  await create()
  await expect(page.getByRole("alert").filter({ hasText: /^This note is no longer available\.$/ })).toBeVisible()
  await page.clock.runFor(2000)
  expect(state.requests.filter(command => command.action === "create")).toHaveLength(1)
  expect(state.createWrites).toBe(0)
  await expect(input).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Retry note creation", exact: true })).toHaveCount(0)
})

test("dirty note survives transient reads, obeys current read-only access and clears on confirmed denial", async ({ page }) => {
  const { state, create, input } = await setup(page)
  await create(); await expect(input).toBeEditable()
  state.transientRead = true
  await input.fill("Unsaved private words")
  const before = state.reads
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect.poll(() => state.reads).toBeGreaterThan(before)
  await expect(input).toHaveText("Unsaved private words")
  state.transientRead = false; state.canEdit = false
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect.poll(() => input.evaluate(element => (element as HTMLElement).isContentEditable)).toBe(false)
  await expect(input).toHaveText("Unsaved private words")
  state.denied = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(input).toHaveCount(0)
  await expect(page.getByRole("dialog")).not.toContainText("Unsaved private words")
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("no longer available")
})

test("late create and save completions cannot reopen or repopulate another actor's editor", async ({ page }) => {
  const { state, create, input } = await setup(page)
  let release = () => {}
  state.gate = new Promise<void>(resolve => { release = resolve })
  await create()
  await expect.poll(() => state.createWrites).toBe(1)
  await page.getByRole("button", { name: "New", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "Note", exact: true })).toBeDisabled()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Switch fixture actor" }).click()
  state.gate = null; release()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "Open New note", exact: true }).click()
  await expect(input).toBeEditable()
  state.gate = new Promise<void>(resolve => { release = resolve })
  await input.fill("Old actor pending text")
  await expect.poll(() => state.saveWrites).toBe(1)
  // A real application navigation unmounts the source owner; this fixture switch
  // exercises that same keyed boundary without claiming live auth acceptance.
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("main > div button:last-child")?.click())
  state.gate = null; release()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(input).toHaveCount(0)
})

test("confirmed denial fences both a delayed read and an already dispatched save", async ({ page }) => {
  const { state, create, input } = await setup(page)
  await create(); await expect(input).toBeEditable()
  let release = () => {}
  state.gate = new Promise<void>(resolve => { release = resolve })
  const reads = state.reads
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect.poll(() => state.reads).toBeGreaterThan(reads)
  await input.fill("Do not revive this private body")
  await expect.poll(() => state.saveWrites).toBe(1)
  state.denied = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(input).toHaveCount(0)
  state.gate = null; release()
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("no longer available")
  await expect(input).toHaveCount(0)
  await expect(page.getByRole("dialog")).not.toContainText("Do not revive this private body")
})

test("lost creation followed by another edit recovers the same current note after reload", async ({ page }) => {
  const { state, notes, create, input } = await setup(page)
  let release = () => {}
  state.gate = new Promise<void>(resolve => { release = resolve })
  state.loseCreate = true
  await create()
  await expect.poll(() => state.createWrites).toBe(1)
  const original = [...notes.values()][0]
  notes.set(original.noteId, { ...original, revision: revision(50), body: { content: "Accepted collaborator edit", html: "<p><strong>Accepted collaborator edit</strong></p>" } })
  state.transientRead = true
  state.gate = null
  release()
  await expect(page.getByRole("alert").filter({ hasText: /^Unable to confirm note creation\.$/ })).toBeVisible()
  await expect(page.getByRole("button", { name: "Retry note creation", exact: true })).toHaveCount(0)
  expect(state.requests.filter(command => command.action === "create")).toHaveLength(3)
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith("workspace:note-create:")).length)).toBe(1)
  state.transientRead = false
  await page.reload()
  await expect(input).toHaveText("Accepted collaborator edit")
  await expect(input.locator("strong")).toHaveText("Accepted collaborator edit")
  const creates = state.requests.filter(command => command.action === "create")
  expect(creates).toHaveLength(4)
  expect(creates.every(command => JSON.stringify(command) === JSON.stringify(creates[0]))).toBe(true)
  expect(state.createWrites).toBe(1)
  expect(state.saveWrites).toBe(0)
  expect(notes.get(original.noteId)?.revision).toBe(revision(50))
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith("workspace:note-create:")).length)).toBe(0)
})

test("selection assistance in a note dialog remains clickable and saves a reviewable version", async ({ page }) => {
  const { create, input, notes } = await setup(page)
  await create()
  await input.fill("We support neighborhood gardens.")
  await expect.poll(() => [...notes.values()][0]?.body.content).toBe("We support neighborhood gardens.")
  await input.evaluate(element => {
    const text = element.querySelector("p")!.firstChild!
    const range = document.createRange()
    const from = text.textContent!.indexOf("neighborhood")
    range.setStart(text, from)
    range.setEnd(text, from + "neighborhood".length)
    const selection = document.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event("selectionchange"))
  })
  await page.getByRole("button", { name: "Ask for changes" }).click()
  await page.getByRole("textbox", { name: "Requested changes" }).fill("Use community")
  await page.getByRole("button", { name: "Generate selection suggestion" }).click()
  await page.getByRole("button", { name: "Apply", exact: true }).click()
  await expect.poll(() => [...notes.values()][0]?.body.content).toBe("We support community gardens.")
  await page.getByRole("button", { name: "Discard selection suggestion" }).click()
  await page.getByRole("button", { name: "Version history" }).click()
  const history = page.getByRole("dialog", { name: "Note version history" })
  await history.getByRole("button", { name: /^Version 2 / }).click()
  await expect(history.getByRole("article")).toHaveText("We support neighborhood gardens.")
})
