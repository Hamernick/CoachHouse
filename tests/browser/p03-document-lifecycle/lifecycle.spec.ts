import { draftKey } from "../../../src/features/organization-document-collaboration/lib/draft-storage"
import { applyDocumentSteps } from "../../../src/features/organization-document-collaboration/lib"
import { documentSchema, serializeDocument } from "../../../src/features/organization-document-collaboration/lib/schema"
import type { DocumentSession, DocumentSyncInput } from "../../../src/features/organization-document-collaboration/types"
import { test, expect, type Page } from "@playwright/test"
import type { AiDocumentProposal, AiDocumentRequest } from "../../../src/features/workspace-ai/types"
import type { RoadmapSection } from "../../../src/lib/roadmap"
import { resolveCoreDocumentSource } from "../../../src/lib/roadmap/core-document-source"
import { section, scope, retained, retainedDrive } from "./actions"
import { opportunityApplicationSeed } from "../../../src/features/workspace-finance/lib/opportunity-application"
import { parseNsfApplicationInstructions } from "../../../src/features/workspace-finance/lib/application-instructions"
import { notice, now } from "../../acceptance/fixtures/opportunity-match-fixtures"

// Controlled transport only. Canonical action/SQL authorization is covered by
// the existing workspace-ai-save and disposable workspace-ai suites.
async function setup(page: Page, seed?: { title: string; content: string }, source: Pick<RoadmapSection, "documentSource" | "driveSource"> = {}, collaboration = false) {
  let saved = structuredClone({ ...(seed ? { ...section, title: seed.title, content: seed.content + section.content } : section), ...source }), writes = 0, attempts = 0, allowed = true, loseReply = false, driveReads = 0
  let session: DocumentSession | null = null, generations = 0, syncWrites = 0, syncCalls = 0
  let holdSync: Promise<void> | null = null, releaseSync = () => {}, heldSync = false, failSave = false, denyLive = false
  const requests: AiDocumentRequest[] = [], runs = new Map<string, AiDocumentProposal>()
  const revision = () => new Date(Date.parse(section.lastUpdated!) + 1000 * (writes + 1)).toISOString()
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
  await page.route("**/api/integrations/google-drive/roadmap-content?**", route => {
    driveReads++
    return route.fulfill({ json: { content: "<p>Remote source preview</p>" } })
  })
  await page.route("**/fixture/core-access", route => allowed
    ? route.fulfill({ json: { ...scope, canEdit: true } }) : route.fulfill({ status: 403, json: {} }))
  await page.route("**/api/account/document-presence", route => route.fulfill({ json: { participants: [] } }))
  await page.route("**/api/account/document-collaboration", async route => {
    const input = route.request().postDataJSON() as DocumentSyncInput
    syncCalls++
    if (holdSync) { heldSync = true; await holdSync; heldSync = false }
    if (!allowed || denyLive) return route.fulfill({ json: { code: "denied", error: "Access revoked. Local edits retained." } })
    if (resolveCoreDocumentSource(saved) !== "editor") return route.fulfill({ json: { code: "invalid", error: "Source changed" } })
    const invalidated = session && session.section_revision !== saved.lastUpdated && session.section_content !== saved.content
    if (input.generation && (invalidated || input.generation !== session?.generation))
      return route.fulfill({ json: { code: "external_change", error: "Document changed. Local edits retained." } })
    if (invalidated) session = null
    if (!session && input.initialDocument) {
      if (input.expectedRevision !== saved.lastUpdated) return route.fulfill({ json: { code: "external_change", error: "Revision changed" } })
      session = { generation: `generation-${++generations}`, version: 0, document: input.initialDocument, steps: [], section_revision: saved.lastUpdated, section_content: saved.content }
    }
    if (session && input.steps?.length && input.version === session.version) {
      session = applyDocumentSteps(session, input.steps, input.clientId)
      saved = { ...saved, content: serializeDocument(documentSchema.nodeFromJSON(session.document)), lastUpdated: revision() }
      session.section_revision = saved.lastUpdated
      session.section_content = saved.content
      syncWrites++
    }
    const projected = session && input.generation ? { ...session, steps: session.steps.slice(input.version) } : session
    return route.fulfill({ json: { section: saved, session: projected, participants: [], userId: scope.userId,
      capabilities: { canView: true, canEdit: true, canViewHistory: true, reason: "editable" } } })
  })
  await page.route("**/__fixture/**", async route => {
    const path = new URL(route.request().url()).pathname
    const body = route.request().method() === "POST" ? route.request().postDataJSON() : {}
    if (path.endsWith("/state")) return route.fulfill({ json: { section: saved } })
    if (!allowed) return route.fulfill({ status: 403, json: { error: "Document source unavailable" } })
    if (path.endsWith("/quote")) return route.fulfill({ json: { maximumCredits: 25, tariffVersion: "fixture-only", account: { enabled: true, lots: [], history: [] } } })
    if (path.endsWith("/read")) return route.fulfill({ json: runs.get(body.id) })
    if (path.endsWith("/save")) {
      attempts++
      if (failSave) return route.fulfill({ status: 503, json: { error: "Save unavailable" } })
      expect(body.sectionId).toBe(section.id)
      expect(body.expectedOrganizationId).toBe(scope.organizationId)
      expect(body.expectedUserId).toBe(scope.userId)
      const run = runs.get(body.aiRunId)
      if (run?.application?.saved_revision === saved.lastUpdated)
        return route.fulfill({ json: { section: saved, aiApplication: run.application, aiReplay: true } })
      if (body.expectedLastUpdated !== saved.lastUpdated || run?.application)
        return route.fulfill({ json: { error: "Document changed", code: "conflict", currentSection: saved } })
      saved = { ...saved, content: body.content, lastUpdated: revision(), isPublic: false }
      writes++
      if (run) run.application = { run_id: run.id, section_id: saved.id, saved_revision: saved.lastUpdated!, content_hash: "a".repeat(64), saved_at: saved.lastUpdated! }
      if (loseReply) { loseReply = false; return route.fulfill({ status: 503, json: { error: "Reply lost after commit" } }) }
      return route.fulfill({ json: { section: saved, ...(run ? { aiApplication: run.application } : {}) } })
    }
    return route.fulfill({ status: 404, json: { error: "Unconfigured data endpoint" } })
  })
  await page.route("**/api/workspace/ai/document", async route => {
    const request = route.request().postDataJSON() as AiDocumentRequest
    expect(request.target).toMatchObject({ ...scope, sectionId: saved.id, revision: saved.lastUpdated })
    expect(request).not.toHaveProperty("context")
    requests.push(request)
    const content = saved.content.replace("Improve this sentence.", request.reviseRunId ? "Neighbors grow food together." : "Neighbors grow food.")
    const run: AiDocumentProposal = { id: request.id, target: request.target, original: saved.content, content,
      status: "succeeded", credits: 5, maxCredits: 25, revisionSourceRunId: request.reviseRunId }
    runs.set(run.id, run)
    return route.fulfill({ json: { proposal: run } })
  })
  await page.goto(collaboration ? "/?collaboration" : "/")
  if (resolveCoreDocumentSource(source) === "editor") await expect(page.locator('[contenteditable="true"]').first()).toContainText("Manual commitments")
  else await expect(page.getByRole("button", { name: "Close document", exact: true })).toBeVisible()
  return { requests, runs, get generations() { return generations }, get syncWrites() { return syncWrites }, get syncCalls() { return syncCalls }, get heldSync() { return heldSync },
    hold: () => { holdSync = new Promise<void>(resolve => { releaseSync = resolve }) },
    release: () => { holdSync = null; releaseSync() }, failSave: (value: boolean) => { failSave = value }, denyLive: () => { denyLive = true }, get driveReads() { return driveReads }, get saved() { return saved }, get writes() { return writes }, get attempts() { return attempts },
    lose: () => { loseReply = true }, revoke: () => { allowed = false },
    collaborate: () => { saved = { ...saved, content: saved.content + "<p>Collaborator addition</p>", lastUpdated: revision() } },
  }
}
async function mode(page: Page, name = "Work on a document…") {
  await page.getByRole("button", { name: name === "Work on a document…" ? "Add files and more" : "Add Particle", exact: true }).click()
  await page.getByRole("button", { name, exact: true }).click()
}
async function generate(page: Page, prompt = "Improve only the opening sentence.") {
  await mode(page)
  await expect(page.getByRole("button", { name: /25 credits maximum/ })).toBeVisible()
  await page.getByRole("textbox", { name: "Ask AI about this document", exact: true }).fill(prompt)
  await page.getByRole("button", { name: "Generate document proposal", exact: true }).click()
  await expect(page.getByRole("button", { name: "Apply to editor", exact: true })).toBeVisible()
}
const planning = async (page: Page) => JSON.parse(await page.getByTestId("planning-state").textContent() ?? "{}")

