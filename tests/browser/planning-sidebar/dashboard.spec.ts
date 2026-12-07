import { expect, test, type Page, type Locator } from "@playwright/test"
import { build } from "vite"
import { resolve } from "node:path"
import { WIDGET_STEP } from "../../../src/lib/workspace-canvas/widget-grid"
import tailwindcss from "@tailwindcss/postcss"

let script = "", css = ""
test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
    plugins: [{ name: "dashboard-file-data", enforce: "pre",
      resolveId(source) { if (source.endsWith("/features/workspace-data-views")) return resolve("src/features/workspace-data-views/lib/index.ts"); if (source.endsWith("/features/workspace-objectives/client")) return resolve("src/features/workspace-objectives/components/workspace-objective-list.tsx"); if (source.endsWith("/document-preview-dialog")) return "\0dashboard-preview"; if (source.endsWith("/features/workspace-particles/client")) return "\0dashboard-note"; if (source.endsWith("/use-workspace-file-library")) return resolve(__dirname, "dashboard-library-fixture.ts") },
      load(id) { if (id === "\0dashboard-preview") return 'import { createElement } from "react"; export const DocumentPreviewContent = () => null; export function DocumentPreviewDialog({item,onClose}) { return createElement("button",{onClick:onClose}, "Close " + item.name) }' ; if (id === "\0dashboard-note") return 'export {savedEmailReference} from "@/features/workspace-particles/lib/particle-library-document"; export {SavedParticleEmailDraft} from "@/features/workspace-particles/components/saved-particle-email-draft"; export {particleLibraryEntryId} from "@/features/workspace-particles/lib/particle-library-entry-id"; export {useParticleLibraryDropTarget} from "@/features/workspace-particles/hooks/use-particle-library-drop-targets"; export {useParticleProgressClock} from "@/features/workspace-particles/hooks/use-particle-progress-clock"; export {summarizeObjectiveProgress} from "@/features/workspace-particles/lib/particle-progress"; export {workspaceToolIdSchema} from "@/features/workspace-particles/lib/workspace-tool-contract"; export const NotesEditor = () => null; export const ParticleNoteDocumentDialog = () => null' },
    }],
    esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [tailwindcss()] } },
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
    build: { write: false, minify: false, rollupOptions: { output: { inlineDynamicImports: true }, input: resolve(__dirname, "dashboard-fixture.tsx") } },
  })
  if (Array.isArray(result) || !("output" in result)) throw new Error("Missing fixture bundle")
  for (const entry of result.output) {
    if (entry.type === "chunk") script = entry.code
    else if (entry.fileName.endsWith(".css")) css = String(entry.source)
  }
})
test.beforeEach(async ({ page }, testInfo) => {
  const pageErrors: string[] = []
  page.on("pageerror", error => pageErrors.push(error.stack ?? error.message))
  await page.route("https://dashboard.test/**", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: {
    canEdit: true, canManage: true, folders: [
      { id: "73efa1f0-b5ac-44dc-bd91-9fb345734b9a", name: "Board files", items: ["packet"], revision: 1 },
      { id: "aae7a3af-5c15-44f2-8076-2a19212da702", parentId: "73efa1f0-b5ac-44dc-bd91-9fb345734b9a", name: "Minutes", items: ["notes"], revision: 1 },
    ],
  } }))
  await page.route("**/platform-lab/avatar-profile.jpg", route =>
    route.fulfill({ path: resolve("public/platform-lab/avatar-profile.jpg"), contentType: "image/jpeg" }))
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({json: {hasStorageAccess: true, files: [], quota: {usedBytes: 0, limitBytes: 1_000_000}}}))
  await page.goto(testInfo.title.startsWith("Files drops") ? "https://dashboard.test/?file-drops" : testInfo.title.startsWith("Organization corner") ? "https://dashboard.test/?organization-card" : testInfo.title.startsWith("Dropping Organization") ? "https://dashboard.test/?group-organization" : testInfo.title.startsWith("Library Organization") ? "https://dashboard.test/?library-organization" : "https://dashboard.test/")
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  try {
    await page.waitForFunction(() => Boolean(document.getElementById("root")?.firstElementChild), undefined, { timeout: 5_000 })
  } catch (error) {
    if (pageErrors.length) throw new Error(`Dashboard fixture failed to mount:\n${pageErrors.join("\n")}`, { cause: error })
    throw error
  }
})

test("grouped card and sidebar share one action menu and selected cards can regroup", async ({ page }) => {
  const team = page.getByRole("article", { name: "Team" })
  const objectives = page.getByRole("article", { name: "Objectives" })
  const menu = page.getByRole("menu")
  await team.click({ button: "right" })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByRole("menuitem", { name: "Remove from canvas" })).toBeVisible()
  await expect(menu.getByRole("menuitem", { name: "Ungroup" })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await page.getByRole("navigation", { name: "Canvas particles" }).getByRole("button", { name: "Actions for Team" }).click()
  await menu.getByRole("menuitem", { name: "Ungroup" }).click()
  await expect(page.locator("[data-canvas-particle-group]")).toHaveCount(0)
  await team.click()
  await objectives.click({ modifiers: ["Shift"] })
  await objectives.click({ button: "right" })
  await menu.getByRole("menuitem", { name: "Group", exact: true }).click()
  await expect(page.getByRole("button", { name: "Select Group 1 group" })).toBeVisible()
})

