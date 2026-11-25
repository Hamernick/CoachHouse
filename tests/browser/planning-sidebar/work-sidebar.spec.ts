import { expect, test as base } from "@playwright/test"
import { build } from "vite"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
import { resolve } from "node:path"

type FixtureBundle = { script: string; css: string }
async function compileSidebar(): Promise<FixtureBundle> {
  const bundle = await build({
    configFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
    esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
    build: { write: false, minify: false, rollupOptions: {
      input: resolve(__dirname, "work-sidebar-fixture.tsx"), output: { inlineDynamicImports: true },
    } },
  })
  if (Array.isArray(bundle) || !("output" in bundle)) throw new Error("Expected browser bundle")
  const script = bundle.output.flatMap(entry => entry.type === "chunk" ? [entry.code] : []).join("")
  const css = bundle.output.flatMap(entry => entry.type === "asset" && entry.fileName.endsWith(".css") ? [String(entry.source)] : []).join("")
  return { script, css }
}
const test = base.extend<object, { sidebar: FixtureBundle }>({
  sidebar: [async ({}, use) => { await use(await compileSidebar()) }, { scope: "worker", timeout: 180000 }],
})
test.beforeEach(async ({ page, sidebar }) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>')
  await page.addStyleTag({ content: sidebar.css })
  await page.addScriptTag({ type: "module", content: sidebar.script })
})