test("document mode isolates planning draft, context, panel, submission and busy state", async ({ page }) => {
  const state = await setup(page)
  const before = await planning(page)
  expect(before.selected).toHaveLength(1)
  await mode(page)
  await page.getByRole("button", { name: "Toggle planning busy" }).click()
  const input = page.getByRole("textbox", { name: "Ask AI about this document", exact: true })
  await expect(input).toBeEnabled()
  await expect(page.getByText("Saved planning conversation", { exact: true })).not.toBeVisible()
  await input.fill("Only revise this document")
  await mode(page, "Return to planning")
  await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles", exact: true })).toHaveAttribute("contenteditable", "false")
  expect(await planning(page)).toMatchObject({ prompt: before.prompt, selected: before.selected, submitted: 0 })
  await page.getByRole("button", { name: "Toggle planning busy" }).click()
  await mode(page)
  await expect(input).toHaveValue("Only revise this document")
  await page.getByRole("button", { name: "Generate document proposal", exact: true }).click()
  await expect(page.getByRole("button", { name: "Apply to editor", exact: true })).toBeVisible()
  expect(state.requests.map(item => item.prompt)).toEqual(["Only revise this document"])
  expect(await planning(page)).toMatchObject({ prompt: before.prompt, selected: before.selected, submitted: 0 })
  await mode(page, "Return to planning")
  await expect(page.getByText("Saved planning conversation", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  expect((await planning(page)).submitted).toBe(1)
})

test("custom application document refines, applies, saves and reopens with manual HTML intact", async ({ page }) => {
  const state = await setup(page)
  await generate(page)
  expect(state.writes).toBe(0)
  await page.getByRole("button", { name: "Revise", exact: true }).click()
  await page.getByRole("textbox", { name: "Ask AI about this document", exact: true }).fill("Include together.")
  await page.getByRole("button", { name: "Generate document proposal", exact: true }).click()
  await expect(page.getByRole("region", { name: "AI document assistance" })).toContainText("Neighbors grow food together.")
  expect(state.requests[1].reviseRunId).toBe(state.requests[0].id)
  expect(state.writes).toBe(0)
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.writes).toBe(1)
  expect(state.saved).toMatchObject({ id: section.id, slug: section.slug, title: section.title, subtitle: section.subtitle, isPublic: false })
  expect(state.saved.content).toContain(retained)
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food together.")
  await expect(page.locator('[contenteditable="true"]').first().locator("strong")).toHaveText("Keep the volunteer schedule")
  await mode(page)
  await expect(page.getByRole("region", { name: "AI document assistance" }).getByRole("status")).toHaveText("Saved")
  expect(state.requests).toHaveLength(2)
  expect(state.writes).toBe(1)
})

test("uncertain save reload recovers the same run and one canonical write", async ({ page }) => {
  const state = await setup(page)
  await generate(page)
  state.lose()
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.attempts).toBe(1)
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food.")
  await mode(page)
  await expect(page.getByRole("region", { name: "AI document assistance" }).getByRole("status")).toHaveText("Saved")
  expect(state.writes).toBe(1)
  expect(state.requests).toHaveLength(1)
  expect(state.runs.get(state.requests[0].id)?.application?.section_id).toBe(section.id)
})