test("starter dashboard frames four cards and groups selected cards from the context menu", async ({ page }) => {
  const team = page.getByRole("article", { name: "Team" })
  const objectives = page.getByRole("article", { name: "Objectives" })
  for (const title of ["Team", "Objectives", "Activity", "Files"]) {
    await expect(page.getByRole("article", { name: title })).toBeInViewport({ ratio: 1 })
  }
  const caption = page.getByRole("heading", { name: "Team", exact: true })
  await expect(caption).toHaveCSS("text-align", "center")
  const captionBox = (await caption.boundingBox())!
  const teamBox = (await team.boundingBox())!
  expect(captionBox.y).toBeGreaterThanOrEqual(teamBox.y + teamBox.height - 1)
  const contacts = team.getByRole("listitem")
  await expect(contacts).toHaveCount(6)
  await expect(contacts.nth(1).locator("img")).toBeVisible()
  await expect(contacts.first().getByText("AR", { exact: true })).toBeVisible()
  const cells = await contacts.evaluateAll(items => items.map(item => {
    const avatar = item.querySelector<HTMLElement>('[data-slot="avatar"]')!
    const label = item.querySelector("button")!.lastElementChild!
    const face = avatar.getBoundingClientRect()
    const name = label.getBoundingClientRect()
    return {
      x: face.x, y: face.y, width: face.width, height: face.height,
      round: parseFloat(getComputedStyle(avatar).borderTopLeftRadius) >= avatar.offsetWidth / 2,
      nameLeft: name.left, nameRight: name.right, nameTop: name.y, nameBottom: name.bottom,
    }
  }))
  for (const [index, cell] of cells.entries()) {
    expect(cell.round).toBe(true)
    expect(cell.width).toBeCloseTo(cell.height, 0)
    expect(cell.nameLeft).toBeGreaterThanOrEqual(cell.x + cell.width)
    expect(cell.nameRight).toBeLessThanOrEqual(teamBox.x + teamBox.width)
    expect(cell.nameTop).toBeGreaterThanOrEqual(teamBox.y)
    expect(cell.nameBottom).toBeLessThanOrEqual(teamBox.y + teamBox.height)
    if (index % 2) expect(cell.x).toBeGreaterThanOrEqual(cells[index - 1].nameRight)
    if (index >= 2) {
      expect(cell.x).toBeCloseTo(cells[index - 2].x, 0)
      expect(cell.y).toBeGreaterThan(cells[index - 2].nameBottom)
    }
  }
  const glass = page.locator("[data-canvas-particle-group] > [data-slot=glass][data-intensity=subtle]")
  if (test.info().project.name === "chromium") {
    const session = await page.context().newCDPSession(page)
    const transparency = (value: string) => session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value }],
    })
    await transparency("reduce")
    await expect(glass).toHaveCSS("backdrop-filter", "none")
    await transparency("no-preference")
    await expect(glass).toHaveCSS("backdrop-filter", /blur\(28px\).*saturate/)
    const lightTint = await glass.evaluate(el => getComputedStyle(el).backgroundColor)
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await expect(glass).not.toHaveCSS("background-color", lightTint)
    await expect(glass).toHaveCSS("backdrop-filter", /blur\(28px\).*saturate/)
    await page.evaluate(() => document.documentElement.classList.remove("dark"))
    const outline = await page.locator("[data-canvas-particle-group]").boundingBox()
    if (!outline) throw new Error("Dashboard group has no bounds")
    await expect(page).toHaveScreenshot("starter-dashboard.png", { clip: {
      x: outline.x - 4, y: outline.y - 36, width: outline.width + 8, height: outline.height + 40,
    } })
  }
  await expect(team.locator("svg")).toHaveCount(0)
  await expect(objectives.getByRole("searchbox", { name: "Search objectives" })).toBeVisible()
  const recentFiles = page.getByRole("list", { name: "Recent files" })
  await expect(recentFiles.getByRole("button")).toHaveCount(3)
  const excerpt = recentFiles.getByText("Board meeting notes", { exact: true })
  await expect(excerpt).toBeVisible()
  await expect(excerpt).toHaveCSS("font-size", "6px")
  await expect(recentFiles.getByText("Meeting notes", { exact: true })).toHaveCSS("font-size", "12px")

  await team.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Ungroup" }).press("Enter")
  await expect(page.locator("[data-canvas-particle-group]")).toHaveCount(0)
  await team.click()
  await objectives.click({ modifiers: ["Shift"] })
  await objectives.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Group", exact: true }).click()
  const groupBar = (await page.getByRole("button", { name: "Select Group 1 group" }).boundingBox())!
  const activity = page.getByRole("article", { name: "Activity" })
  const originalActivity = await activity.boundingBox()
  const originalTeam = (await team.boundingBox())!
  await page.mouse.move(groupBar.x + groupBar.width / 2, groupBar.y + groupBar.height / 2)
  await page.mouse.down()
  await page.mouse.move(groupBar.x + groupBar.width / 2 + 24, groupBar.y + groupBar.height / 2, { steps: 4 })
  await page.mouse.up()
  expect((await team.boundingBox())!.x - originalTeam.x).toBeCloseTo(24, 0)
  expect(await activity.boundingBox()).toEqual(originalActivity)

  await page.getByRole("button", { name: "Menu", exact: true }).click()
  const nav = page.getByRole("navigation", { name: "Canvas particles" })
  const group = nav.getByRole("region", { name: "Group 1" })
  await expect(group.getByRole("button", { name: "Team", exact: true })).toBeVisible()
  await expect(group.getByRole("button", { name: "Objectives", exact: true })).toBeVisible()
  await nav.getByRole("button", { name: "Files", exact: true }).click()
  await page.getByRole("button", { name: "Board", exact: true }).click()
  await expect(team).toBeInViewport({ ratio: 1 })
  await page.getByRole("button", { name: "Remove Team" }).click()
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await expect(team).toHaveCount(0)
  await page.getByRole("button", { name: "Restore Team" }).click()
  await expect(team).toBeVisible()
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await expect(group.getByRole("button", { name: "Team", exact: true })).toBeVisible()
})

test("dragging the exposed group frame moves every member together at canvas zoom and saves their positions", async ({ page }) => {
  await page.setViewportSize({ width: 540, height: 700 })
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  const label = page.getByRole("button", { name: "Select Home group" })
  await expect(label).toBeInViewport()
  const cards = page.locator("[data-dashboard-particle]")
  const positions = () => cards.evaluateAll(elements => Object.fromEntries(elements.map(el => {
    const rect = el.getBoundingClientRect()
    return [el.getAttribute("data-dashboard-particle")!, { x: rect.x, y: rect.y }]
  })))
  const before = await positions()
  const frame = (await page.locator("[data-canvas-particle-group]").boundingBox())!
  const x = frame.x + 3, y = frame.y + frame.height / 2
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), { x, y })).toBe("Select Home group")
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 48, y + 32, { steps: 8 })
  await page.mouse.up()
  const after = await positions()
  expect(Object.keys(after)).toHaveLength(4)
  for (const title of Object.keys(after)) {
    expect(after[title].x - before[title].x).toBeCloseTo(48, 0)
    expect(after[title].y - before[title].y).toBeCloseTo(32, 0)
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout")!).positions)
  expect(saved).toHaveLength(4)
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  for (const node of saved) {
    const translation = await page.locator(`.react-flow__node[data-id="${node.id}"]`).evaluate(el => {
      const matrix = new DOMMatrix(getComputedStyle(el).transform)
      return { x: matrix.e, y: matrix.f }
    })
    expect(translation.x).toBeCloseTo(node.x, 1)
    expect(translation.y).toBeCloseTo(node.y, 1)
  }
})

