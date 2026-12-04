import { expect, test, type Page } from "@playwright/test"
import type { ResearchRequest, ResearchResult } from "../../../src/features/workspace-ai/research-types"

async function setup(page: Page, open = true, branches = false, planTitle = "Open community garden", visiblePlacement = false) {
  const runs = new Map<string, ResearchResult>()
  await page.route("**/api/workspace-ai/research", async route => {
    const request = route.request().postDataJSON() as ResearchRequest
    expect(request.target).toMatchObject({ mode: "new_objective", canvasId: null, revision: 0 })
    expect(request.target).not.toHaveProperty("objectiveId")
    const result: ResearchResult = { runId: request.id, target: request.target, title: planTitle, summary: "Confirm a site before arranging volunteers.",
      questions: [], decisions: [], removeReferences: [], sources: [], items: [
        { key: "site", title: "Confirm the site", kind: "note", description: "Check access and availability.", referenceId: null, evidenceIds: [], dependsOn: [] },
        { key: "volunteers", title: "Arrange volunteers", kind: "note", description: "Invite the team after site confirmation.", referenceId: null, evidenceIds: [], dependsOn: ["site"] },
      ] }
    if (branches) {
      result.items[0].kind = "decision"
      result.items[0].title = "Assess Limited Pilot Readiness"
      result.items[1].title = "Resolve Priority Evidence Gaps"
      result.items[1].dependsOn = []
      result.decisions = [{ itemKey: "site", outcomes: [{ key: "yes", label: "Available", next: ["volunteers"] }, { key: "no", label: "Unavailable", next: [] }] }]
    }
    runs.set(request.id, result)
    await page.evaluate(result => localStorage.setItem(`revision-result:${result.runId}`, JSON.stringify(result)), result)
    await route.fulfill({ json: { run: { version: 1, resultRevision: 1, applicability: "review_required", id: result.runId, credits: null, status: "succeeded", result } } })
  })
  await page.route("**/__fixture/revision-read", route => route.fulfill({ json: { run: { version: 1, resultRevision: 1, applicability: "review_required", id: route.request().postDataJSON().id, credits: null, status: "succeeded", result: runs.get(route.request().postDataJSON().id) } } }))
  await page.route("**/__fixture/revision-history", route => route.fulfill({ json: { runs: [...runs.values()].map(result => ({ id: result.runId, status: "succeeded", created_at: "2026-10-30T10:00:00Z" })) } }))
  await page.goto(visiblePlacement ? "/?revisions&new-objective&visible-placement" : "/?revisions&new-objective")
  if (open) {
    await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a community garden")
    await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).press("Enter")
    await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles" })).toBeFocused()
  }
  return runs
}
const state = async (page: Page) => JSON.parse(await page.getByTestId("revision-state").textContent() ?? "{}")
async function generate(page: Page) {
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a community garden")
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
}

test("blank board previews, recovers and saves one pending plan; owner reviews and edits", async ({ page }) => {
  const runs = await setup(page, true, false, "Improve Community Program Delivery")
  expect((await state(page)).particles).toEqual([])
  await generate(page)
  expect((await state(page)).particles).toEqual([])
  await expect(page.getByText("After: Confirm the site")).toBeVisible()
  await page.reload()
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a community garden")
    await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).press("Enter")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
  expect(runs.size).toBe(1)
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles" })).toBeFocused()
  const saved = await state(page), objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(saved.particles).toHaveLength(3)
  expect(objective.data.planning.plans).toEqual([])
  expect(objective.data.planning.proposals[0].status).toBe("pending")
  await page.reload()
  expect((await state(page)).particles).toHaveLength(3)
  await page.setViewportSize({ width: 320, height: 900 })
  const objectiveButton = page.getByRole("button", { name: "Improve Community Program Delivery Not started", exact: true })
  await objectiveButton.focus(); await objectiveButton.press("Enter")
  const objectiveTitle = objectiveButton.locator('span[title="Improve Community Program Delivery"]')
  expect((await objectiveTitle.boundingBox())!.width).toBeGreaterThan(170)
  expect(await objectiveTitle.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  const objectiveOptions = page.getByRole("button", { name: "Options for Improve Community Program Delivery", exact: true }).first()
  expect((await objectiveOptions.boundingBox())!.width).toBe(28)
  expect((await objectiveOptions.locator("svg").boundingBox())!.width).toBe(14)
  await objectiveButton.locator("xpath=ancestor::li[1]").screenshot({ path: ".tmp/ch-hosted-staging-20261103/ui-cleanup-objective-row.png" })
  const planTitle = page.getByRole("button", { name: "Improve Community Program Delivery", exact: true })
  const accept = page.getByRole("button", { name: "Accept Improve Community Program Delivery", exact: true })
  const titleBox = (await planTitle.boundingBox())!, acceptBox = (await accept.boundingBox())!
  expect(titleBox.width).toBeGreaterThan(200)
  expect(acceptBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height)
  expect(acceptBox.width).toBeLessThanOrEqual(28)
  expect(acceptBox.height).toBeLessThanOrEqual(28)
  await expect(planTitle).not.toContainText("Proposed")
  await page.locator('[data-proposal="true"]').screenshot({ path: ".tmp/ch-hosted-staging-20261103/ui-cleanup-plan-actions.png" })
  await accept.click()
  await expect.poll(async () => (await state(page)).particles.find((p: { type: string }) => p.type === "objective").data.planning.plans.length).toBe(1)
  await page.getByRole("button", { name: "Options for Improve Community Program Delivery", exact: true }).first().click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  const title = page.getByRole("textbox", { name: "Plan title" })
  await title.fill("Garden opening")
  await title.press("Enter")
  await page.reload()
  expect((await state(page)).particles.find((p: { type: string }) => p.type === "objective").title).toBe("Garden opening")
  expect(runs.size).toBe(1)
})

