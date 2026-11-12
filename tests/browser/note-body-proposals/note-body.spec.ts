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
async function propose(page: Page) {
  await page.getByRole("textbox", { name: "Replacement body for Existing brief" }).fill("Human reviewed body\nRetained details and next steps.")
  await expect(page.getByRole("region", { name: "Proposed note replacements" })).toContainText("Human reviewed body")
  await page.getByRole("button", { name: "Add proposal", exact: true }).click()
  await expect(page.getByLabel("Proposal status")).toHaveText("pending")
  await expect(page.getByLabel("Canonical body")).toHaveText("Original body\nKeep the exact note identity.")
}
test("edit, Add, owner accept and reopen preserve identities and unrelated plan content", async ({ page }) => {
  await propose(page)
  const staged = await canonical(page)
  await mount(page)
  await expect(page.getByLabel("Proposal status")).toHaveText("pending")
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByLabel("Proposal status")).toHaveText("accepted")
  await expect(page.getByLabel("Canonical body")).toHaveText("Human reviewed body\nRetained details and next steps.")
  const saved = await canonical(page)
  expect(saved.particles.map((item: { id: string }) => item.id)).toEqual(staged.particles.map((item: { id: string }) => item.id))
  expect(saved.particles[2]).toEqual(staged.particles[2])
  expect(saved.particles[1].description).toBe(staged.particles[1].description)
  for (const field of ["id", "particleIds", "links", "assignments"]) expect(saved.particles[0].data.planning.plans[0][field]).toEqual(staged.particles[0].data.planning.plans[0][field])
  await mount(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("Human reviewed body\nRetained details and next steps.")
  await page.getByRole("button", { name: "Add proposal", exact: true }).click()
  expect(await canonical(page)).toEqual(saved)
})
test("collaborator edits block stale acceptance without replacing the canonical body", async ({ page }) => {
  await propose(page)
  await page.getByRole("button", { name: "Collaborator edits note", exact: true }).click()
  await expect(page.getByLabel("Canonical body")).toHaveText("Collaborator version")
  const before = await canonical(page)
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("proposed note changed")
  expect(await canonical(page)).toEqual(before)
  await mount(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("Collaborator version")
})
test("lost acceptance reply retries the exact batch once and reloads without duplicate artifacts", async ({ page }) => {
  await propose(page)
  await page.getByLabel("Lose next acceptance reply").check()
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Reply lost")
  const committed = await canonical(page)
  await mount(page)
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  const calls = await page.evaluate(() => JSON.parse(localStorage.getItem("calls")!))
  expect(calls[2]).toEqual(calls[1])
  expect(await canonical(page)).toEqual(committed)
  expect(committed.particles).toHaveLength(3)
  await expect(page.getByLabel("Canonical body")).toHaveText("Human reviewed body\nRetained details and next steps.")
})
test("member cannot accept owner-reviewed body changes", async ({ page }) => {
  await propose(page)
  const before = await canonical(page)
  await page.getByLabel("Organization owner").uncheck()
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Only the organization owner")
  expect(await canonical(page)).toEqual(before)
})