test("collaborator edit conflicts without discarding either document version", async ({ page }) => {
  const state = await setup(page)
  await generate(page)
  state.collaborate()
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeVisible()
  expect(state.writes).toBe(0)
  expect(state.saved.content).toContain("Collaborator addition")
  await page.getByRole("button", { name: "Close document", exact: true }).click()
  await page.getByRole("button", { name: "Reopen document", exact: true }).click()
  await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("region", { name: "Saved version" })).toContainText("Collaborator addition")
  await expect(dialog.getByRole("region", { name: "Your draft" })).toContainText("Neighbors grow food.")
  await dialog.getByRole("button", { name: "Discard draft and use saved", exact: true }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Collaborator addition")
  expect(state.writes).toBe(0)
})

test("source loss removes the editor and proposal before a save can occur", async ({ page }) => {
  const state = await setup(page)
  await generate(page)
  state.revoke()
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await expect(page.getByText("Document unavailable. Close and reopen to check access.", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Apply to editor", exact: true })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "AI document assistance" })).not.toContainText("Manual commitments")
  expect(state.writes).toBe(0)
})


test("P08 worksheet retains source requirements, unknown answers and manual HTML after refinement", async ({ page }) => {
  const url = "https://www.nsf.gov/funding/opportunities/circ-community/nsf23-589/solicitation"
  const instructions = parseNsfApplicationInstructions('<h1>NSF 23-589: Fictional fixture</h1><h3>V. Proposal Preparation And Submission Instructions</h3><h4>A. Proposal Preparation Instructions</h4><p>Describe your project. Limit: 15 pages.</p><h4>B. Budgetary Information</h4><p>Cost sharing is prohibited.</p><h3>VI. Review Procedures</h3><p>Review separately.</p>', url, "23-589", now)
  expect(instructions.state).toBe("available")
  const seed = opportunityApplicationSeed(notice(), instructions)
  const state = await setup(page, seed), original = state.saved.content
  await generate(page)
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.writes).toBe(1)
  expect(state.saved.content).toBe(original.replace("Improve this sentence.", "Neighbors grow food."))
  expect(state.saved.content).toContain('Source for R1: A. Proposal Preparation Instructions')
  expect(state.saved.content).toContain("Limit: 15 pages.")
  expect(state.saved.content).toContain("[needs information for R1:")
  expect(state.saved.content).toContain(retained)
  await page.reload()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toContainText("Limit: 15 pages.")
  await expect(editor).toContainText("[needs information for R1:")
  await expect(editor.locator(`a[href="${url}"]`).filter({ hasText: "Source for R1:" })).toHaveCount(1)
  expect(state.saved.id).toBe(section.id)
  expect(state.saved.title).toBe(seed.title)
  expect(state.writes).toBe(1)
})


test("inactive Drive reference permits local AI apply, save and reopen without provider reads", async ({ page }) => {
  const state = await setup(page, undefined, { documentSource: "editor", driveSource: retainedDrive })
  await generate(page)
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.writes).toBe(1)
  expect(state.saved).toMatchObject({ id: section.id, documentSource: "editor", driveSource: retainedDrive })
  expect(state.saved.content).toContain(retained)
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food.")
  await mode(page)
  await expect(page.getByRole("region", { name: "AI document assistance" }).getByRole("status")).toHaveText("Saved")
  expect(state.driveReads).toBe(0)
  expect(state.writes).toBe(1)
})