test("attached Work sidebar creates a named item inline and stays open across chat minimization", async ({ page }) => {
  const work = page.getByRole("complementary", { name: "Work", exact: true })
  const row = work.getByRole("button", { name: "Community workshop", exact: true })
  await expect(row).toBeVisible()
  await expect(page.getByRole("form", { name: "Chat composer" }).getByRole("button", { name: "Work", exact: true })).toBeHidden()
  const host = await page.locator("[data-work-chat-host]").boundingBox()
  const sidebar = await work.boundingBox()
  expect(sidebar!.x).toBeCloseTo(host!.x + host!.width + 6, 0)
  await work.getByRole("button", { name: "Add work item" }).click()
  const name = work.getByRole("textbox", { name: "Work item name" })
  await expect(name).toBeFocused()
  await name.fill("Discard me")
  await name.press("Escape")
  await expect(work.getByText("Discard me")).toHaveCount(0)
  await work.getByRole("button", { name: "Add work item" }).click()
  await name.fill("Annual report")
  await name.press("Enter")
  await expect(work.getByRole("button", { name: "Annual report", exact: true })).toBeVisible()
  expect((await work.boundingBox())!.height).toBeGreaterThan(sidebar!.height)
  const child = page.locator('.react-flow__node[data-id="00000000-0000-4000-8000-000000000004"]')
  await row.hover()
  await expect(child).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(work.getByRole("button", { name: "Annual report", exact: true })).toHaveAttribute("aria-pressed", "true")
  await row.click()
  await expect(row).toHaveAttribute("aria-pressed", "true")
  await expect(work.getByRole("button", { name: "Annual report", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Toggle chat" }).click()
  await expect(child).toBeVisible()
  await row.click()
  await expect(child).toBeHidden()
  const report = work.getByRole("button", { name: "Annual report", exact: true })
  await report.focus()
  await report.press("Alt+ArrowUp")
  await expect(work.locator('[data-sidebar="menu-sub-item"]').first()).toHaveText("Annual report")
  const first = await report.boundingBox(), second = await row.boundingBox()
  await page.mouse.move(first!.x + 15, first!.y + first!.height / 2)
  await page.mouse.down()
  await page.mouse.move(second!.x + 15, second!.y + second!.height * 0.8, { steps: 15 })
  await page.mouse.up()
  await expect(work.locator('[data-sidebar="menu-sub-item"]').first()).toHaveText("Community workshop")
})

test("compact Work opens beside the plus and stays available when chat is minimized", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const work = page.getByRole("complementary", { name: "Work", exact: true })
  const composer = page.getByRole("form", { name: "Chat composer" })
  const toggle = composer.getByRole("button", { name: "Work", exact: true })
  const plus = composer.getByRole("button", { name: "Add files and more" })
  const row = work.getByRole("button", { name: "Community workshop", exact: true })
  const child = page.locator('.react-flow__node[data-id="00000000-0000-4000-8000-000000000004"]')
  await expect(work).toBeHidden()
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  const toggleBounds = (await toggle.boundingBox())!
  const plusBounds = (await plus.boundingBox())!
  expect(toggleBounds.x - plusBounds.x - plusBounds.width).toBeCloseTo(4, 0)
  expect(toggleBounds.y + toggleBounds.height / 2).toBeCloseTo(plusBounds.y + plusBounds.height / 2, 0)
  await plus.focus()
  await plus.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab")
  await expect(toggle).toBeFocused()
  await toggle.press("Enter")
  await expect(work.getByRole("button", { name: "Close Work" })).toBeFocused()
  const bounds = (await work.boundingBox())!
  expect((await composer.boundingBox())!.y - bounds.y - bounds.height).toBeCloseTo(6, 0)
  await row.focus()
  await expect(child).toBeVisible()
  await row.press("Enter")
  await expect(row).toHaveAttribute("aria-pressed", "true")
  await row.press("Escape")
  await expect(child).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(work).toBeHidden()
  await page.getByRole("button", { name: "Toggle chat" }).click()
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(row).toBeVisible()
})

test("pin keeps the exact hover position when saved board coordinates are offscreen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const row = page.getByRole("button", { name: "Community workshop", exact: true })
  const root = page.locator('.react-flow__node[data-id="00000000-0000-4000-8000-000000000100"]')
  const child = page.locator('.react-flow__node[data-id="00000000-0000-4000-8000-000000000004"]')
  await row.hover()
  await expect(root).toBeInViewport()
  const before = [await root.boundingBox(), await child.boundingBox()]
  await row.click()
  await expect(row).toHaveAttribute("aria-pressed", "true")
  expect([await root.boundingBox(), await child.boundingBox()]).toEqual(before)
})

test("row menu manages an objective without toggling its tree", async ({ page }) => {
  const options = (title: string) => page.getByRole("button", { name: "Options for " + title, exact: true })
  await options("Community workshop").click()
  await expect(page.locator('[aria-roledescription="sortable"]').first()).toHaveAttribute("aria-pressed", "false")
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const name = page.getByRole("textbox", { name: "Work item name" })
  await name.fill("Outreach")
  await name.press("Enter")
  await options("Outreach").click()
  await page.getByRole("menuitem", { name: "Duplicate" }).click()
  await options("Outreach (copy)").click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  await page.getByRole("button", { name: "Cancel" }).click()
  await options("Outreach (copy)").click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
  await expect(options("Outreach (copy)")).toHaveCount(0)
  await options("Outreach").click()
  await page.getByRole("menuitem", { name: "Move to workspace" }).click()
  await page.getByRole("button", { name: "Starting workspace" }).click()
  await expect(options("Outreach")).toHaveCount(0)
})

test("a saved funding opportunity appears once in Work and opens its existing card", async ({ page }) => {
  const work = page.getByRole("complementary", { name: "Work", exact: true })
  const row = work.locator('[data-work-item-kind="opportunity"]').getByRole("button", { name: "Neighborhood Grant", exact: true })
  const card = page.locator('.react-flow__node[data-id="00000000-0000-4000-8000-000000000011"]')
  await expect(row).toHaveCount(0)
  await page.getByRole("button", { name: "Load saved opportunity" }).click()
  await page.getByRole("button", { name: "Load saved opportunity" }).click()
  await expect(row).toHaveCount(1)
  await expect(card).toBeHidden()
  await row.focus()
  await row.press("Enter")
  await expect(row).toHaveAttribute("aria-pressed", "true")
  await expect(card).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