test("Home group corner actions add visible members, select and ungroup", async ({ page }) => {
  const handle = page.getByRole("button", { name: "Select Home group", exact: true })
  await handle.hover()
  const menu = page.getByRole("button", { name: "Actions for Home group" })
  const add = page.getByRole("button", { name: "Add Home group to chat" })
  await add.click()
  await expect(page.locator('output[aria-label="Group draft"]')).toHaveText("Team, Objectives, Activity, Files")
  await handle.focus()
  await menu.click()
  await expect(page.getByRole("menuitem", { name: "Share…" })).toBeDisabled()
  await page.getByRole("menuitem", { name: "Select group" }).click()
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(4)
  await menu.click()
  await page.getByRole("menuitem", { name: "Ungroup" }).click()
  await expect(handle).toHaveCount(0)
})

test("renaming a group inline updates navigation and survives reload", async ({ page }) => {
  const menu = page.getByRole("button", { name: "Actions for Home group" })
  const handle = page.getByRole("button", { name: "Select Home group" })
  const input = page.getByRole("textbox", { name: "Group name" })
  async function startRename() {
    await handle.hover()
    await menu.click()
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
    await expect(input).toBeFocused()
  }
  await startRename()
  await input.fill("Discard")
  await input.press("Escape")
  await expect(handle).toBeFocused()
  await startRename()
  await input.fill("  Planning  ")
  await input.press("Enter")
  await expect(page.getByRole("button", { name: "Select Planning group" })).toBeFocused()
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await expect(page.getByRole("button", { name: "Select Planning group" })).toBeVisible()
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await expect(page.getByRole("region", { name: "Planning", exact: true })).toBeVisible()
})

test("Organization corner offers direct editing, canvas actions and chat", async ({ page }) => {
  const card = page.locator('[data-workspace-card="organization-overview"]')
  const edit = card.getByRole("link", { name: "Edit Organization" })
  await expect(edit).toHaveAttribute("href", "/workspace?edit=company")
  const box = (await card.boundingBox())!
  const pencil = (await edit.boundingBox())!
  expect(pencil.x).toBeGreaterThan(box.x + box.width)
  expect(pencil.y).toBeGreaterThan(box.y)
  await edit.click()
  await expect(page.locator("output")).toHaveText("edit")
  await card.getByRole("button", { name: "Actions for Organization" }).click()
  await expect(page.getByRole("menuitem", { name: "Share…" })).toBeDisabled()
  await page.getByRole("menuitem", { name: "Remove from canvas" }).click()
  await expect(page.locator("output")).toHaveText("remove")
  await card.getByRole("button", { name: "Add Organization to chat" }).click()
  await expect(page.locator("output")).toHaveText("Garden")
  await page.getByRole("button", { name: "View as reader" }).click()
  await expect(edit).toHaveCount(0)
})

test("hovering a member reveals the group resize grip and dragging saves frame size", async ({ page }) => {
  const outline = page.locator("[data-canvas-particle-group]")
  const handle = page.getByRole("button", { name: "Resize Home group" })
  const team = page.getByRole("article", { name: "Team" })
  await page.mouse.move(0, 0)
  await expect(handle).toHaveCSS("opacity", "0")
  await team.hover()
  await expect(handle).toHaveCSS("opacity", "1")
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(0)
  const card = await team.boundingBox()
  const before = (await outline.boundingBox())!
  const grip = (await handle.boundingBox())!
  const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 120, y + 16, { steps: 6 })
  await page.mouse.up()
  const after = (await outline.boundingBox())!
  expect(after.width - before.width).toBeCloseTo(180, 0)
  expect(after.height).toBe(before.height)
  expect(await team.boundingBox()).toEqual(card)
  const savedWidth = await outline.evaluate(el => (el as HTMLElement).style.width)
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await expect(outline).toHaveCSS("width", savedWidth)
  await handle.focus()
  await handle.press("ArrowLeft")
  await expect(outline).toHaveCSS("width", `${parseFloat(savedWidth) - 180}px`)
})

async function loadMagneticScene(page: Page, grouped = false) {
  await page.evaluate(grouped => {
    const positions = [
      { id: "dashboard-team", x: 0, y: 0 },
      { id: "dashboard-objectives", x: 720, y: 0 },
      { id: "dashboard-activity", x: 0, y: 280 },
      { id: "dashboard-files", x: 720, y: 280 },
    ]
    const memberships = positions.map(({ id, x }) => ({
      id, group: grouped && x === 0 ? { id: "review", title: "Review" } : null, at: 1,
    }))
    localStorage.setItem("dashboard-layout", JSON.stringify({
      memberships, positions: positions.map(position => ({ ...position, at: 1 })),
    }))
  }, grouped)
  await reopenDashboard(page)
}

test("moving the top member preserves the group frame during drag and after reload", async ({ page }) => {
  await loadMagneticScene(page, true)
  const frame = page.locator('[data-canvas-particle-group="review"]')
  const geometry = () => frame.evaluate(el => {
    const { left, top, width, height } = (el as HTMLElement).style
    return { left, top, width, height }
  })
  const initial = await geometry()
  const team = cardNode(page, "team")
  const original = await canvasPosition(team)
  const box = await bounds(team)
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 20, box.y + 80, { steps: 8 })
  expect(await geometry()).toEqual(initial)
  await page.mouse.up()
  expect((await canvasPosition(team)).y).toBeGreaterThan(original.y)
  await reopenDashboard(page)
  expect(await geometry()).toEqual(initial)
})

async function reopenDashboard(page: Page) {
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await expect(page.getByRole("article", { name: "Team" })).toBeInViewport({ ratio: 1 })
}

async function bounds(target: Locator) {
  const rect = await target.boundingBox()
  if (!rect) throw new Error("Missing canvas bounds")
  return rect
}

async function canvasPosition(target: Locator) {
  return target.evaluate(el => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform)
    return { x: matrix.e, y: matrix.f }
  })
}

