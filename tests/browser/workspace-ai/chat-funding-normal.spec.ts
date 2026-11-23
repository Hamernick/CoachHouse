import { expect, test } from "@playwright/test"
import { createManagedFundingReply } from "../../../src/features/workspace-ai/lib/managed-funding-reply"
import type { Particle } from "../../../src/features/workspace-particles"
import { creditOrg } from "./credit-actions"
import { startHistoryDatabase } from "./managed-chat-history-database"

test("a normal chat compares funding, records a choice, and adds the same opportunity to Work", async ({ page }) => {
  const database = await startHistoryDatabase([])
  const resourceId = "00000000-0000-4000-8000-000000000001"
  const id = "00000000-0000-4000-8000-000000000002"
  const opportunityId = "00000000-0000-4000-8000-000000000003"
  const title = "Neighborhood Grant"
  const sourceUrl = "https://www.grants.gov/search-results-detail/123"
  const reference = { id, externalId: "123", updatedAt: "2026-11-23T16:00:00Z" }
  const savedAt = reference.updatedAt
  const workItem: Particle = {
    id: opportunityId, workspaceId: creditOrg, title, type: "activity", size: "large",
    status: "backlog", locked: false, revision: 0, position: { x: 0, y: 0 }, positionMode: "managed",
    createdAt: savedAt, updatedAt: savedAt,
    data: { template: "task", steps: [], widget: { kind: "opportunity", organizationId: creditOrg, opportunityId, work: {} } },
  }
  let added = false
  const calls: string[] = []
  const comparison = `[${title}](${sourceUrl}) (#123). Eligibility: potential fit. Source checked 2026-11-23.`
  try {
    await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 0, tariffVersion: "fixture-funding", billingMode: "staging_allowance" } }))
    await page.route("**/__fixture/funding-work", route => route.fulfill({ json: added ? [workItem] : [] }))
    await page.route("**/__fixture/conversation", route => {
      const { rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request(), { params } = request.postDataJSON()
      const prompt: string = params.input.content[0].text
      const runId = request.headers()["x-chat-run"]
      calls.push(prompt)
      if (prompt === "Add that to the Work list as an opportunity.") added = true
      const reply = createManagedFundingReply({
        resourceId, references: [reference], ...(added ? { workAdded: true } : {}),
        text: added ? `**${title}** was added in Work as an opportunity.`
          : prompt === "Pursue that notice" ? "Recorded **Pursue**.\n\n" + comparison : comparison,
      })
      database.create(runId, prompt, reply, params.thread_id)
      const done = { type: "thread.item.done", item: { id: runId + ":assistant", content: [{ text: reply }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    await page.goto("/managed-chat-history.html?staff&funding-work&staging-quote")
    const editor = page.getByRole("textbox", { name: "Message" })
    const send = page.getByRole("button", { name: "Send message" })
    const conversation = page.getByRole("list", { name: "Conversation" })
    const work = page.getByRole("complementary", { name: "Work", exact: true })
    const row = work.locator('[data-work-item-kind="opportunity"]').getByRole("button", { name: title, exact: true })
    await expect(editor).toBeEditable()
    await page.getByRole("button", { name: "Add files and more" }).click()
    await expect(page.getByRole("menuitem", { name: /Attach a file/ })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "Compare funding" })).toHaveCount(0)
    await editor.press("Escape")

    await editor.fill("Compare funding notice #123")
    await send.click()
    await expect(conversation.getByRole("link", { name: title })).toHaveAttribute("href", sourceUrl)
    await expect(row).toHaveCount(0)
    await editor.fill("Pursue that notice")
    await send.click()
    await expect(conversation.getByText("Pursue", { exact: true })).toBeVisible()
    await page.reload()
    await expect(conversation.getByText("Pursue", { exact: true })).toBeVisible()

    await editor.fill("Add that to the Work list as an opportunity.")
    await send.click()
    await expect(conversation.getByText(/was added in Work as an opportunity/)).toBeVisible()
    await expect(row).toHaveCount(1)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.reload()
    await expect(conversation.getByText(/was added in Work as an opportunity/)).toBeVisible()
    await expect(row).toHaveCount(1)
    expect(calls).toEqual(["Compare funding notice #123", "Pursue that notice", "Add that to the Work list as an opportunity."])
  } finally { database.close() }
})
