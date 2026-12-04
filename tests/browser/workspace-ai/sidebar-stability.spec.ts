import { test, expect } from "@playwright/test"

const viewer = "99500000-0000-4000-8000-000000000003"

test("first load and reload reserve sidebar rows until each authorized list settles", async ({ page }) => {
  let admit!: () => void, list!: () => void
  let admission = new Promise<void>(resolve => { admit = resolve })
  let history = new Promise<void>(resolve => { list = resolve })
  await page.route("**/api/workspace/canvas-access", async route => {
    await admission
    await route.fulfill({ json: { allowed: true, viewerId: viewer, role: "owner", canEdit: true } })
  })
  await page.route("**/__fixture/conversation", async route => {
    await history
    await route.fulfill({ json: { entries: [] } })
  })
  const sidebar = page.getByRole("complementary", { name: "Stable app sidebar" })
  for (const reload of [false, true]) {
    if (reload) {
      admission = new Promise<void>(resolve => { admit = resolve })
      history = new Promise<void>(resolve => { list = resolve })
      await page.reload({ waitUntil: "domcontentloaded" })
    } else await page.goto("/?workspace-access&sidebar-stability", { waitUntil: "domcontentloaded" })
    const recents = sidebar.getByRole("button", { name: "Recents", exact: true })
    await expect(recents).toBeVisible()
    const node = await recents.elementHandle()
    await expect(sidebar.getByText("Loading workspaces…")).toBeVisible()
    await expect(sidebar.getByText("Loading chats…")).toBeVisible()
    await expect(sidebar.getByText("No chats")).toHaveCount(0)
    admit()
    await expect(sidebar.getByRole("link", { name: "Planning" })).toBeVisible()
    await expect(sidebar.getByText("Loading chats…")).toBeVisible()
    list()
    await expect(sidebar.getByText("No chats")).toBeVisible()
    await expect(sidebar.locator('[data-slot="skeleton"]:visible')).toHaveCount(0)
    expect(await node!.evaluate(el => el.isConnected)).toBe(true)
  }
})

test("sidebar catalog and Recents disclosure stay mounted across admitted canvas changes", async ({ page }) => {
  let release: (() => Promise<void>) | undefined
  await page.route("**/api/workspace/canvas-access", async route => {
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
  await page.route("**/api/workspace/canvas-access", async route => {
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
  await expect(page.getByText("Workspace unavailable. Refresh to check access again.", { exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toHaveCount(0)
})

test("late workspace creation cannot release a newer canvas admission or restore its old catalog", async ({ page }) => {
  let admit: (() => Promise<void>) | undefined
  let complete: (() => Promise<void>) | undefined
  await page.route("**/api/workspace/canvas-access", async route => {
    const scope = route.request().postDataJSON()
    const reply = () => route.fulfill({ json: { allowed: true, viewerId: viewer, role: "owner", canEdit: true } })
    if (scope.canvasId) await new Promise<void>(resolve => { admit = async () => { await reply(); resolve() } })
    else await reply()
  })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [], turns: [] } }))
  await page.route("**/__fixture/workspace-command", async route => {
    const command = route.request().postDataJSON()
    await new Promise<void>(resolve => { complete = async () => {
      await route.fulfill({ json: { ok: true, id: command.id, workspaces: [{ id: null, name: "Main workspace" }, { id: command.id, name: "Late workspace" }] } })
      resolve()
    } })
  })
  await page.goto("/?workspace-access&sidebar-stability")
  await page.getByRole("button", { name: "Create workspace", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Workspace name").fill("Late workspace")
  await dialog.getByRole("button", { name: "Create workspace", exact: true }).click()
  await expect.poll(() => Boolean(complete)).toBe(true)
  // An external source/session change can arrive while a dialog save is pending.
  await page.evaluate(() => window.dispatchEvent(new Event("fixture:workspace-source-changed")))
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeDisabled()
  await expect.poll(() => Boolean(admit)).toBe(true)
  const response = page.waitForResponse("**/__fixture/workspace-command")
  await complete!()
  await (await response).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeDisabled()
  await expect(page.getByRole("link", { name: "Late workspace", exact: true })).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toBeVisible()
  await admit!()
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeEnabled()
  await expect(page.getByRole("link", { name: "Planning", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Late workspace", exact: true })).toHaveCount(0)
})

test("workspace owners can delete custom canvases while the starting canvas stays protected", async ({ page }) => {
  await page.route("**/api/workspace/canvas-access", route => route.fulfill({ json: { allowed: true, viewerId: viewer, role: "owner", canEdit: true } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.goto("/?workspace-access&sidebar-stability")
  await page.getByRole("button", { name: "Options for Main workspace" }).press("Enter")
  await expect(page.getByRole("menuitem", { name: "Edit workspace" })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Delete workspace", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Options for Planning" }).press("Enter")
  await expect(page.getByRole("menuitem", { name: "Delete workspace", exact: true })).toBeVisible()
})