const magneticPreview = (page: Page) => page.locator("[data-workspace-magnetic-preview]")
const cardNode = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="dashboard-${id}"]`)

test("particle drag saves its snapped destination and Escape cancels without a drop shadow", async ({ page }) => {
  await loadMagneticScene(page)
  const team = cardNode(page, "team")
  const original = await bounds(team)
  const from = { x: original.x + 35, y: original.y + 30 }
  const zoom = await page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const targetX = original.x + WIDGET_STEP.x * zoom
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 2, from.y)
  await page.mouse.move(from.x + targetX - original.x + 4, from.y + 4, { steps: 8 })
  const preview = magneticPreview(page)
  await expect(preview).toHaveCount(0)
  await page.mouse.move(from.x + 70, from.y + 40, { steps: 4 })
  await expect(preview).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.mouse.move(from.x + 80, from.y + 50)
  await page.mouse.up()
  expect(await canvasPosition(team)).toEqual({ x: 0, y: 0 })
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout")!).positions[0].at)).toBe(1)

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 2, from.y)
  await page.mouse.move(from.x + targetX - original.x + 4, from.y + 4, { steps: 8 })
  await expect(preview).toHaveCount(0)
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  expect((await bounds(team)).x).toBeCloseTo(targetX, 0)
  expect((await bounds(team)).y).toBeCloseTo(original.y, 0)
  const dropped = await canvasPosition(team)
  await reopenDashboard(page)
  expect(await canvasPosition(team)).toEqual(dropped)
})

for (const mode of ["selection", "group"] as const) {
  test(`magnetic ${mode} drag snaps its outer footprint and persists member offsets`, async ({ page }) => {
    await loadMagneticScene(page, mode === "group")
    const team = cardNode(page, "team")
    const activity = cardNode(page, "activity")
    const teamBox = await bounds(team)
    const activityBox = await bounds(activity)
    const zoom = await page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
    let start = { x: teamBox.x + 40, y: teamBox.y + 30 }
    if (mode === "group") {
      const footprint = await bounds(page.locator('[data-canvas-particle-group="review"]'))
      start = { x: footprint.x + 3, y: footprint.y + footprint.height / 2 }
    } else {
      await page.keyboard.down("Shift")
      await page.mouse.move(teamBox.x - 5, teamBox.y - 5)
      await page.mouse.down()
      await page.mouse.move(activityBox.x + activityBox.width + 5, activityBox.y + activityBox.height + 5, { steps: 8 })
      await page.mouse.up()
      await page.keyboard.up("Shift")
      await expect(page.locator(".react-flow__node.selected")).toHaveCount(2)
      start = { x: teamBox.x + 40, y: (teamBox.y + teamBox.height + activityBox.y) / 2 }
    }
    const deltaX = WIDGET_STEP.x * zoom
    const preview = magneticPreview(page)
    async function approachNeighbor() {
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(start.x + 2, start.y)
      await page.mouse.move(start.x + deltaX + 4, start.y + 4, { steps: 8 })
      await expect(preview).toHaveCount(0)
    }
    if (mode === "group") {
      await approachNeighbor()
      await page.keyboard.press("Escape")
      await page.mouse.up()
      await expect(preview).toHaveCount(0)
      expect(await canvasPosition(team)).toEqual({ x: 0, y: 0 })
      expect(await canvasPosition(activity)).toEqual({ x: 0, y: 280 })
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout")!).positions
        .every((position: { at: number }) => position.at === 1))).toBe(true)
    }
    await approachNeighbor()
    await page.mouse.up()
    await expect(preview).toHaveCount(0)
    const droppedTeam = await canvasPosition(team)
    const droppedActivity = await canvasPosition(activity)
    expect(droppedTeam.x).toBe(WIDGET_STEP.x)
    expect(droppedActivity.x).toBeCloseTo(droppedTeam.x, 0)
    expect(droppedActivity.y - droppedTeam.y).toBeCloseTo(280, 0)
    await reopenDashboard(page)
    expect(await canvasPosition(team)).toEqual(droppedTeam)
    expect(await canvasPosition(activity)).toEqual(droppedActivity)
  })
}

test("holding a particle over a group arms a cancellable drop and saves its membership", async ({ page }) => {
  await loadMagneticScene(page, true)
  const group = page.locator('[data-canvas-particle-group="review"]')
  const particle = cardNode(page, "objectives")
  const original = await bounds(particle)
  const member = await bounds(cardNode(page, "team"))
  const membership = () => page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout")!)
    .memberships.find((entry: { id: string }) => entry.id === "dashboard-objectives").group)
  const moveInside = () => page.mouse.move(member.x + 40, member.y + 30, { steps: 8 })
  async function drag() {
    await page.mouse.move(original.x + 40, original.y + 30)
    await page.mouse.down()
    await page.mouse.move(original.x + 42, original.y + 30)
    await moveInside()
  }

  await drag()
  await expect(group).toHaveAttribute("data-group-drop", "pending")
  await page.mouse.up()
  expect(await membership()).toBeNull()
  await loadMagneticScene(page, true)

  await drag()
  await expect(group).toHaveAttribute("data-group-drop", "pending")
  await page.mouse.move(original.x + 40, original.y + 30, { steps: 4 })
  await expect(group).not.toHaveAttribute("data-group-drop", /.+/)
  await moveInside()
  await expect(group.getByText("Drop to add to Review")).toBeVisible()
  expect(await membership()).toBeNull()
  await page.keyboard.press("Escape")
  await page.mouse.up()
  expect(await membership()).toBeNull()
  expect(await bounds(particle)).toEqual(original)

  await drag()
  await expect(group.getByText("Drop to add to Review")).toBeVisible()
  await expect(magneticPreview(page)).toHaveCount(0)
  await page.mouse.up()
  expect(await membership()).toMatchObject({ id: "review", title: "Review" })
  expect(await bounds(particle)).not.toEqual(original)
  const position = await canvasPosition(particle)
  await reopenDashboard(page)
  expect(await canvasPosition(particle)).toEqual(position)
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await expect(page.getByRole("region", { name: "Review" }).getByRole("button", { name: "Objectives", exact: true })).toBeVisible()
})

test("Dropping Organization directly onto Home saves its group membership", async ({ page }) => {
  const org = page.getByTestId("rf__node-organization-overview")
  const home = page.locator('[data-canvas-particle-group="dashboard-home"]')
  const team = page.getByRole("article", { name: "Team" })
  await expect(team).toBeInViewport()
  const source = await bounds(org)
  const target = await bounds(team)
  await page.mouse.move(source.x + 12, source.y + 8)
  await page.mouse.down()
  await page.mouse.move(target.x + 30, target.y + 24, { steps: 8 })
  await expect(home).toHaveAttribute("data-group-drop", "ready")
  await expect(magneticPreview(page)).toHaveCount(0)
  await expect.poll(async () => (await bounds(team)).x !== target.x || (await bounds(team)).y !== target.y).toBe(true)
  await team.evaluate(el => Promise.all(el.closest(".react-flow__node")!.getAnimations().map(animation => animation.finished)))
  const projectedTeam = await bounds(team)
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout") ?? "{}")
    .memberships?.find((entry: { id: string }) => entry.id === "organization-overview")?.group?.id)).toBe("dashboard-home")
  const group = await bounds(home)
  const card = await bounds(org)
  expect(card.x).toBeCloseTo(target.x, 0)
  expect(card.y).toBeCloseTo(target.y, 0)
  expect(await bounds(team)).toEqual(projectedTeam)
  expect(card.x).toBeGreaterThanOrEqual(group.x - 1)
  expect(card.y + card.height).toBeLessThanOrEqual(group.y + group.height + 1)
  const before = await canvasPosition(org)
  await org.focus()
  const teamAfter = await bounds(team)
  await org.press(teamAfter.x > card.x + 20 ? "Alt+ArrowRight" : "Alt+ArrowDown")
  await expect.poll(() => canvasPosition(org)).not.toEqual(before)
})

test("Library Organization previews the interior slot under the pointer and commits it", async ({ page }) => {
  const source = await bounds(page.getByText("Organization library card", { exact: true }))
  const team = page.getByRole("article", { name: "Team" })
  const original = await bounds(team)
  const drag = async () => {
    await page.mouse.move(source.x + source.width - 15, source.y + 20)
    await page.mouse.down()
    await page.mouse.move(original.x + 8, original.y + original.height / 2, { steps: 12 })
    await expect(page.locator('[data-canvas-particle-group="dashboard-home"]')).toHaveAttribute("data-group-drop", "ready")
  }
  await drag()
  await expect(magneticPreview(page)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect.poll(() => bounds(team)).toEqual(original)
  await drag()
  await page.mouse.up()
  const org = page.getByTestId("rf__node-organization-overview")
  await expect(org).toBeVisible()
  expect((await bounds(org)).x).toBeCloseTo(original.x, 0)
  expect((await bounds(org)).y).toBeCloseTo(original.y, 0)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-layout")!).memberships
    .find((item: { id: string }) => item.id === "organization-overview")?.group?.id)).toBe("dashboard-home")
})

test("Objectives particle searches active objectives without opening an editor", async ({ page }) => {
  const particle = page.getByRole("article", { name: "Objectives" })
  const search = particle.getByRole("searchbox", { name: "Search objectives" })
  await expect(particle.getByRole("listitem")).toHaveCount(4)
  await expect(particle.getByRole("button", { name: /^Options for/ })).toHaveCount(0)
  await search.fill("absent")
  await expect(particle.getByRole("status")).toHaveText("No matching objectives.")
  await search.fill("REPORT")
  await particle.getByText("Annual report", { exact: true }).click()
  await expect(particle.getByRole("button", { name: /Annual report/ })).toHaveCount(0)
  await expect(page.locator('[data-workspace-content-window="true"]')).toHaveCount(0)
})

test("Files opens a neighboring viewer, centers it and preserves placement and disconnected rails", async ({ page }) => {
  const tile = page.getByRole("button", { name: "Board packet", exact: true })
  const viewer = page.locator('.react-flow__node[data-id="dashboard-document:packet"]')
  const source = cardNode(page, "files")
  const edge = page.locator(".react-flow__edge").filter({ has: page.locator("path") })
  const zoom = () => page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const sourcePosition = await canvasPosition(source)
  await tile.press("Enter")
  await expect(viewer).toBeVisible()
  await expect.poll(zoom).toBeCloseTo(1, 3)
  await expect.poll(async () => {
    const box = await bounds(viewer)
    return Math.abs(box.x + box.width / 2 - 450)
  }).toBeLessThan(2)
  expect(await canvasPosition(source)).toEqual(sourcePosition)
  const origin = await canvasPosition(viewer)
  expect(Math.hypot(origin.x - sourcePosition.x, origin.y - sourcePosition.y)).toBeLessThan(1000)
  await expect(edge).toHaveCount(1)
  await edge.dispatchEvent("contextmenu", { clientX: 300, clientY: 300 })
  await page.getByRole("menuitem", { name: "Disconnect this link" }).click()
  await expect(edge).toHaveCount(0)
  const header = await bounds(viewer.locator("header"))
  await page.mouse.move(header.x + 30, header.y + 15)
  await page.mouse.down()
  await page.mouse.move(header.x + 100, header.y + 70, { steps: 6 })
  await page.mouse.up()
  const placed = await canvasPosition(viewer)
  expect(placed).not.toEqual(origin)
  await reopenDashboard(page)
  await expect(viewer).toHaveCount(1)
  expect(await canvasPosition(viewer)).toEqual(placed)
  await expect(edge).toHaveCount(0)
  await tile.press("Enter")
  await expect(viewer).toHaveCount(1)
  await page.getByRole("button", { name: "Close Board packet" }).click()
  await expect(viewer).toHaveCount(0)
  await expect(tile).toBeFocused()
  await tile.press("Enter")
  expect(await canvasPosition(viewer)).toEqual(placed)
  await expect(edge).toHaveCount(0)
})

test("Files reads the complete formatted roadmap document in the canvas", async ({ page }) => {
  await page.getByRole("button", { name: "Meeting notes", exact: true }).press("Enter")
  const viewer = page.getByRole("article", { name: "Meeting notes", exact: true })
  await expect(viewer.getByRole("heading", { name: "Workshop agenda" })).toBeVisible()
  await expect(viewer.getByRole("listitem")).toHaveText("Closing discussion")
  await expect(viewer.getByRole("link", { name: "Open original" })).toHaveCount(0)
  expect(page.context().pages()).toHaveLength(1)
})

test("compact Files viewer keeps close reachable at reading zoom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await reopenDashboard(page)
  const tile = page.getByRole("button", { name: "Board packet", exact: true })
  const before = await page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  expect(before).toBeLessThan(1)
  await tile.press("Enter")
  const close = page.getByRole("button", { name: "Close Board packet" })
  await expect(close).toBeInViewport({ ratio: 1 })
  const disconnect = page.getByRole("button", { name: "Disconnect from Files" })
  await expect(disconnect).toHaveCount(0)
  await expect.poll(() => page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(1, 3)
  await close.press("Enter")
  await expect(tile).toBeFocused()
})

test("Files uses the shared presets while tile density controls paging within its footprint", async ({ page }) => {
  const node = page.getByTestId("rf__node-dashboard-files")
  const grip = node.getByRole("slider", { name: "Resize Files" })
  await expect(grip).toHaveAttribute("aria-valuetext", "Large")
  await expect(node).toHaveCSS("width", "338px")
  await expect(node).toHaveCSS("height", "354px")
  await grip.press("Home")
  await expect(node).toHaveCSS("width", "158px")
  await expect(node.getByRole("button", { name: "Files page 2" })).toBeVisible()
  await grip.press("End")
  await expect(node).toHaveCSS("width", "628px")
  await expect(node).toHaveCSS("height", "300px")
  await node.getByRole("button", { name: "Files particle options" }).click()
  await page.getByRole("menuitem", { name: "Files grid size" }).press("ArrowRight")
  await page.getByRole("menuitem", { name: "Fewer columns" }).click()
  await expect(node).toHaveCSS("width", "628px")
  await expect(node.locator("[data-files-capacity]")).toHaveAttribute("data-files-capacity", "2")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await reopenDashboard(page)
  await expect(grip).toHaveAttribute("aria-valuetext", "Extra large")
  await expect(node.locator("[data-files-capacity]")).toHaveAttribute("data-files-capacity", "2")
})

test("Files thumbnail dimensions stay uniform with wrapped captions at every size", async ({ page }) => {
  const card = page.getByRole("article", { name: "Files" })
  const grip = card.getByRole("slider", { name: "Resize Files" })
  for (const capacity of [4, 3]) {
    if (capacity === 3) await grip.press("ArrowRight")
    await expect(card.locator("[data-files-capacity]")).toHaveAttribute("data-files-capacity", String(capacity))
    const tiles = card.locator("[data-dashboard-file-tile]")
    await expect(tiles).toHaveCount(3)
    const rects = await tiles.evaluateAll(elements => {
      const caption = elements[0].querySelector("[title] > span")!
      caption.textContent = "AnnualFinancialStatementsAndSupportingDocuments".repeat(4) + ".pdf"
      const image = document.createElement("canvas")
      image.width = 1600
      image.height = 900
      elements[1].querySelector("[aria-hidden=true] > *")!.append(image)
      return elements.map(el => {
        const rect = el.querySelector("[aria-hidden=true] > *")!.getBoundingClientRect()
        const cell = el.getBoundingClientRect()
        const label = el.querySelector("[title] > span")!.getBoundingClientRect()
        return { width: rect.width, height: rect.height,
          overflow: Math.max(cell.left - rect.left, rect.right - cell.right, rect.bottom - label.top,
            cell.left - label.left, label.right - cell.right, label.bottom - cell.bottom) }
      })
    })
    for (const rect of rects) expect(rect.overflow).toBeLessThan(1)
    expect(rects[0].height).toBeGreaterThan(20)
    for (const rect of rects.slice(1)) {
      expect(Math.abs(rect.height - rects[0].height)).toBeLessThan(1)
      expect(Math.abs(rect.width - rects[0].width)).toBeLessThan(1)
    }
  }
})

test("Files pins folders, browses their contents and preserves choices across reload", async ({ page }) => {
  const files = page.getByRole("article", { name: "Files" })
  await files.getByRole("button", { name: "Board packet", exact: true }).click({ button: "right" })
  await files.getByRole("button", { name: "Choose files" }).click()
  await files.getByRole("button", { name: /Board files/ }).click()
  await files.getByRole("button", { name: "Done" }).click()
  await files.getByRole("button", { name: "Board files", exact: true }).click()
  await expect(files.getByRole("button", { name: "Board packet" })).toBeVisible()
  await files.getByRole("button", { name: "Minutes", exact: true }).click()
  await expect(files.getByRole("button", { name: "Meeting notes" })).toBeVisible()
  await expect(files.getByRole("button", { name: "Board packet" })).toHaveCount(0)
  await files.getByRole("button", { name: "Back to previous view" }).click()
  await expect(files.getByRole("button", { name: "Minutes", exact: true })).toBeFocused()
  await files.getByRole("button", { name: "Back to previous view" }).click()
  await expect(files.getByRole("button", { name: "Board files", exact: true })).toBeFocused()
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await expect(files.getByRole("button", { name: "Board files", exact: true })).toBeVisible()
})

test("Files pages accept keyboard and pointer reordering across pages", async ({ page }) => {
  const card = page.getByRole("article", { name: "Files" })
  const options = card.getByRole("button", { name: "Files particle options" })
  const singlePage = (await card.boundingBox())!
  expect((await options.boundingBox())!.x).toBeGreaterThanOrEqual(singlePage.x + singlePage.width)
  await options.click()
  await page.getByRole("menuitem", { name: "Choose files" }).click()
  for (const name of ["Board files", "Minutes"]) {
    await card.getByRole("button", { name: new RegExp(name + "$") }).click()
  }
  await card.getByRole("button", { name: "Done" }).click()
  const list = card.getByRole("list", { name: "Recent files" })
  const secondPage = card.getByRole("button", { name: "Files page 2" })
  await card.getByRole("button", { name: "Files page 1" }).click()
  await expect(list.getByRole("listitem")).toHaveCount(4)
  const cardBox = (await card.boundingBox())!
  const dots = (await card.getByRole("navigation", { name: "File pages" }).boundingBox())!
  const menuBox = (await options.boundingBox())!
  expect(menuBox.y + menuBox.height).toBeLessThan(dots.y)
  expect(Math.abs(menuBox.x + menuBox.width / 2 - dots.x - dots.width / 2)).toBeLessThan(1)
  expect(dots.x).toBeGreaterThanOrEqual(cardBox.x + cardBox.width)
  expect(Math.abs(dots.y + dots.height / 2 - cardBox.y - cardBox.height / 2)).toBeLessThan(1)
  const transform = () => page.locator(".react-flow__viewport").evaluate(el => getComputedStyle(el).transform)
  const before = await transform()
  await list.hover()
  await page.mouse.wheel(0, 280)
  await expect(secondPage).toHaveAttribute("aria-current", "page")
  expect(await transform()).toBe(before)
  if (test.info().project.name === "chromium") {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
    const firstPage = card.getByRole("button", { name: "Files page 1" })
    await expect.poll(() => firstPage.evaluate(el => ({
      coarse: matchMedia("(pointer: coarse)").matches, height: (el as HTMLElement).offsetHeight,
    }))).toEqual({ coarse: true, height: 44 })
    const box = (await list.boundingBox())!
    const x = box.x + box.width / 2, y = box.y + box.height / 4
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    for (let step = 1; step <= 6; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + step * box.height / 12 }] })
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(firstPage).toHaveAttribute("aria-current", "page")
    expect(await transform()).toBe(before)
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false })
    await secondPage.click()
    await expect(secondPage).toHaveAttribute("aria-current", "page")
  }
  await list.getByRole("button", { name: "Minutes", exact: true }).click({ button: "right" })
  const editingMinutes = card.getByRole("button", { name: "Reorder Minutes" })
  await expect(card.getByRole("button", { name: "Done" })).toBeFocused()
  await editingMinutes.press("ArrowLeft")
  await expect(editingMinutes).toBeFocused()
  await expect(card.getByRole("button", { name: "Files page 1" })).toHaveAttribute("aria-current", "page")
  await expect(list.getByRole("listitem").last()).toHaveAttribute("data-dashboard-file-id", /^folder:/)
  // Hovering a page dot during a drag reveals its drop targets.
  const origin = (await editingMinutes.boundingBox())!
  const dot = (await secondPage.boundingBox())!
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2)
  await page.mouse.down()
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2, { steps: 12 })
  await expect(secondPage).toHaveAttribute("aria-current", "page")
  const target = (await list.getByRole("button", { name: "Reorder Board files" }).boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(editingMinutes).toBeVisible()
  await card.getByRole("button", { name: "Done" }).click()
  await page.reload()
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
  await secondPage.click()
  await expect(list.getByRole("button", { name: "Minutes", exact: true })).toBeVisible()
})

test("Files drops upload device bytes and retain returned IDs when a later upload fails", async ({ page }) => {
  const requests: string[] = []
  await page.route("**/api/account/organization-document-files?**", async route => {
    if (route.request().method() !== "POST") return route.fallback()
    requests.push(route.request().postDataBuffer()?.toString() ?? "")
    if (requests.length === 2) return route.fulfill({ status: 403, json: { error: "Upload denied." } })
    return route.fulfill({ json: { file: { id: "new-file", name: "Brief.txt", mimeType: "text/plain",
      sizeBytes: 16, createdAt: "2026-11-30", updatedAt: "2026-11-30", deletedAt: null } } })
  })
  const target = page.locator("[data-dashboard-file-drop]")
  await expect(target).toBeVisible()
  await expect(page.getByRole("article", {name: "Files"}).locator("input[type=file]")).toHaveCount(1)
  await target.evaluate(el => {
    const originalFetch = window.fetch
    window.fetch = async (url, init) => {
      const file = init?.body instanceof FormData && init.body.get("file")
      if (file instanceof File && file.name === "Brief.txt") el.setAttribute("data-uploaded-text", await file.text())
      return originalFetch(url, init)
    }
    const transfer = new DataTransfer()
    transfer.items.add(new File(["Device drop body"], "Brief.txt", {type: "text/plain"}))
    transfer.items.add(new File(["Denied"], "Denied.txt", {type: "text/plain"}))
    el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
  await expect.poll(() => requests.length).toBe(2)
  await expect(target).toHaveAttribute("data-uploaded-text", "Device drop body")
  expect(requests[0]).toContain('filename="Brief.txt"')
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.endsWith(":files:v1"))
    .flatMap(k => JSON.parse(localStorage.getItem(k)!)))).toContain("uploaded:new-file")
})

test("Files drops pin a library folder and a canvas file while retaining its original placement", async ({ page }) => {
  const files = page.getByRole("article", { name: "Files" })
  const target = files.locator("[data-dashboard-file-drop]")
  const photo = files.getByRole("button", { name: "Canvas photo", exact: true })
  await photo.click({ button: "right" })
  await files.getByRole("button", { name: "Remove Canvas photo from Files" }).click()
  await files.getByRole("button", { name: "Done" }).click()
  await expect(photo).toHaveCount(0)
  const source = page.getByTestId("rf__node-canvas-file")
  const original = await canvasPosition(source)
  const from = await bounds(source), to = await bounds(target)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await expect(target).toHaveAttribute("data-library-drag-over", "true")
  await page.mouse.up()
  await expect(photo).toBeVisible()
  expect(await canvasPosition(source)).toEqual(original)
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await page.getByRole("button", { name: "Folder drag source" }).dispatchEvent("dragstart", { dataTransfer: transfer })
  await target.dispatchEvent("drop", { dataTransfer: transfer })
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.endsWith(":files:v1"))
    .flatMap(k => JSON.parse(localStorage.getItem(k)!)))).toContain("folder:73efa1f0-b5ac-44dc-bd91-9fb345734b9a")
})

test("Files drops accept a Tools library card without placing another particle", async ({ page }) => {
  const files = page.getByRole("article", { name: "Files" })
  const photo = files.getByRole("button", { name: "Canvas photo", exact: true })
  await photo.click({ button: "right" })
  await files.getByRole("button", { name: "Remove Canvas photo from Files" }).click()
  await files.getByRole("button", { name: "Done" }).click()
  const target = files.locator("[data-dashboard-file-drop]")
  const start = await bounds(page.locator("[data-draggable=true]").filter({ hasText: "Tool file" }))
  const end = await bounds(target)
  await page.mouse.move(start.x + start.width / 3, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 15 })
  await expect(target).toHaveAttribute("data-library-drag-over", "true")
  await page.mouse.up()
  await expect(photo).toBeVisible()
  await expect(page.locator(".react-flow__node-workspace-particle")).toHaveCount(1)
})

test("Files drops import mixed desktop files and nested folders, preserving empty folders and partial success", async ({ page }) => {
  type Folder = { id: string; name: string; parentId: string | null; items: string[]; revision: number }
  const folders: Folder[] = []
  const uploads: string[] = []
  await page.route("**/api/account/document-folders?**", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { canEdit: true, canManage: true, folders } })
    const command = route.request().postDataJSON()
    if (command.action === "create") folders.push({ id: command.folderId, name: command.name, parentId: command.parentId, items: [], revision: 1 })
    if (command.action === "add") folders.find(folder => folder.id === command.folderId)!.items.push(...command.items)
    return route.fulfill({ json: { saved: true } })
  })
  await page.route("**/api/account/organization-document-files?**", async route => {
    if (route.request().method() !== "POST") return route.fallback()
    const name = route.request().postDataBuffer()!.toString().match(/filename="([^"]+)"/)![1]
    uploads.push(name)
    if (name === "Denied.txt") return route.fulfill({ status: 403, json: { error: "Upload denied." } })
    return route.fulfill({ json: { file: { id: name, name, mimeType: "text/plain", sizeBytes: 4,
      createdAt: "2026-11-30", updatedAt: "2026-11-30", deletedAt: null } } })
  })
  const files = page.getByRole("article", { name: "Files" })
  await expect(files.locator("input[type=file]")).toHaveCount(1)
  await files.locator("[data-dashboard-file-drop]").evaluate(target => {
    const file = (name: string) => ({ name, isFile: true, isDirectory: false, file: (ok: (file: File) => void) => ok(new File(["test"], name)) })
    const directory = (name: string, batches: unknown[][]) => ({ name, isDirectory: true, isFile: false,
      createReader: () => ({ readEntries: (ok: (batch: unknown[]) => void) => ok(batches.shift() ?? []) }) })
    const tree = directory("Handbook", [[directory("Archive", [[]])], [file("Denied.txt"), file("Readme.txt")]])
    const transfer = new DataTransfer()
    transfer.items.add(new File(["test"], "Loose.txt"))
    Object.defineProperty(transfer, "items", { value: [
      { kind: "file", webkitGetAsEntry: () => tree },
      { kind: "file", getAsFile: () => new File(["test"], "Loose.txt") },
    ] })
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
  await expect.poll(() => uploads).toEqual(["Denied.txt", "Readme.txt", "Loose.txt"])
  const root = folders.find(folder => folder.name === "Handbook")!
  expect(root.items).toEqual(["uploaded:Readme.txt"])
  expect(folders.find(folder => folder.parentId === root.id)).toMatchObject({ name: "Archive", items: [] })
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.endsWith(":files:v1"))
    .flatMap(k => JSON.parse(localStorage.getItem(k)!)))).toEqual(expect.arrayContaining(["folder:" + root.id, "uploaded:Loose.txt"]))
  await files.getByRole("button", { name: "Handbook", exact: true }).click()
  await expect(files.getByRole("button", { name: "Archive", exact: true })).toBeVisible()
  await expect(files.getByRole("button", { name: "Readme.txt", exact: true })).toBeVisible()
})

async function mountNativeGroup(page: Page, rows = 1) {
  const ids = ["1", "2", "3"].map(index => `00000000-0000-4000-8000-${index.padStart(12, "0")}`)
  await page.evaluate(({ ids, rows }) => {
    const group = { id: "arranged", title: "Arranged" }
    localStorage.setItem("dashboard-layout", JSON.stringify({
      positions: [],
      memberships: ids.map(id => ({ id, group, at: 1 })),
      groupSizes: [{ id: group.id, x: 130, y: 290, width: 538, height: rows * 196 - 18, at: 1 }],
    }))
  }, { ids, rows })
  await page.goto("https://dashboard.test/?particle-arrangement")
  const [a, b, c] = ids.map(id => page.getByTestId(`rf__node-${id}`))
  const mount = async () => {
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ type: "module", content: script })
    await expect(a).toBeInViewport()
    await expect(c).toBeInViewport()
  }
  await mount()
  const savedRevision = () => page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-arrangement-graph") ?? "{}").revision ?? 0)
  return { a, b, c, mount, savedRevision }
}

test("native group reorders through drag and Alt+Arrow with one save per accepted action", async ({ page }) => {
  const { a, b, c, mount, savedRevision } = await mountNativeGroup(page)
  const dragToLastSlot = async () => {
    const start = await bounds(a)
    const target = await bounds(c)
    await page.mouse.move(start.x + 20, start.y + 20)
    await page.mouse.down()
    await page.mouse.move(target.x + 20, target.y + 20, { steps: 10 })
    await expect(magneticPreview(page)).toHaveCount(0)
    await expect.poll(async () => (await canvasPosition(b)).x).toBe(140)
    await expect.poll(async () => (await canvasPosition(c)).x).toBe(320)
  }

  await dragToLastSlot()
  expect(await savedRevision()).toBe(0)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect.poll(async () => (await canvasPosition(a)).x).toBe(140)
  await expect.poll(async () => (await canvasPosition(b)).x).toBe(320)
  expect(await savedRevision()).toBe(0)

  await dragToLastSlot()
  await page.mouse.up()
  await expect.poll(savedRevision).toBe(1)
  await expect.poll(async () => (await canvasPosition(a)).x).toBe(500)
  await a.press("Alt+ArrowLeft")
  await expect.poll(savedRevision).toBe(2)
  await expect.poll(async () => (await canvasPosition(a)).x).toBe(320)

  await page.reload()
  await mount()
  expect(await savedRevision()).toBe(2)
  expect(await canvasPosition(b)).toMatchObject({ x: 140, y: 300 })
  expect(await canvasPosition(a)).toMatchObject({ x: 320, y: 300 })
  expect(await canvasPosition(c)).toMatchObject({ x: 500, y: 300 })
})

test("native group Size menu records resize and displacement as one undoable operation", async ({ page }) => {
  const { a, b, c, savedRevision } = await mountNativeGroup(page, 4)
  const frame = page.locator('[data-canvas-particle-group="arranged"]')
  const frameStyle = () => frame.evaluate(element => (element as HTMLElement).getAttribute("style"))
  const originalFrame = await frameStyle()
  const openSize = async () => {
    await a.hover()
    await a.getByRole("button", { name: "Actions for Launch" }).press("Enter")
    await page.getByRole("menuitem", { name: "Size", exact: true }).press("ArrowRight")
    await expect(page.getByRole("menuitemradio", { name: "Medium" })).toBeVisible()
  }
  await openSize()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  expect(await savedRevision()).toBe(0)

  await openSize()
  await page.getByRole("menuitemradio", { name: "Medium" }).press("Enter")
  await expect.poll(savedRevision).toBe(1)
  await expect(a).toHaveCSS("width", "338px")
  expect(await canvasPosition(a)).toMatchObject({ x: 140, y: 300 })
  expect(await canvasPosition(b)).toMatchObject({ x: 500, y: 300 })
  expect(await canvasPosition(c)).toMatchObject({ x: 140, y: 692 })
  expect(await frameStyle()).toBe(originalFrame)
  const batch = await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-arrangement-batch")!))
  expect(batch.requireExactRevision).toBe(true)
  expect(batch.operations.map((operation: { kind: string }) => operation.kind)).toEqual(["put_particle", "move_particles"])

  await page.getByRole("button", { name: "Undo group operation" }).click()
  await expect.poll(savedRevision).toBe(2)
  await expect(a).toHaveCSS("width", "158px")
  expect(await canvasPosition(b)).toMatchObject({ x: 320, y: 300 })
  expect(await canvasPosition(c)).toMatchObject({ x: 500, y: 300 })
  expect(await frameStyle()).toBe(originalFrame)
})