test("inactive Drive reference allows explicit collaborator conflict review and save", async ({ page }) => {
  const state = await setup(page, undefined, { documentSource: "editor", driveSource: retainedDrive })
  await generate(page)
  state.collaborate()
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("region", { name: "Saved version" })).toContainText("Collaborator addition")
  await expect(dialog.getByRole("region", { name: "Your draft" })).toContainText("Neighbors grow food.")
  expect(state.writes).toBe(0)
  await expect(dialog.getByRole("button", { name: "Save reviewed draft", exact: true })).toBeEnabled()
  await dialog.getByRole("button", { name: "Save reviewed draft", exact: true }).click()
  await expect.poll(() => state.writes).toBe(1)
  expect(state.saved).toMatchObject({ documentSource: "editor", driveSource: retainedDrive })
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food.")
  expect(state.driveReads).toBe(0)
})

for (const [name, source] of [
  ["legacy Drive", { driveSource: retainedDrive }],
  ["active Drive", { documentSource: "google_drive", driveSource: retainedDrive }],
  ["missing Drive metadata", { documentSource: "google_drive", driveSource: null }],
] as const) test(`${name} never exposes the retained local body or AI editor`, async ({ page }) => {
  const state = await setup(page, undefined, source)
  if (source.driveSource) await expect(page.getByText("Remote source preview", { exact: true })).toBeVisible()
  else await expect(page.getByText("Google Drive document unavailable. Choose another document to continue.", { exact: true })).toBeVisible()
  await expect(page.getByText("Manual commitments", { exact: true })).toHaveCount(0)
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(1) // Planning input only.
  await page.getByRole("button", { name: "Add files and more", exact: true }).click()
  await expect(page.getByRole("button", { name: "Work on a document…", exact: true })).toHaveCount(0)
  expect(state.requests).toHaveLength(0)
  expect(state.writes).toBe(0)
  if (source.driveSource) expect(state.driveReads).toBeGreaterThan(0)
  else expect(state.driveReads).toBe(0)
})


async function capturedApply(page: Page, proposal: AiDocumentProposal) {
  return page.evaluate(value => window.p03DocumentProbe.applyCaptured(value), proposal)
}

test("live document hands AI to canonical save, remounts after receipt, then resumes collaboration", async ({ page }) => {
  const state = await setup(page, undefined, { documentSource: "editor", driveSource: retainedDrive }, true)
  await generate(page)
  const generation = state.generations
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toContainText("Neighbors grow food.")
  await expect.poll(() => state.writes).toBe(1)
  await expect.poll(() => state.generations).toBeGreaterThan(generation)
  await expect(page.getByRole("region", { name: "AI document assistance" }).getByRole("status")).toHaveText("Saved")
  expect(state.syncWrites).toBe(0)
  expect(state.saved.content).toContain(retained)
  expect(state.saved.driveSource).toEqual(retainedDrive)
  await editor.press("ControlOrMeta+End")
  await editor.pressSequentially(" Manual follow-up")
  await expect.poll(() => state.syncWrites).toBe(1)
  await page.reload()
  await expect(editor).toContainText("Neighbors grow food.")
  await expect(editor).toContainText("Manual follow-up")
  expect(state.writes).toBe(1)
  expect(state.driveReads).toBe(0)
})

