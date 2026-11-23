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
  await expect(work.getByRole("button", { name: "Annual report" })).toBeVisible()
  expect((await work.boundingBox())!.height).toBeGreaterThan(sidebar!.height)
  await row.hover()
  const plan = page.getByRole("region", { name: "Community workshop plan" })
  await expect(plan).toBeVisible()
  await expect(plan.locator("svg path")).toHaveCount(1)
  await expect(page.getByTestId("opened-node")).toBeEmpty()
  await row.click()
  await page.getByRole("button", { name: "Toggle chat" }).click()
  await expect(work).toBeVisible()
  await expect(plan).toBeVisible()
  await plan.getByRole("button", { name: "Invite community partners" }).click()
  await expect(page.getByTestId("opened-node")).toHaveText("00000000-0000-4000-8000-000000000004")
  await work.getByRole("button", { name: "Work", exact: true }).click()
  await expect(row).toBeHidden()
  await work.getByRole("button", { name: "Work", exact: true }).click()
  await expect(row).toBeVisible()
})

test("compact Work sidebar opens a plan with the keyboard and restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const work = page.getByRole("complementary", { name: "Work", exact: true })
  const row = work.getByRole("button", { name: "Community workshop", exact: true })
  await row.focus()
  await row.press("Enter")
  const plan = page.getByRole("region", { name: "Community workshop plan" })
  await expect(plan.getByRole("button", { name: "Invite community partners" })).toBeVisible()
  const bounds = await page.getByRole("dialog").boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
  await row.press("Escape")
  await expect(plan).toBeHidden()
  await expect(work.getByRole("button", { name: "Work", exact: true })).toBeFocused()
})