test("member staging keeps approval separate; concurrent board edits block stale application", async ({ page }) => {
  await setup(page)
  await page.getByRole("button", { name: "Use member role" }).click()
  await generate(page)
  await page.getByRole("button", { name: "Add unrelated note" }).click()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  expect((await state(page)).particles.map((p: { type: string }) => p.type)).toEqual(["activity"])
})

test("mobile preview fits, and discard leaves the board empty", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await generate(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "Discard", exact: true }).click()
  expect((await state(page)).particles).toEqual([])
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles" })).toBeFocused()
})


test("composer hands off the exact objective without spending; save clears it and returns focus", async ({ page }) => {
  const runs = await setup(page, false)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Open a community garden")
  const before = await input.boundingBox()
  await input.press("Enter")
  await expect.poll(async () => (await input.boundingBox())?.y).toBe(before!.y)
  await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles" })).toHaveText("Open a community garden")
  await expect(page.getByRole("textbox", { name: "Plan an objective or search Particles" })).toBeFocused()
  await expect(input).toBeEnabled()
  await expect(page.getByRole("textbox")).toHaveCount(1)
  expect(runs.size).toBe(0)
  expect((await state(page)).particles).toEqual([])
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect(input).toBeEnabled()
  await expect(input).toBeEmpty()
  await expect(input).toBeFocused()
  expect(runs.size).toBe(1)
  expect((await state(page)).particles).toHaveLength(3)
})

test("closing a preview returns edited request text; multiline and long requests remain intact", async ({ page }) => {
  const runs = await setup(page, false)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Open a garden")
  await input.press("Shift+Enter")
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  await input.press("Enter")
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a garden with our neighbors")
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await expect(input).toHaveText("Open a garden with our neighbors")
  await expect(input).toBeFocused()
  await input.fill("x".repeat(2001))
  await input.press("Enter")
  await expect(page.getByText("Keep the objective under 2,000 characters.")).toBeVisible()
  await expect(input).toHaveText("x".repeat(2001))
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  expect(runs.size).toBe(0)
})

test("manual commands and slash search bypass planning; unavailable AI retains ordinary search", async ({ page }) => {
  const runs = await setup(page, false)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("/calendar")
  await input.press("Enter")
  await expect(page.getByTestId("composer-search")).toHaveText("Content Calendar")
  await input.fill("create resource Venue")
  await input.press("Enter")
  await expect(input).toBeEmpty()
  expect((await state(page)).particles.map((p: { title: string }) => p.title)).toEqual(["Venue"])
  await input.fill("create resource")
  await input.press("Enter")
  await expect(page.getByText("Use: create objective", { exact: false })).toBeVisible()
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  await page.getByRole("button", { name: "Toggle planning availability" }).click()
  const fallback = page.getByRole("textbox", { name: "Search Particles or enter a command" })
  await fallback.fill("Venue")
  await fallback.press("Enter")
  await expect(page.getByTestId("composer-search")).toHaveText("Venue")
  expect(runs.size).toBe(0)
})


