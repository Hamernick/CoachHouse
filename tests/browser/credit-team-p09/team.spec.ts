import { test, expect, type Page } from "@playwright/test"
import type { AiCreditLimits } from "../../../src/features/ai-credits/limit-types"
import { firstOrganization, secondOrganization } from "./actions"

async function server(page: Page, mode: "owner" | "member" | "missing" | "off" = "owner") {
  const calls: Array<{ action: string; organization: string; input: Record<string, unknown> }> = []
  const limits = new Map<string, AiCreditLimits>()
  for (const [organizationId, name] of [[firstOrganization, "First owner"], [secondOrganization, "Second owner"]]) {
    limits.set(organizationId, { canManage: mode !== "member", resetsAt: "2026-12-01T00:00:00Z",
      organization: { limit: 200, used: 30, reserved: 10, revision: null }, default: { limit: null, revision: null },
      members: [{ memberId: organizationId, name, limit: 100, used: 30, reserved: 10, revision: null }] })
  }
  const control = { paid: false, holdUsage: false, holdSave: false, holdMembers: false, releaseUsage: () => {}, releaseSave: () => {}, releaseMembers: () => {} }
  const account = () => ({ enabled: mode !== "off", lots: [{ kind: "purchased", credits: control.paid ? 1500 : 500, spent: 0, reserved: 10, expiresAt: null }], history: [] })
  await page.route("**/*", async route => {
    const url = new URL(route.request().url())
    if (url.hostname !== "127.0.0.1") return route.abort()
    if (!url.pathname.startsWith("/fixture/")) return route.continue()
    const action = url.pathname.slice("/fixture/".length)
    const { organization, input } = route.request().postDataJSON() as { organization: string; input: Record<string, unknown> }
    calls.push({ action, organization, input })
    let result: unknown
    if (action === "usage") {
      result = mode === "missing" ? null : { organizationId: organization, account: account() }
      if (control.holdUsage) await new Promise<void>(resolve => { control.releaseUsage = resolve })
    }
    else if (action === "members") {
      result = { members: [{ id: organization, email: organization === firstOrganization ? "first@example.test" : "second@example.test", role: "owner", joinedAt: null }], invites: [], requests: [], hasPaidTeamAccess: true,
        adminsCanInvite: false, staffCanManageCalendar: false, canInvite: mode === "owner", canManageMembers: false, canEditRoles: false, canManageSettings: false, canManageTesterFlags: false }
      if (control.holdMembers && organization === firstOrganization) await new Promise<void>(resolve => { control.releaseMembers = resolve })
    } else {
      if (input.organizationId !== organization) return route.fulfill({ status: 403, json: { error: "Organization changed" } })
      if (action === "purchases") return route.fulfill({ json: { account: account(), purchases: {
        organizationName: organization === firstOrganization ? "First team" : "Second team", canPurchase: true, packs: [{ key: "fixture", credits: 1000, amount: 1000, currency: "usd" }],
        orders: [{ id: "73000000-0000-4000-8000-000000000088", packKey: "fixture", credits: 1000, amount: 1000, currency: "usd", created_at: "2026-11-12T12:00:00Z", status: control.paid ? "paid" : "pending" }],
      } } })
      const current = limits.get(organization)!
      if (action === "default") current.default = { limit: input.limit as number | null, revision: "73000000-0000-4000-8000-000000000099" }
      if (action === "save") {
        const row = input.memberId ? current.members.find(member => member.memberId === input.memberId)! : current.organization
        row.limit = input.limit as number | null
        if (control.holdSave) await new Promise<void>(resolve => { control.releaseSave = resolve })
      }
      result = current
    }
    await route.fulfill({ json: result })
  })
  return { calls, control }
}

for (const width of [390, 1100, 2560]) test(`owner manages defaults in existing team view at ${width}px`, async ({ page }) => {
  const fixture = await server(page)
  await page.setViewportSize({ width, height: 950 })
  await page.goto("/")
  if (width === 390) await page.evaluate(() => document.documentElement.classList.add("dark"))
  const budgets = page.getByRole("region", { name: "Team AI budgets" })
  await expect(budgets).toHaveCount(1)
  await expect(page.getByText("first@example.test")).toBeVisible()
  await budgets.getByRole("button", { name: "Spending limits" }).click()
  await expect(budgets.getByRole("list", { name: "Team credit budgets" })).toContainText("20 used / 100 · 10 in flight")
  await budgets.getByRole("combobox", { name: "Spending limit for" }).click()
  await page.getByRole("option", { name: "New members" }).click()
  const input = budgets.getByRole("spinbutton", { name: "Monthly credit limit" })
  await input.fill("60")
  await input.press("Enter")
  await expect(budgets.getByRole("status")).toContainText("Limit saved")
  expect(fixture.calls.filter(call => call.action === "default")).toEqual([expect.objectContaining({ organization: firstOrganization, input: expect.objectContaining({ organizationId: firstOrganization, limit: 60 }) })])
  await page.reload()
  await budgets.getByRole("button", { name: "Spending limits" }).click()
  await budgets.getByRole("combobox", { name: "Spending limit for" }).click()
  await page.getByRole("option", { name: "New members" }).click()
  await expect(input).toHaveValue("60")
  await expect(page.getByRole("button", { name: /Buy credits|Pay/ })).toHaveCount(0)
  expect(await page.locator("main").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.screenshot({ path: `test-results/credit-team-p09/team-${width}.png`, fullPage: true })
})

test("verified payment refreshes both the panel and shared usage context without focus", async ({ page }) => {
  const fixture = await server(page)
  await page.goto("/?payment")
  await expect(page.getByLabel("Shared usage balance")).toHaveText("490")
  await expect(page.getByText("490 credits available", { exact: true })).toBeVisible()
  await expect(page.getByText("Awaiting payment confirmation", { exact: true })).toBeVisible()
  await expect(page.getByText("Adds credits to First team’s shared pool. Member limits stay unchanged.")).toBeVisible()
  await page.evaluate(() => {
    document.documentElement.dataset.focusEvents = "0"
    window.addEventListener("focus", () => { document.documentElement.dataset.focusEvents = String(Number(document.documentElement.dataset.focusEvents) + 1) })
  })
  const previousUsageReads = fixture.calls.filter(call => call.action === "usage").length
  fixture.control.paid = true
  await page.getByRole("button", { name: "Check payment status" }).click()
  await expect(page.getByText("1,490 credits available", { exact: true })).toBeVisible()
  await expect(page.getByText("Credited", { exact: true })).toBeVisible()
  await expect(page.getByLabel("Shared usage balance")).toHaveText("1,490")
  expect(fixture.calls.filter(call => call.action === "usage").length).toBeGreaterThan(previousUsageReads)
  expect(await page.locator("html").getAttribute("data-focus-events")).toBe("0")
})

test("member sees own budget without owner editing or purchasing", async ({ page }) => {
  await server(page, "member")
  await page.goto("/")
  const budgets = page.getByRole("region", { name: "Team AI budgets" })
  await expect(budgets).toContainText("30 / 100 credits this month")
  await expect(budgets).toContainText("Ask your organization owner")
  await expect(budgets.getByRole("button")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Buy credits|Pay/ })).toHaveCount(0)
})

