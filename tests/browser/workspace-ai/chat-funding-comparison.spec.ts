import { expect, test } from "@playwright/test"
import { need, notice } from "../../acceptance/fixtures/opportunity-match-fixtures"
import { matchOpportunity } from "../../../src/features/workspace-finance/lib/opportunity-matching"
import type { ResourceOpportunityMatch } from "../../../src/features/workspace-finance/matching-types"
import { creditOrg } from "./credit-actions"
import { scope } from "./fixture-data"

const resourceId = "00000000-0000-4000-8000-000000000002"
const target = { organizationId: creditOrg, resourceId, resourceRevision: 3 }
const requestScope = { target, canvasId: null }
const instant = new Date().toISOString()

function savedMatch(index: number, title: string): ResourceOpportunityMatch {
  const originalUrl = `https://www.grants.gov/search-results-detail/${123 + index}`
  const official = { ...notice(), title, originalUrl, externalId: String(123 + index), verifiedAt: instant,
    deadlineDate: "2099-12-01", deadlineTimezone: "America/New_York", costSharing: true,
    costShareRateBps: 1250, costShareBasis: "project" as const }
  const officialFields = ["eligibilityText", "costShareRateBps", "costShareBasis"]
  official.evidence = [
    ...official.evidence.map(fact => ({ ...fact, url: originalUrl, verifiedAt: instant })),
    ...officialFields.map(field => ({ field, path: field, url: originalUrl, verifiedAt: index === 0 ? instant : "2020-01-01T00:00:00.000Z" })),
  ]
  const privateNeed = { ...need(), resourceId, eligibilityReview: index === 1 ? "unknown" as const : "confirmed" as const }
  return {
    id: `00000000-0000-4000-8000-00000000001${index}`, updatedAt: instant, notice: official,
    status: "saved", stale: false, opportunityId: null, need: privateNeed,
    assessment: matchOpportunity(official, privateNeed, instant),
  }
}

test("chat compares saved official notices, saves both choices, and reopens the canonical decision state", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const first = savedMatch(0, "Neighborhood workshop grant")
  const second = savedMatch(1, "Equipment grant")
  let matches = [first, second]
  let reads = 0, refreshes = 0, canRead = true
  const writes: unknown[] = []
  const forbiddenRequests: string[] = []

  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.origin !== "http://127.0.0.1:3187" || url.pathname.startsWith("/api/workspace-ai/")) {
      forbiddenRequests.push(url.href)
      return route.abort("blockedbyclient")
    }
    return route.continue()
  })
  await page.route("**/__fixture/chat-funding-read", route => {
    reads++
    expect(route.request().postDataJSON()).toEqual(requestScope)
    return route.fulfill({ json: canRead ? { matches, canDecide: true } : { error: "Funding access changed." } })
  })
  await page.route("**/__fixture/chat-funding-refresh", route => {
    refreshes++
    expect(route.request().postDataJSON()).toEqual({ ...requestScope, matchIds: [first.id, second.id] })
    matches = matches.map(match => {
      if (match.id !== first.id) return match
      const revised = { ...match.notice, status: "closed" as const, deadlineDate: "2099-11-20" }
      return { ...match, decisionNeedsReview: true, notice: revised, assessment: matchOpportunity(revised, match.need, instant) }
    })
    return route.fulfill({ json: { matches, canDecide: true } })
  })
  await page.route("**/__fixture/chat-funding-decision", route => {
    const input = route.request().postDataJSON()
    const match = matches.find(item => item.id === input.id)!
    expect(input).toEqual({ ...requestScope, id: match.id, updatedAt: match.updatedAt,
      choice: match.id === first.id ? "pursue" : "pass" })
    writes.push(input)
    matches = matches.map(item => item.id === match.id ? {
      ...item, updatedAt: "2099-01-01T00:00:00.000Z", decisionNeedsReview: false,
      need: { ...item.need, decision: { choice: input.choice, actorId: scope.userId, decidedAt: instant,
        noticeFingerprint: "a".repeat(64), needFingerprint: "b".repeat(64), resourceRevision: target.resourceRevision, basedOnUpdatedAt: item.updatedAt } },
    } : item)
    return route.fulfill({ json: { matches } })
  })

  const message = page.getByRole("textbox", { name: "Message", exact: true })
  const menu = page.getByRole("button", { name: "Add files and more" })
  const dialog = page.getByRole("dialog", { name: "Compare funding" })
  async function openComparison() {
    await menu.press("Enter")
    await page.getByRole("menuitem", { name: /Compare funding/ }).click()
    await dialog.getByLabel("Resource", { exact: true }).selectOption(resourceId)
  }

  await page.goto("/managed-chat-history.html?staff&funding")
  await message.fill("Keep this chat draft")
  expect(reads).toBe(0)
  await openComparison()
  const table = dialog.getByRole("table", { name: "Saved opportunity comparison" })
  const workshop = table.getByRole("row").filter({ hasText: first.notice.title })
  const equipment = table.getByRole("row").filter({ hasText: second.notice.title })
  const percentage = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 }).format(0.125)
  await expect(workshop.getByRole("link", { name: first.notice.title })).toHaveAttribute("href", first.notice.originalUrl)
  await expect(workshop).toContainText("America/New_York")
  await expect(workshop).toContainText("Checked")
  await expect(workshop).toContainText(`${percentage} of the project cost`)
  await workshop.getByText("Eligibility criteria", { exact: true }).click()
  await expect(workshop.getByText("Published eligibility: Review all conditions")).toBeVisible()
  await equipment.getByText("Eligibility criteria", { exact: true }).click()
  await expect(equipment).toContainText("Full eligibility, service area and project restrictions require review.")
  await expect(equipment.getByText("Published eligibility: Review all conditions")).toHaveCount(0)
  await expect(equipment).toContainText("Required; confirm the amount and basis in the official notice.")
  expect(refreshes).toBe(0)

  await workshop.getByRole("button", { name: "Pursue " + first.notice.title }).click()
  await expect(workshop).toContainText("Decision: Pursue")
  await equipment.getByRole("button", { name: "Pass on " + second.notice.title }).click()
  await expect(equipment).toContainText("Decision: Pass")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(message).toBeFocused()
  await expect(message).toHaveValue("Keep this chat draft")

  await page.reload()
  await openComparison()
  await expect(workshop).toContainText("Decision: Pursue")
  await expect(equipment).toContainText("Decision: Pass")
  expect(writes).toHaveLength(2)
  await dialog.getByRole("button", { name: "Refresh official notices" }).click()
  await expect(workshop).toContainText("2099-11-20")
  await expect(workshop).toContainText("Earlier decision: Pursue")
  await expect(equipment).toContainText("Decision: Pass")
  await expect(workshop.getByRole("button", { name: "Pursue " + first.notice.title })).toHaveCount(0)
  await expect(workshop.getByRole("button", { name: "Pass on " + first.notice.title })).toBeEnabled()
  expect(refreshes).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  canRead = false
  await page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", { detail: { orgId } })), creditOrg)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(first.notice.title, { exact: true })).toHaveCount(0)
  await openComparison()
  await expect(dialog.getByRole("alert")).toHaveText("Funding access changed.")
  await expect(table).toHaveCount(0)
  await expect(dialog.getByText(first.notice.title, { exact: true })).toHaveCount(0)
  expect(forbiddenRequests).toEqual([])
})