test("edit preview, recheck sources, keep edits after failed save, then persist one pending plan", async ({ page }) => {
  const runs = await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.getByRole("textbox", { name: "Plan title", exact: true }).fill("Neighbors garden")
  await page.getByRole("textbox", { name: "Summary", exact: true }).fill("Start with a safe, accessible site.")
  await page.getByRole("textbox", { name: "Item 1 title", exact: true }).fill("Call the site owner")
  await page.getByRole("textbox", { name: "Item 1 details", exact: true }).fill("Ask about access on Friday.")
  expect((await state(page)).particles).toEqual([])
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(page.getByRole("textbox", { name: "Plan title", exact: true })).toHaveValue("Neighbors garden")
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await expect(page.getByRole("group", { name: "Unsaved preview edits" })).toBeVisible()
  await page.getByRole("button", { name: "Keep editing", exact: true }).click()
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  await expect(page.getByText("After: Call the site owner", { exact: true })).toBeVisible()
  await page.evaluate(() => localStorage.setItem("revision-fail-next-save", "1"))
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await page.getByRole("button", { name: "Check status", exact: true }).click()
  await expect(page.getByText("Neighbors garden", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Edit preview", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  await page.reload()
  const saved = await state(page)
  const objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(objective.title).toBe("Neighbors garden")
  expect(objective.description).toBe("Start with a safe, accessible site.")
  expect(objective.data.planning.proposals[0].status).toBe("pending")
  expect(saved.particles.some((p: { title: string; description: string }) => p.title === "Call the site owner" && p.description === "Ask about access on Friday.")).toBe(true)
  expect(runs.size).toBe(1)
  expect([...runs.values()][0].title).toBe("Open community garden")
})

test("blank edits cannot save; explicit discard preserves the original run and leaves the board empty", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.getByRole("textbox", { name: "Plan title", exact: true }).fill("   ")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  await expect(page.getByRole("alert")).toHaveText("Give the plan and each item a title.")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await page.getByRole("button", { name: "Discard edits", exact: true }).click()
  expect((await state(page)).particles).toEqual([])
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("revision-result:")).map(([, value]) => JSON.parse(value).title))).toEqual(["Open community garden"])
})