for (const mode of ["disabled", "missing", "off"] as const) test(`withholds budgets when usage is ${mode}`, async ({ page }) => {
  const fixture = await server(page, mode === "disabled" ? "owner" : mode)
  await page.goto(mode === "disabled" ? "/?disabled" : "/")
  await expect(page.getByText("first@example.test")).toBeVisible()
  await expect(page.getByRole("region", { name: "Team AI budgets" })).toHaveCount(0)
  expect(fixture.calls.filter(call => call.action === "limits")).toHaveLength(0)
})

test("delayed initial usage keeps the existing invite email and role draft", async ({ page }) => {
  const fixture = await server(page)
  fixture.control.holdUsage = true
  await page.goto("/")
  await expect(page.getByText("first@example.test")).toBeVisible()
  await page.getByRole("textbox", { name: "Email" }).fill("invitee@example.test")
  await page.getByRole("combobox").click()
  await page.getByRole("option", { name: /^Admin/ }).click()
  const usageResponse = page.waitForResponse(response => response.url().endsWith("/fixture/usage"))
  fixture.control.releaseUsage()
  await usageResponse
  await expect(page.getByRole("region", { name: "Team AI budgets" })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Email" })).toHaveValue("invitee@example.test")
  await expect(page.getByRole("combobox")).toContainText("Admin")
  expect(fixture.calls.filter(call => call.action === "members")).toHaveLength(1)
})

test("scope mismatch hides budgets until team refresh and ignores late prior work", async ({ page }) => {
  const fixture = await server(page)
  await page.goto("/")
  const budgets = page.getByRole("region", { name: "Team AI budgets" })
  await budgets.getByRole("button", { name: "Spending limits" }).click()
  await budgets.getByRole("spinbutton", { name: "Monthly credit limit" }).fill("777")
  fixture.control.holdSave = true
  await budgets.getByRole("button", { name: "Save limit" }).click()
  await expect.poll(() => fixture.calls.filter(call => call.action === "save").length).toBe(1)
  fixture.control.holdMembers = true
  const previousMemberReads = fixture.calls.filter(call => call.action === "members" && call.organization === firstOrganization).length
  await page.getByRole("button", { name: "Refresh", exact: true }).click()
  await expect.poll(() => fixture.calls.filter(call => call.action === "members" && call.organization === firstOrganization).length).toBe(previousMemberReads + 1)
  await page.getByRole("button", { name: "Switch organization" }).click()
  await expect.poll(() => fixture.calls.filter(call => call.action === "usage" && call.organization === secondOrganization).length).toBe(1)
  await expect(budgets).toHaveCount(0)
  const oldSave = page.waitForResponse(response => response.url().endsWith("/fixture/save"))
  const oldMembers = page.waitForResponse(response => response.url().endsWith("/fixture/members") && response.request().postDataJSON().organization === firstOrganization)
  fixture.control.releaseSave()
  fixture.control.releaseMembers()
  await Promise.all([oldSave, oldMembers])
  await expect(page.getByText("first@example.test")).toBeVisible()
  await expect(budgets).toHaveCount(0)
  await page.getByRole("button", { name: "Refresh", exact: true }).click()
  await expect(page.getByText("second@example.test")).toBeVisible()
  await budgets.getByRole("button", { name: "Spending limits" }).click()
  await expect(budgets.getByText("Second owner", { exact: true })).toBeVisible()
  await expect(budgets.getByRole("spinbutton", { name: "Monthly credit limit" })).toHaveValue("200")
  await expect(budgets.getByText("First owner", { exact: true })).toHaveCount(0)
  await expect(page.getByText("first@example.test")).toHaveCount(0)
  await expect(budgets.getByRole("status")).toHaveCount(0)
})
