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
async function setup(page: Page, seed?: { title: string; content: string }, source: Pick<RoadmapSection, "documentSource" | "driveSource"> = {}) {
  let saved = structuredClone({ ...(seed ? { ...section, title: seed.title, content: seed.content + section.content } : section), ...source }), writes = 0, attempts = 0, allowed = true, loseReply = false, driveReads = 0
  const requests: AiDocumentRequest[] = [], runs = new Map<string, AiDocumentProposal>()
  const revision = () => new Date(Date.parse(section.lastUpdated!) + 1000 * (writes + 1)).toISOString()
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
  await page.route("**/api/integrations/google-drive/roadmap-content?**", route => {
    driveReads++
    return route.fulfill({ json: { content: "<p>Remote source preview</p>" } })
  })
  await page.route("**/fixture/core-access", route => allowed
    ? route.fulfill({ json: { ...scope, canEdit: true } }) : route.fulfill({ status: 403, json: {} }))
  await page.route("**/__fixture/**", async route => {
    const path = new URL(route.request().url()).pathname
    const body = route.request().method() === "POST" ? route.request().postDataJSON() : {}
    if (path.endsWith("/state")) return route.fulfill({ json: { section: saved } })
    if (!allowed) return route.fulfill({ status: 403, json: { error: "Document source unavailable" } })
    if (path.endsWith("/quote")) return route.fulfill({ json: { maximumCredits: 25, tariffVersion: "fixture-only", account: { enabled: true, lots: [], history: [] } } })
    if (path.endsWith("/read")) return route.fulfill({ json: runs.get(body.id) })
    if (path.endsWith("/save")) {
      attempts++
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
  await page.goto("/")
  if (resolveCoreDocumentSource(source) === "editor") await expect(page.locator('[contenteditable="true"]').first()).toContainText("Manual commitments")
  else await expect(page.getByRole("button", { name: "Close document", exact: true })).toBeVisible()
  return { requests, runs, get driveReads() { return driveReads }, get saved() { return saved }, get writes() { return writes }, get attempts() { return attempts },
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