test("confirmed application clears the old edit draft before the next run", async ({ page }) => {
  const runs = await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.getByRole("textbox", { name: "Plan title", exact: true }).fill("Previously submitted edits")
  await page.evaluate(() => localStorage.setItem("revision-fail-next-save", "1"))
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await page.route("**/__fixture/revision-read", route => route.fulfill({ json: { run: { version: 1, resultRevision: 1, applicability: "already_applied", id: route.request().postDataJSON().id, credits: null, status: "succeeded", result: null, appliedObjectiveId: "00000000-0000-4000-8000-000000000999" } } }))
  await page.getByRole("button", { name: "Check status", exact: true }).click()
  await expect(page.getByText("Proposal already added. Reload the workspace to see it.", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await expect(page.getByRole("group", { name: "Unsaved preview edits" })).toHaveCount(0)
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a community garden")
    await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).press("Enter")
  await generate(page)
  await expect(page.getByText("Open community garden", { exact: true })).toBeVisible()
  expect(runs.size).toBe(2)
})


test("edit prerequisites with keyboard, recover a cycle, then save and reload the new links", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const runs = await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.locator("summary").filter({ hasText: "Prerequisites (0)" }).click()
  const first = page.getByRole("group", { name: "Prerequisites for item 1", exact: true }).getByRole("checkbox", { name: "Arrange volunteers" })
  await first.focus(); await first.press("Space")
  await expect(page.getByRole("alert")).toContainText("cycle")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  expect((await state(page)).particles).toEqual([])
  await page.locator("summary").filter({ hasText: "Prerequisites (1)" }).last().click()
  await page.getByRole("group", { name: "Prerequisites for item 2", exact: true }).getByRole("checkbox", { name: "Confirm the site" }).uncheck()
  await expect(page.getByRole("alert")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeEnabled()
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  await expect(page.getByText("After: Arrange volunteers", { exact: true })).toBeVisible()
  await expect(page.getByText("After: Confirm the site", { exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  await page.reload()
  const saved = await state(page)
  const objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(objective.data.planning.proposals[0]).toMatchObject({ status: "pending", links: [{
    source: saved.particles.find((p: { title: string }) => p.title === "Arrange volunteers").id,
    target: saved.particles.find((p: { title: string }) => p.title === "Confirm the site").id,
  }] })
  expect([...runs.values()][0].items[1].dependsOn).toEqual(["site"])
})

test("add and remove preview items, undo connections, then save and reload without another AI call", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const runs = await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.getByRole("button", { name: "Remove item 1", exact: true }).click()
  await expect(page.getByRole("button", { name: "Undo removal", exact: true })).toBeFocused()
  await expect(page.getByRole("textbox", { name: "Item 1 title", exact: true })).toHaveValue("Arrange volunteers")
  await page.getByRole("button", { name: "Undo removal", exact: true }).press("Enter")
  await expect(page.getByRole("textbox", { name: "Item 1 title", exact: true })).toBeFocused()
  await expect(page.locator("summary").filter({ hasText: "Prerequisites (1)" })).toHaveCount(1)
  await page.getByRole("button", { name: "Remove item 1", exact: true }).click()
  await page.getByRole("button", { name: "Add item", exact: true }).click()
  const added = page.getByRole("textbox", { name: "Item 2 title", exact: true })
  await expect(added).toBeFocused()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  await added.fill("Prepare supplies")
  await page.getByRole("textbox", { name: "Item 2 details", exact: true }).fill("Our team will gather materials.")
  await page.locator("summary").last().click()
  await page.getByRole("group", { name: "Prerequisites for item 2", exact: true }).getByRole("checkbox", { name: "Arrange volunteers" }).check()
  await page.getByRole("button", { name: "Remove item 2", exact: true }).click()
  await page.getByRole("button", { name: "Undo removal", exact: true }).click()
  await expect(added).toHaveValue("Prepare supplies")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect((await state(page)).particles).toEqual([])
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(added).toHaveValue("Prepare supplies")
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  await expect(page.getByText("Confirm the site", { exact: true })).toHaveCount(0)
  await expect(page.getByText("Prepare supplies", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  await page.reload()
  const saved = await state(page)
  const objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(objective.data.planning.proposals[0]).toMatchObject({ status: "pending", links: [{
    source: saved.particles.find((p: { title: string }) => p.title === "Arrange volunteers").id,
    target: saved.particles.find((p: { title: string }) => p.title === "Prepare supplies").id,
  }] })
  expect(saved.particles.some((p: { title: string }) => p.title === "Confirm the site")).toBe(false)
  expect(runs.size).toBe(1)
  expect([...runs.values()][0].items.map(item => item.key)).toEqual(["site", "volunteers"])
})

test("empty preview stays editable and can recover with a manual item", async ({ page }) => {
  await setup(page)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.getByRole("button", { name: "Remove item 1", exact: true }).click()
  await page.getByRole("button", { name: "Remove item 1", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveText("Keep at least one item in this preview.")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  await page.getByRole("button", { name: "Add item", exact: true }).click()
  await page.getByRole("textbox", { name: "Item 1 title", exact: true }).fill("Start with a team meeting")
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(2)
})


test("edit decision branches, recover invalid labels, and save conditional links without resolving the decision", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const runs = await setup(page, true, true)
  await generate(page)
  await page.getByRole("button", { name: "Edit preview", exact: true }).click()
  await page.locator("summary").filter({ hasText: "Branches (2)" }).click()
  const yes = page.getByRole("textbox", { name: "Outcome 1", exact: true })
  await yes.fill("Unavailable")
  await expect(page.getByRole("alert")).toHaveText("Give each outcome a distinct label.")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  await yes.fill("Confirmed")
  const first = page.getByRole("group", { name: "Next items for outcome 1", exact: true })
  await first.getByRole("checkbox", { name: "Resolve Priority Evidence Gaps" }).uncheck()
  await expect(first.getByText("This path ends here.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Remove item 2", exact: true })).toBeEnabled()
  const second = page.getByRole("group", { name: "Next items for outcome 2", exact: true })
  const destination = second.getByRole("checkbox", { name: "Resolve Priority Evidence Gaps" })
  await destination.focus(); await destination.press("Space")
  await expect(page.getByRole("button", { name: "Remove item 2", exact: true })).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  // Authorized rechecks remount disclosures; the parent draft must survive.
  await page.locator("summary").filter({ hasText: "Branches (2)" }).click()
  await expect(yes).toHaveValue("Confirmed")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "Review changes", exact: true }).click()
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  await page.reload()
  const saved = await state(page)
  const decision = saved.particles.find((p: { type: string }) => p.type === "decision")
  expect(decision.data).toMatchObject({ selectedOutcome: null, outcomes: [{ id: "yes", label: "Confirmed" }, { id: "no", label: "Unavailable" }] })
  const objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(objective.data.planning.proposals[0]).toMatchObject({ status: "pending", links: [{ source: decision.id, target: saved.particles.find((p: { title: string }) => p.title === "Resolve Priority Evidence Gaps").id, outcome: "no" }] })
  await page.setViewportSize({ width: 320, height: 900 })
  const objectiveButton = page.getByRole("button", { name: "Open community garden Not started", exact: true })
  await objectiveButton.click()
  const planButton = page.getByRole("button", { name: "Open community garden", exact: true })
  if (await planButton.getAttribute("aria-expanded") === "false") await planButton.click()
  const member = page.locator('button[title="Resolve Priority Evidence Gaps"]')
  const title = member.locator("[data-plan-member-title]")
  const status = member.locator("[data-branch-state-label]")
  await expect(title).toBeVisible()
  await expect(status).toHaveText("Needs decision")
  const titleBox = (await title.boundingBox())!, statusBox = (await status.boundingBox())!
  expect(titleBox.width).toBeGreaterThan(120)
  expect(statusBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height)
  expect(await member.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  const options = page.getByRole("button", { name: "Options for Resolve Priority Evidence Gaps", exact: true })
  expect((await options.boundingBox())!.width).toBe(28)
  expect((await options.locator("svg").boundingBox())!.width).toBe(14)
  await member.locator("xpath=ancestor::li[1]").screenshot({ path: ".tmp/ch-hosted-staging-20261103/ui-cleanup-plan-row.png" })
  expect(runs.size).toBe(1)
  expect([...runs.values()][0].decisions![0].outcomes[0]).toEqual({ key: "yes", label: "Available", next: ["volunteers"] })
})


test("dragging a generated plan preserves connections and canvas coordinates across reload", async ({ page }) => {
  const runs = await setup(page)
  await generate(page)
  const add = page.getByRole("button", { name: "Add whole plan to canvas", exact: true })
  await expect(add).toHaveAttribute("draggable", "true")
  await add.dragTo(page.getByTestId("research-drop-canvas").locator(".react-flow__pane"), { targetPosition: { x: 120, y: 180 } })
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  const saved = await state(page), objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  expect(objective.position).toEqual({ x: 160, y: 300 })
  expect(objective.positionMode).toBe("manual")
  expect(objective.data.planning.proposals[0].links).toHaveLength(1)
  expect(objective.data.planning.proposals[0].status).toBe("pending")
  await page.reload()
  expect((await state(page)).particles).toEqual(saved.particles)
  expect(runs.size).toBe(1)
})

test("an interrupted Add keeps the preview and retries without generating again", async ({ page }) => {
  const runs = await setup(page)
  await generate(page)
  await page.evaluate(() => localStorage.setItem("revision-fail-next-save", "1"))
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect(page.getByText("Plan was not confirmed. Retry adding it to check the saved result.")).toBeVisible()
  expect((await state(page)).particles).toHaveLength(0)
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  expect(runs.size).toBe(1)
})

test("canceling a generated-plan drag does not add anything", async ({ page }) => {
  await setup(page)
  await generate(page)
  const add = page.getByRole("button", { name: "Add whole plan to canvas", exact: true })
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await add.dispatchEvent("dragstart", { dataTransfer: transfer })
  await add.dispatchEvent("dragend", { dataTransfer: transfer })
  await page.getByTestId("research-drop-canvas").locator(".react-flow__pane").dispatchEvent("drop", { dataTransfer: transfer, clientX: 120, clientY: 180 })
  expect((await state(page)).particles).toHaveLength(0)
  await expect(add).toBeEnabled()
})


test("natural create requests enter planning without creating a manual card", async ({ page }) => {
  const runs = await setup(page, false)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const prompt = "Create a small plan for our community workshop and connect the next steps."
  await input.fill(prompt)
  await input.press("Enter")
  await expect(page.getByRole("button", { name: "Generate plan", exact: true })).toBeEnabled()
  await expect(input).toHaveText(prompt)
  expect((await state(page)).particles).toHaveLength(0)
  expect(runs.size).toBe(0)
})


test("Add places a plan clear of the anchored chat and reveals its root without changing zoom", async ({ page }) => {
  const runs = await setup(page, false, false, undefined, true)
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).fill("Open a community garden")
  await page.getByRole("textbox", { name: "Plan an objective or search Particles" }).press("Enter")
  await generate(page)
  const viewport = page.locator(".react-flow__viewport")
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(3)
  const saved = await state(page), objective = saved.particles.find((p: { type: string }) => p.type === "objective")
  const root = page.locator(`[data-id="${objective.id}"]`)
  await expect(root).toBeInViewport({ ratio: 0.9 })
  await expect(viewport).toHaveAttribute("style", /scale\(0.5\)/)
  const chat = await page.locator('[data-workspace-canvas-chat="true"]').boundingBox()
  for (const item of saved.particles) {
    const box = await page.locator(`[data-id="${item.id}"]`).boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x + box!.width <= chat!.x || box!.x >= chat!.x + chat!.width || box!.y + box!.height <= chat!.y || box!.y >= chat!.y + chat!.height).toBe(true)
  }
  await page.reload()
  expect((await state(page)).particles).toEqual(saved.particles)
  expect(runs.size).toBe(1)
})

test("chat adds a card clear of the composer and animates its entrance", async ({ page }) => {
  await setup(page, false, false, undefined, true)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await expect(input).toBeInViewport()
  await page.evaluate(() => {
    document.addEventListener("animationstart", event => {
      const target = event.target
      if (target instanceof HTMLElement && target.matches("[data-particle-id].workspace-card-drag-handle")) {
        target.dataset.testEntrance = event.animationName
      }
    })
  })
  const chat = page.locator("[data-workspace-canvas-chat]")
  const add = async (command: string, title: string) => {
    await input.fill(command)
    await input.press("Enter")
    const card = page.locator(`[data-particle-size][data-particle-title="${title}"]`)
    await expect(card).toBeInViewport({ ratio: 0.9 })
    await expect.poll(async () => {
      const compose = (await chat.boundingBox())!, node = (await card.boundingBox())!
      return Math.max(compose.x - node.x - node.width, node.x - compose.x - compose.width, compose.y - node.y - node.height, node.y - compose.y - compose.height)
    }).toBeGreaterThan(10)
    return card
  }
  const objective = await add("create objective Open the garden", "Open the garden")
  await expect(objective).toHaveAttribute("data-test-entrance", "enter")
  const original = (await state(page)).particles[0].position
  await page.emulateMedia({ reducedMotion: "reduce" })
  const resource = await add("create resource Volunteer roster", "Volunteer roster")
  await expect(resource).toHaveCSS("animation-name", "none")
  const saved = (await state(page)).particles
  expect(saved).toHaveLength(2)
  expect(saved[0].position).toEqual(original)
  await page.reload()
  expect((await state(page)).particles).toEqual(saved)
})

test("anchored chat pans and scales with the canvas, stays non-draggable, and remains reachable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await setup(page, false, false, undefined, true)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Open a community garden")
  await input.press("Enter")
  await generate(page)
  const chat = page.locator('[data-workspace-canvas-chat="true"]')
  const viewport = page.locator(".react-flow__viewport")
  await expect(page.getByRole("button", { name: "Minimize chat", exact: true })).toBeVisible()
  await expect.poll(() => chat.evaluate(el => parseFloat(el.style.getPropertyValue("--workspace-chat-panel-height")))).toBeGreaterThan(0)
  const initialPanelHeight = await chat.evaluate(el => parseFloat(el.style.getPropertyValue("--workspace-chat-panel-height")))
  await page.screenshot({ path: ".tmp/chatbar-size-visible.png" })
  const geometry = () => page.evaluate(() => {
    const chat = document.querySelector<HTMLElement>('[data-workspace-canvas-chat="true"]')!
    const box = chat.getBoundingClientRect()
    const frame = document.querySelector(".react-flow")!.getBoundingClientRect()
    const transform = new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform)
    return {
      x: (parseFloat(chat.style.left) - frame.x - transform.e) / transform.a,
      y: (parseFloat(chat.style.top) - frame.y - transform.f) / transform.a,
      width: box.width / transform.a,
      zoom: transform.a,
    }
  })
  const initial = await geometry()
  const expectAnchored = async (expected = initial) => {
    await expect.poll(async () => {
      const current = await geometry()
      return Math.max(...(["x", "y", "width"] as const).map(key => Math.abs(current[key] - expected[key])))
    }).toBeLessThan(1)
  }
  const readZoom = async () => (await geometry()).zoom
  await input.fill("Keep this follow-up editable")
  const beforeDrag = await viewport.getAttribute("style")
  const box = (await chat.boundingBox())!
  await expect(chat).toHaveAttribute("draggable", "false")
  await page.mouse.move(box.x + 8, box.y + box.height - 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 48, box.y + box.height - 48, { steps: 8 })
  await page.mouse.up()
  await expect(viewport).toHaveAttribute("style", beforeDrag!)
  await expectAnchored()

  const beforePan = await viewport.getAttribute("style")
  await page.mouse.move(1040, 780)
  await page.mouse.down()
  await page.mouse.move(1040, 430, { steps: 12 })
  await page.mouse.up()
  await expect(viewport).not.toHaveAttribute("style", beforePan!)
  await expectAnchored()
  await page.mouse.move(1040, 430)
  await page.mouse.down()
  await page.mouse.move(1040, 780, { steps: 12 })
  await page.mouse.up()
  await expectAnchored()

  const beforeZoom = await readZoom()
  await page.mouse.move(1040, 430)
  await page.mouse.wheel(0, -250)
  await expect.poll(readZoom).toBeGreaterThan(beforeZoom)
  await expectAnchored()
  const zoomedIn = await readZoom()
  await page.mouse.wheel(0, 400)
  await expect.poll(readZoom).toBeLessThan(zoomedIn)
  await expectAnchored()
  await page.mouse.move(1040, 780)
  await page.mouse.down()
  await page.mouse.move(1040, 300, { steps: 12 })
  await page.mouse.up()
  await expectAnchored()
  expect(await readZoom()).toBeLessThan(1)
  const returnToChat = page.getByRole("button", { name: "Return to chat", exact: true })
  await expect(returnToChat).toBeVisible()
  await returnToChat.click()
  await expect(input).toBeFocused()
  await expect(input).toBeInViewport()
  await expect(input).toHaveText("Keep this follow-up editable")
  await expect.poll(readZoom).toBeCloseTo(2 / 3, 5)
  await expect(returnToChat).toHaveCount(0)
  await expectAnchored()
  const reopened = (await chat.boundingBox())!
  expect(reopened.width).toBeCloseTo(768, 0)
  expect(reopened.height).toBeGreaterThan(700)
  expect(reopened.y).toBeGreaterThan(48)
  expect(reopened.y + reopened.height).toBeLessThan(950)

  const painted = (await page.locator('[data-workspace-canvas-chat][data-workspace-canvas-occluder]').boundingBox())!
  expect(painted).toEqual(await chat.boundingBox())
  await page.setViewportSize({ width: 1100, height: 600 })
  await expect.poll(() => chat.evaluate(el => parseFloat(el.style.getPropertyValue("--workspace-chat-panel-height")))).toBeLessThan(initialPanelHeight)
  const resized = await geometry()
  await page.mouse.move(1040, 500)
  await page.mouse.down()
  await page.mouse.move(1040, 300, { steps: 8 })
  await page.mouse.up()
  await expectAnchored(resized)
})

