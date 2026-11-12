import { expect, test, type Page } from "@playwright/test"
import { build } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"

let script = "", css = ""
test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
    plugins: [{ name: "pure-feature-entries", enforce: "pre", resolveId(source) {
      if (source.endsWith("/features/organization-forms/client")) return "\0form-builder"
      if (source.endsWith("/features/workspace-data-views")) return "\0data-view-contracts"
      if (source.endsWith("/features/workspace-particles")) return "\0particle-contracts"
    }, load(id) {
      if (id === "\0form-builder") return `export { OrganizationFormBuilder } from ${JSON.stringify(resolve("src/features/organization-forms/components/organization-form-builder.tsx"))}`
      if (id === "\0data-view-contracts") return ["project-source", "existing-source"].map(file => `export * from ${JSON.stringify(resolve(`src/features/workspace-data-views/lib/${file}.ts`))}`).join("\n")
      if (id === "\0particle-contracts") return `export { getParticleCapabilityCatalog } from ${JSON.stringify(resolve("src/features/workspace-particles/lib/particle-registry.ts"))}`
    } }],
    esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
    define: { "process.env.NODE_ENV": JSON.stringify("development"), "process.env.NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION": JSON.stringify("0") },
    build: { write: false, minify: false, rollupOptions: { input: resolve(__dirname, "fixture.tsx"), output: { inlineDynamicImports: true } } },
  })
  if (Array.isArray(result) || !("output" in result)) throw Error("Expected fixture bundle")
  for (const entry of result.output) {
    if (entry.type === "chunk") script += entry.code
    else if (entry.fileName.endsWith(".css")) css += entry.source
  }
})
const mount = async (page: Page) => {
  await page.goto("https://note-proposal.test/")
  await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script, type: "module" })
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", error => console.error(error.message))
  await page.route("https://note-proposal.test/", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await mount(page)
})
const canonical = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("canonical-graph")!))
async function replace(page: Page) {
  await page.getByRole("textbox", { name: "Replacement body for Existing brief" }).fill("Human refinement\nKeep unmentioned work.")
  await page.getByRole("button", { name: "Replace pending proposal", exact: true }).click()
}
test("refine pending work, replace, reload and accept preserves IDs/history and unchanged work", async ({ page }) => {
  await replace(page)
  await expect(page.getByLabel("Proposal status")).toHaveText("replaced")
  await expect(page.getByLabel("Canonical body")).toContainText("Original body")
  const staged = await canonical(page)
  const planning = staged.particles[0].data.planning
  expect(planning.proposals.map((p: { status: string }) => p.status)).toEqual(["superseded", "pending"])
  expect(planning.proposals[1].planId).toBe(planning.plans[0].id)
  expect(planning.plans[0].title).toBe("Accepted plan")
  await mount(page)
  await expect(page.getByLabel("Proposal status")).toHaveText("replaced")
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByLabel("Canonical body")).toHaveText("Human refinement\nKeep unmentioned work.")
  const saved = await canonical(page)
  expect(saved.particles.map((p: { id: string }) => p.id)).toEqual(staged.particles.map((p: { id: string }) => p.id))
  expect(saved.particles[2]).toEqual(staged.particles[2])
  expect(saved.particles[0].data.planning.proposals[0]).toEqual(planning.proposals[0])
  await mount(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("Human refinement\nKeep unmentioned work.")
})
test("lost replacement reply retries the same batch and creates one replacement", async ({ page }) => {
  await page.getByLabel("Lose next replacement reply").check()
  await replace(page)
  await expect(page.getByRole("alert")).toContainText("Reply lost")
  const committed = await canonical(page)
  await page.getByRole("button", { name: "Replace pending proposal", exact: true }).click()
  await expect(page.getByLabel("Proposal status")).toHaveText("replaced")
  expect(await canonical(page)).toEqual(committed)
  const calls = await page.evaluate(() => JSON.parse(localStorage.getItem("calls")!))
  expect(calls[0].batch).toEqual(calls[1].batch)
  expect(committed.particles[0].data.planning.proposals).toHaveLength(2)
})
test("collaborator note changes block supersession without losing either version", async ({ page }) => {
  await page.getByRole("button", { name: "Collaborator edits note" }).click()
  const before = await canonical(page)
  await replace(page)
  await expect(page.getByRole("alert")).toContainText("changed")
  expect(await canonical(page)).toEqual(before)
  await expect(page.getByRole("textbox", { name: "Replacement body for Existing brief" })).toHaveValue("Human refinement\nKeep unmentioned work.")
})
test("another editor cannot supersede the original author's proposal", async ({ page }) => {
  await page.getByLabel("Organization owner").uncheck()
  await replace(page)
  await expect(page.getByRole("alert")).toContainText("author")
  expect(await canonical(page)).toBeNull()
})
