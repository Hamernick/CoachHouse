import { test, expect } from "@playwright/test"

const viewer = "99500000-0000-4000-8000-000000000003"

test("sidebar catalog and Recents disclosure stay mounted across admitted canvas changes", async ({ page }) => {
  let release: (() => Promise<void>) | undefined
  await page.route("**/__fixture/canvas-access", async route => {
    const scope = route.request().postDataJSON()
    const reply = () => route.fulfill({ json: { allowed: true, viewerId: viewer, role: "owner", canEdit: true } })
    if (scope.canvasId) await new Promise<void>(resolve => { release = async () => { await reply(); resolve() } })
    else await reply()
  })
  await page.route("**/__fixture/conversation", async route => {
    const { target } = route.request().postDataJSON()
    await route.fulfill({ json: { entries: [{ id: "99500000-0000-4000-8000-000000000010", rootId: "99500000-0000-4000-8000-000000000010", turn: 1, title: target.canvasId ? "Planning chat" : "Main chat", createdAt: "2026-11-16T12:00:00Z", status: "succeeded" }], turns: [] } })
  })
  await page.goto("/?workspace-access&sidebar-stability")
  const recents = page.getByRole("button", { name: "Recents", exact: true })
  await expect(page.getByRole("button", { name: "Main chat", exact: true })).toBeVisible()
  const listNode = await page.getByRole("link", { name: "Planning", exact: true }).elementHandle()
  const recentsNode = await recents.elementHandle()
  await recents.click()
  await expect(recents).toHaveAttribute("aria-expanded", "false")
  await page.getByRole("button", { name: "Switch fixture workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeDisabled()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toBeVisible()
  expect(await listNode!.evaluate(node => node.isConnected)).toBe(true)
  expect(await recentsNode!.evaluate(node => node.isConnected)).toBe(true)
  await page.getByRole("link", { name: "Planning", exact: true }).focus()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toBeFocused()
  await expect(recents).toHaveAttribute("aria-expanded", "false")
  await expect.poll(() => Boolean(release)).toBe(true)
  await release!()
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeEnabled()
  await expect(recents).toHaveAttribute("aria-expanded", "false")
  await recents.click()
  await expect(page.getByRole("button", { name: "Planning chat", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Main chat", exact: true })).toHaveCount(0)
})

for (const change of ["organization", "account"] as const) test(`pending ${change} change and access denial clear previous private sidebar data`, async ({ page }) => {
  let release: (() => Promise<void>) | undefined
  let changed = false
  await page.route("**/__fixture/canvas-access", async route => {
    if (changed) {
      await new Promise<void>(resolve => { release = async () => { await route.fulfill({ json: { allowed: false } }); resolve() } })
    } else await route.fulfill({ json: { allowed: true, viewerId: viewer, role: "owner", canEdit: true } })
  })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [{ id: "99500000-0000-4000-8000-000000000010", rootId: "99500000-0000-4000-8000-000000000010", turn: 1, title: "Private previous chat", createdAt: "2026-11-16T12:00:00Z", status: "succeeded" }], turns: [] } }))
  await page.goto("/?workspace-access&sidebar-stability")
  await expect(page.getByRole("button", { name: "Private previous chat", exact: true })).toBeVisible()
  changed = true
  await page.getByRole("button", { name: `Switch fixture ${change}` }).click()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Private previous chat", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Recents", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeDisabled()
  await expect.poll(() => Boolean(release)).toBe(true)
  await release!()
  await expect(page.getByRole("button", { name: "Open workspaces", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toHaveCount(0)
})