test("live document failed save stays reviewed and exact receipt retry survives reload", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  const generation = state.generations
  state.failSave(true)
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.attempts).toBeGreaterThan(0)
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food.")
  expect(state.generations).toBe(generation)
  expect(state.writes).toBe(0)
  state.failSave(false)
  state.lose()
  await expect.poll(() => state.writes, { timeout: 15000 }).toBe(1)
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Neighbors grow food.")
  await mode(page)
  await expect(page.getByRole("region", { name: "AI document assistance" }).getByRole("status")).toHaveText("Saved")
  await expect.poll(() => state.generations).toBeGreaterThan(generation)
  expect(state.writes).toBe(1)
  expect(state.requests).toHaveLength(1)
  expect(state.syncWrites).toBe(0)
})

test("live local edits reject a retained apply callback without losing content", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  await page.evaluate(() => window.p03DocumentProbe.capture())
  state.hold()
  const editor = page.locator('[contenteditable="true"]').first()
  await editor.press("ControlOrMeta+End")
  await editor.pressSequentially(" Unsaved local answer")
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(false)
  await expect(editor).toContainText("Unsaved local answer")
  expect(state.writes).toBe(0)
  state.release()
  await expect.poll(() => state.syncWrites).toBe(1)
})

test("live clean in-flight sync rejects replacement until the request completes", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  await page.evaluate(() => window.p03DocumentProbe.capture())
  state.hold()
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await expect.poll(() => state.heldSync).toBe(true)
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(false)
  expect(state.writes).toBe(0)
  state.release()
  await expect.poll(() => state.heldSync).toBe(false)
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect.poll(() => state.writes).toBe(1)
})

test("live revoked controller and unmounted editor reject retained apply callbacks", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  await page.evaluate(() => window.p03DocumentProbe.capture())
  state.denyLive()
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await expect(page.getByRole("alert")).toContainText("Access revoked")
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(false)
  await page.getByRole("button", { name: "Close document", exact: true }).click()
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(false)
  expect(state.writes).toBe(0)
})

test("live remote save conflicts with AI draft and explicit discard reopens canonical content", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  state.collaborate()
  await page.getByRole("button", { name: "Apply to editor", exact: true }).click()
  await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeVisible()
  expect(state.writes).toBe(0)
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("region", { name: "Saved version" })).toContainText("Collaborator addition")
  await expect(dialog.getByRole("region", { name: "Your draft" })).toContainText("Neighbors grow food.")
  await dialog.getByRole("button", { name: "Discard draft and use saved", exact: true }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Collaborator addition")
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Collaborator addition")
  expect(state.writes).toBe(0)
})


test("live recovery refuses AI replacement until the earlier draft is explicitly resolved", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  await page.getByRole("button", { name: "Close document", exact: true }).click()
  const draft = { schema: 1, actorId: scope.userId, organizationId: scope.organizationId, sectionId: section.id,
    clientId: "earlier-tab", generation: null, version: 0, savedAt: Date.now(), content: "<p>Earlier local answer</p>", budgetRows: [] }
  const key = draftKey(draft)
  await page.evaluate(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), { key, draft })
  await page.getByRole("button", { name: "Reopen document", exact: true }).click()
  await expect(page.getByRole("button", { name: "Restore earlier draft", exact: true })).toBeEnabled()
  await page.evaluate(() => window.p03DocumentProbe.capture())
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(false)
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toContain("Earlier local answer")
  expect(state.writes).toBe(0)
  await page.getByRole("button", { name: "Keep saved document", exact: true }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Manual commitments")
  expect(await capturedApply(page, state.runs.get(state.requests[0].id)!)).toBe(true)
  await expect.poll(() => state.writes).toBe(1)
})

test("live failed proposal admission releases the clean editor without saving", async ({ page }) => {
  const state = await setup(page, undefined, {}, true)
  await generate(page)
  await page.evaluate(() => window.p03DocumentProbe.capture())
  const proposal = state.runs.get(state.requests[0].id)!
  expect(await capturedApply(page, { ...proposal, target: { ...proposal.target, userId: "another-actor" } })).toBe(false)
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Improve this sentence.")
  expect(state.writes).toBe(0)
  expect(await capturedApply(page, proposal)).toBe(true)
  await expect.poll(() => state.writes).toBe(1)
})
