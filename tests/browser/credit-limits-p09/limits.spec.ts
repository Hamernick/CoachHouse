import { test, expect } from "@playwright/test"
import type { AiCreditLimits } from "../../../src/features/ai-credits/limit-types"
const org = "72000000-0000-4000-8000-000000000001"
const revision = "72000000-0000-4000-8000-000000000003"
const member = "72000000-0000-4000-8000-000000000004"
const fixture = (): AiCreditLimits => ({ canManage: true, resetsAt: "2026-12-01T00:00:00Z", default: { limit: null, revision: null }, organization: { limit: 100, used: 25, reserved: 5, revision }, members: [
  { memberId: member, name: "Capped teammate", limit: 50, used: 25, reserved: 5, revision },
  { memberId: "72000000-0000-4000-8000-000000000005", name: "Paused teammate", limit: 0, used: 0, reserved: 0, revision },
  { memberId: "72000000-0000-4000-8000-000000000006", name: "Uncapped teammate", limit: null, used: 10, reserved: 0, revision },
] })
test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
})
test("owner sets new-member default and member override with distinct reserved usage and keyboard save", async ({ page }) => {
  const data = fixture()
  await page.route("**/fixture/*", async route => {
    const body = route.request().postDataJSON()
    if (route.request().url().endsWith("/default")) data.default = { limit: body.limit, revision }
    if (route.request().url().endsWith("/save")) { const row = data.members.find(item => item.memberId === body.memberId)!; row.limit = body.limit; row.revision = revision }
    await route.fulfill({ json: data })
  })
  await page.goto("/")
  await page.getByRole("button", { name: "Spending limits", exact: true }).click()
  const rows = page.getByRole("list", { name: "Team credit budgets" })
  await expect(rows).toContainText("20 used / 50 · 5 in flight")
  await expect(rows).toContainText("0 used / 0 · AI paused")
  await expect(rows).toContainText("10 used · No added cap")
  await page.getByRole("combobox", { name: "Spending limit for" }).click()
  await page.getByRole("option", { name: "New members", exact: true }).click()
  await expect(page.getByRole("button", { name: "Save limit", exact: true })).toBeEnabled()
  await page.getByRole("button", { name: "Save limit", exact: true }).click()
  await expect(page.getByRole("status")).toContainText("Limit saved")
  expect(data.default).toEqual({ limit: null, revision })
  await page.getByLabel("Monthly credit limit", { exact: true }).fill("0")
  await page.getByLabel("Monthly credit limit", { exact: true }).press("Enter")
  await expect(page.getByRole("status")).toContainText("Limit saved")
  expect(data.default?.limit).toBe(0)
  expect(data.members[0].limit).toBe(50)
  await page.getByRole("combobox", { name: "Spending limit for" }).click()
  await page.getByRole("option", { name: "Capped teammate", exact: true }).click()
  await page.getByLabel("Monthly credit limit", { exact: true }).fill("")
  await page.getByRole("button", { name: "Save limit", exact: true }).click()
  await expect(rows).toContainText("20 used · No added cap · 5 in flight")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  expect(await page.locator("main").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
})
test("uncertain default save keeps the draft and retries the exact operation", async ({ page }) => {
  const data = fixture(), calls: unknown[] = []
  await page.route("**/fixture/*", async route => {
    if (route.request().url().endsWith("/default")) {
      calls.push(route.request().postDataJSON())
      if (calls.length === 1) { await route.fulfill({ status: 503, json: { error: "Unable to save this default. Your changes are still here." } }); return }
      data.default = { limit: 25, revision }
    }
    await route.fulfill({ json: data })
  })
  await page.goto("/")
  await page.getByRole("button", { name: "Spending limits", exact: true }).click()
  await page.getByRole("combobox", { name: "Spending limit for" }).click()
  await page.getByRole("option", { name: "New members", exact: true }).click()
  await page.getByLabel("Monthly credit limit", { exact: true }).fill("25")
  await page.getByRole("button", { name: "Save limit", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Your changes are still here")
  await expect(page.getByLabel("Monthly credit limit", { exact: true })).toHaveValue("25")
  await page.getByRole("button", { name: "Save limit", exact: true }).click()
  await expect(page.getByRole("status")).toContainText("Limit saved")
  expect(calls).toHaveLength(2); expect(calls[0]).toEqual(calls[1])
})
test("late old-organization read cannot expose its budget after switching", async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let oldStarted!: () => void
  const started = new Promise<void>(resolve => { oldStarted = resolve })
  await page.route("**/fixture/read", async route => {
    if (route.request().postDataJSON().organizationId === org) { oldStarted(); await held; await route.fulfill({ json: fixture() }); return }
    const own = fixture(); own.canManage = false; own.members = [{ ...own.members[0], used: 7, limit: 10 }]
    await route.fulfill({ json: own })
  })
  await page.goto("/"); await started
  await page.getByRole("button", { name: "Switch organization" }).click()
  await expect(page.getByText("7 / 10 credits this month")).toBeVisible()
  const late = page.waitForResponse(response => response.url().endsWith("/fixture/read") && response.request().postDataJSON().organizationId === org)
  release(); await (await late).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByRole("button", { name: "Spending limits", exact: true })).toHaveCount(0)
  await expect(page.getByText("7 / 10 credits this month")).toBeVisible()
})
test("late save acknowledgment cannot overwrite the next organization's budget", async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let saveStarted!: () => void
  const started = new Promise<void>(resolve => { saveStarted = resolve })
  await page.route("**/fixture/*", async route => {
    const body = route.request().postDataJSON()
    if (route.request().url().endsWith("/save")) { saveStarted(); await held; await route.fulfill({ json: fixture() }); return }
    const data = fixture(); if (body.organizationId !== org) { data.resetsAt = "2026-12-17T14:35:00Z"; data.canManage = false; data.members = [{ ...data.members[0], used: 7, limit: 10 }] }
    await route.fulfill({ json: data })
  })
  await page.goto("/"); await page.getByRole("button", { name: "Spending limits", exact: true }).click()
  await page.getByLabel("Monthly credit limit", { exact: true }).fill("90")
  await page.getByRole("button", { name: "Save limit", exact: true }).click(); await started
  await page.getByRole("button", { name: "Switch organization" }).click()
  await expect(page.getByText("7 / 10 credits this month")).toBeVisible()
  const late = page.waitForResponse(response => response.url().endsWith("/fixture/save"))
  release(); await (await late).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByRole("status")).toHaveCount(0)
  await expect(page.getByText("7 / 10 credits this month")).toBeVisible()
})

test("members see their own settled and reserved usage without management controls", async ({ page }) => {
  const data = fixture(); data.resetsAt = "2026-12-17T14:35:00Z"; data.canManage = false; data.members = [data.members[0]]; delete data.default
  await page.route("**/fixture/read", route => route.fulfill({ json: data }))
  await page.goto("/")
  await expect(page.getByText("20 used / 50 · 5 in flight", { exact: true })).toBeVisible()
  await expect(page.getByText("Your remaining limit: 25 credits")).toBeVisible()
  await expect(page.getByText("Workspace balance: 125 credits")).toBeVisible()
  await expect(page.getByText(/Dec 17.*14:35 UTC.*Ask your organization owner/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Spending limits", exact: true })).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Team credit budgets" })).toHaveCount(0)
})
