import { expect, test, type Page } from "@playwright/test"
import { build } from "vite"
import { resolve } from "node:path"
import { readFileSync } from "node:fs"
import type {} from "./boundary"

let script = ""
test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
    plugins: [{ name: "note-editor-boundary", enforce: "pre", resolveId(source) {
      if (source.endsWith("/lib/note-editor-client") || source.endsWith("/lib/note-editor-client.ts")) return resolve(__dirname, "boundary.ts")
      if (source === "next/navigation") return "\0navigation"
    }, load(id) {
      if (id === "\0navigation") return "const router={refresh(){}}; export function useRouter(){return router}"
      // Optional immutable source input for proving the regression against a prior revision.
      if (id.endsWith("/hooks/use-note-editor.ts") && process.env.P03_NOTE_EDITOR_SOURCE)
        return readFileSync(process.env.P03_NOTE_EDITOR_SOURCE, "utf8")
    } }],
    esbuild: { jsx: "automatic" }, define: { "process.env.NODE_ENV": JSON.stringify("development") },
    build: { write: false, minify: false, rollupOptions: { input: resolve(__dirname, "fixture.tsx"), output: { inlineDynamicImports: true } } },
  })
  if (Array.isArray(result) || !("output" in result)) throw new Error("Expected fixture bundle")
  script = result.output.filter(entry => entry.type === "chunk").map(entry => entry.code).join("\n")
})
test.beforeEach(async ({ page }) => {
  page.on("pageerror", error => console.error(error.message))
  await page.route("https://note-editor.test/", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.goto("https://note-editor.test/")
  await page.addScriptTag({ content: script, type: "module" })
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue("org-a/note-a")
})
const pending = (page: Page, count: number) => expect.poll(() => page.evaluate(() => window.noteHarness.pending())).toBe(count)
const release = (page: Page, outcome: "saved" | "failed" | "lost" = "saved") => page.evaluate(value => window.noteHarness.release(0, value), outcome)
async function edit(page: Page, body: string) {
  await page.getByLabel("Body", { exact: true }).fill(body)
  await page.getByRole("button", { name: "Save", exact: true }).click()
}

for (const destination of ["note", "organization"] as const) {
  test(`late save cannot overwrite the next ${destination} or clear its pending save`, async ({ page }) => {
    await edit(page, "Old draft")
    await pending(page, 1)
    await page.getByRole("button", { name: `Switch ${destination}` }).click()
    const next = destination === "note" ? "org-a/note-b" : "org-b/note-a"
    await expect(page.getByLabel("Body", { exact: true })).toHaveValue(next)
    await edit(page, "Current draft")
    await pending(page, 2)
    await release(page)
    await expect(page.getByLabel("Body", { exact: true })).toHaveValue("Current draft")
    await expect(page.getByLabel("Canonical body")).toHaveText(next)
    await expect(page.getByLabel("Pending")).toHaveText("true")
    await release(page)
    await expect(page.getByLabel("Canonical body")).toHaveText("Current draft")
    await page.getByRole("button", { name: "Reopen" }).click()
    await expect(page.getByLabel("Body", { exact: true })).toHaveValue("Current draft")
  })
}
test("late failure cannot replace the new source error or retain old retry state", async ({ page }) => {
  await edit(page, "Old draft"); await pending(page, 1)
  await page.getByRole("button", { name: "Switch note" }).click()
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue("org-a/note-b")
  await release(page, "failed")
  await expect(page.getByLabel("Error")).toHaveText("none")
  await edit(page, "New draft"); await pending(page, 1); await release(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("New draft")
})
test("late delete cannot clear the new source or its pending state", async ({ page }) => {
  await page.getByRole("button", { name: "Delete", exact: true }).click(); await pending(page, 1)
  await page.getByRole("button", { name: "Switch note" }).click()
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue("org-a/note-b")
  await edit(page, "Retained draft"); await pending(page, 2)
  await release(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("org-a/note-b")
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue("Retained draft")
  await expect(page.getByLabel("Pending")).toHaveText("true")
  await release(page)
  await expect(page.getByLabel("Canonical body")).toHaveText("Retained draft")
})
test("same-source lost reply retries exact operation before saving later typing and reopening", async ({ page }) => {
  await edit(page, "Reviewed draft"); await pending(page, 1)
  await page.getByLabel("Body", { exact: true }).fill("Later typing")
  await release(page, "lost")
  await expect(page.getByLabel("Error")).toHaveText("Unable to confirm save")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await pending(page, 1)
  const calls = await page.evaluate(() => window.noteHarness.calls())
  expect(calls).toHaveLength(3)
  expect(calls[1]).toEqual(calls[0])
  expect(calls[2].id).not.toBe(calls[0].id)
  expect(calls[2].body?.content).toBe("Later typing")
  await release(page)
  await expect(page.getByLabel("Dirty")).toHaveText("false")
  await page.getByRole("button", { name: "Reopen" }).click()
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue("Later typing")
})