for (const touch of [false, true]) {
  test.describe(`Return control with ${touch ? "touch and reduced motion" : "desktop motion"}`, () => {
    test.use({ hasTouch: touch })
    test("tracks the canvas edge while panning and keeps its hit region stable while morphing", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: touch ? "reduce" : "no-preference" })
      expect(await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(touch)
      await setup(page, false, false, undefined, true)
      const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
      await input.fill("Keep this draft when returning")
      // Mark the obstacle without changing the canvas chat’s positioning ancestor.
      await page.locator("main").evaluate(el => el.setAttribute("data-workspace-top-navigation", "true"))
      const pan = async (x: number, y: number) => {
        await page.mouse.move(1040, 780)
        await page.mouse.down()
        await page.mouse.move(x, y, { steps: 20 })
        await page.mouse.up()
      }
      await pan(1040, 100)
      const dock = page.locator('[data-canvas-chat-return="true"]')
      const control = page.locator("[data-canvas-chat-return-control]")
      const button = page.getByRole("button", { name: "Return to chat", exact: true })
      const label = page.locator("[data-canvas-chat-return-label]")
      await expect(button).toBeVisible()
      await expect(control).toHaveAttribute("data-expanded", "false")
      await expect(button).toHaveCSS("height", touch ? "44px" : "28px")
      let position = (await dock.boundingBox())!
      const origin = await dock.evaluate(el => {
        const box = el.getBoundingClientRect(), surface = el.closest(".workspace-layout-surface")!.getBoundingClientRect()
        const transform = new DOMMatrixReadOnly(getComputedStyle(el).transform)
        return { x: box.x - surface.x - transform.e, y: box.y - surface.y - transform.f }
      })
      expect(origin.x).toBeCloseTo(0, 0)
      expect(origin.y).toBeCloseTo(0, 0)
      const header = (await page.locator("main").boundingBox())!
      expect(position.x + position.width <= header.x || position.x >= header.x + header.width || position.y + position.height <= header.y || position.y >= header.y + header.height).toBe(true)
      async function expectEdgeGap() {
        const surface = (await page.locator(".workspace-layout-surface").boundingBox())!
        const arrow = (await button.boundingBox())!
        const gap = Math.min(arrow.x - surface.x, arrow.y - surface.y,
          surface.x + surface.width - arrow.x - arrow.width, surface.y + surface.height - arrow.y - arrow.height)
        expect(gap).toBeCloseTo(4, 0)
      }
      await expectEdgeGap()
      const expectStationary = async () => {
        await expect.poll(async () => {
          const current = (await dock.boundingBox())!
          return Math.max(Math.abs(current.x - position.x), Math.abs(current.y - position.y))
        }).toBeLessThan(1)
      }
      for (const [x, y] of [[780, 480], [200, 780]]) {
        await pan(x, y)
        await expect.poll(async () => {
          const current = (await dock.boundingBox())!
          return Math.hypot(current.x - position.x, current.y - position.y)
        }).toBeGreaterThan(2)
        position = (await dock.boundingBox())!
      }
      const hit = async (offset: number) => {
        const box = (await button.boundingBox())!
        return page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[aria-label="Return to chat"]')), { x: box.x + box.width / 2 + offset, y: box.y + box.height / 2 })
      }
      expect(await hit(0)).toBe(true)
      expect(await hit((touch ? 44 : 28) / 2 + 4)).toBe(false)
      if (!touch) {
        await button.hover()
        await expect(label).toHaveCSS("opacity", "1")
        await expectStationary()
        expect(await hit(32)).toBe(true)
        await page.mouse.move(1000, 900)
        await expect(label).toHaveCSS("opacity", "0")
      }
      await button.focus()
      await expect(label).toHaveCSS("opacity", "1")
      await expectEdgeGap()
      await expectStationary()
      if (touch) {
        await expect(control).toHaveCSS("transition-duration", "0s")
        await page.setViewportSize({ width: 390, height: 700 })
        await expect.poll(async () => {
          const box = (await dock.boundingBox())!
          return box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 700
        }).toBe(true)
      }
      await page.screenshot({ path: `.tmp/return-control-${touch ? "touch" : "desktop"}.png` })
      const viewport = page.locator(".react-flow__viewport")
      const zoom = () => viewport.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
      expect(await zoom()).toBeLessThan(1)
      if (touch) await button.tap()
      else await button.press("Enter")
      await expect(input).toBeFocused()
      await expect(input).toBeInViewport()
      await expect(input).toHaveText("Keep this draft when returning")
      await expect.poll(zoom).toBeCloseTo(touch ? 1 : 2 / 3, 5)
      await expect(button).toHaveCount(0)
    })
  })
}

test("input keeps an editable follow-up draft when the board changes", async ({ page }) => {
  const runs = await setup(page)
  await generate(page)
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Keep this follow-up draft editable")
  await page.getByRole("button", { name: "Add unrelated note", exact: true }).click()
  await expect.poll(async () => (await state(page)).particles.length).toBe(1)
  await expect(input).toHaveAttribute("contenteditable", "true")
  await expect(input).toHaveText("Keep this follow-up draft editable")
  await input.click()
  await input.fill("Continue typing while the plan needs rechecking")
  await expect(input).toHaveText("Continue typing while the plan needs rechecking")
  await expect(page.getByRole("button", { name: "Generate plan", exact: true })).toBeDisabled()
  expect(runs.size).toBe(1)
})
