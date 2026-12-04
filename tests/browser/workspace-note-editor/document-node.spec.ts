import { expect, test, type Page } from "@playwright/test"
import { build } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
import type {} from "./boundary"

let script = "", css = ""
test.beforeAll(async () => {
  test.setTimeout(90_000)
  const result = await build({
    configFile: false, logLevel: "error", worker: { format: "es" },
    resolve: { alias: [
      { find: "@/features/workspace-particles/client", replacement: resolve("src/features/workspace-particles/components/notes-editor.tsx") },
      { find: /^@\/features\/workspace-data-views$/, replacement: "\0dataViewSchema" },
      { find: "@/features/workspace-ai/client", replacement: "\0assistance" },
      { find: "@", replacement: resolve("src") },
    ] },
    plugins: [{ name: "document-node-boundary", enforce: "pre", resolveId(source) {
      if (source.endsWith("/lib/note-editor-client")) return resolve(__dirname, "boundary.ts")
      if (source === "next/navigation") return "\0navigation"
    }, load(id) {
      if (id === "\0dataViewSchema") return 'export * from "@/features/workspace-data-views/lib/project-source"; export * from "@/features/workspace-data-views/lib/existing-source"'
      if (id === "\0assistance") return "export function SelectionAssistanceMenu(){return null}"
      if (id === "\0navigation") return "const router={refresh(){}}; export function useRouter(){return router}"
    } }],
    css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
    esbuild: { jsx: "automatic" }, define: { "process.env.NODE_ENV": JSON.stringify("development") },
    build: { write: false, minify: false, rollupOptions: { input: resolve(__dirname, "document-node-fixture.tsx"), output: { inlineDynamicImports: true } } },
  })
  if (Array.isArray(result) || !("output" in result)) throw new Error("Missing document node bundle")
  for (const entry of result.output) {
    if (entry.type === "chunk") script = entry.code
    else if (entry.fileName.endsWith(".css")) css = String(entry.source)
  }
})

async function open(page: Page, query = "") {
  await page.route("https://note-editor.test/workspace*", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.route("**/api/account/workspace-notes?*", route => route.fulfill({ json: { notes: [], nextCursor: null } }))
  await page.goto("https://note-editor.test/workspace" + query)
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ content: script, type: "module" })
}

test("image renders in the canvas while chat remains interactive", async ({ page }) => {
  await page.route("**/image-source?organizationId=org-a", route => route.fulfill({ json: { url: "https://note-editor.test/image.svg" } }))
  await page.route("**/image.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40"/></svg>' }))
  await open(page, "?image")
  const image = page.getByRole("img", { name: "Image" })
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(60)
  await expect(page.getByRole("link", { name: "Open original" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Disconnect from Files" })).toHaveCount(0)
  await expect(image.locator("xpath=ancestor::article[@data-particle-frame]")).toHaveCount(1)
  await image.hover()
  await page.getByRole("button", { name: "Actions for Image" }).click()
  await page.getByRole("menuitem", { name: "Expand image" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.getByRole("link", { name: "Open original" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.getByLabel("Chat message").fill("Continue drafting")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await image.hover()
  await page.getByRole("button", { name: "Actions for Image" }).click()
  await page.getByRole("menuitem", { name: "Close viewer" }).click()
  await expect(image).toHaveCount(0)
  await expect(page.getByLabel("Chat message")).toHaveValue("Continue drafting")
})

test("retained image documents preserve their source, retry, and fullscreen link", async ({ page }) => {
  const original = "https://note-editor.test/retained.svg"
  let imageAvailable = false
  let sourceReads = 0
  await page.route("**/api/account/org-documents?*", route => {
    expect(new URL(route.request().url()).searchParams.get("kind")).toBe("cover")
    sourceReads++
    return route.fulfill({ json: { url: original } })
  })
  await page.route("**/retained.svg", route => imageAvailable
    ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60"/></svg>' })
    : route.fulfill({ status: 503 }))
  await open(page, "?retained-photo")
  const alert = page.getByRole("alert")
  await expect(alert).toContainText("This image could not be displayed.")
  await expect(alert.getByRole("link", { name: "Open original" })).toHaveAttribute("href", original)
  imageAvailable = true
  await alert.getByRole("button", { name: "Retry preview" }).click()
  const photo = page.getByRole("img", { name: "Retained photo.png" })
  await expect.poll(() => photo.evaluate(el => (el as HTMLImageElement).naturalHeight)).toBe(60)
  expect(sourceReads).toBe(2)
  expect(await photo.evaluate(el => el.getBoundingClientRect().height)).toBe(288)
  await photo.hover()
  const actions = page.getByRole("button", { name: "Actions for Retained photo.png" })
  await actions.click()
  await page.getByRole("menuitem", { name: "Full screen" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("img", { name: "Retained photo.png" })).toBeVisible()
  await expect(dialog.getByRole("link", { name: "Open original" })).toHaveAttribute("href", original)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(actions).toBeFocused()
})

test("read-only canvas note and guarded close after a failed save", async ({ page }) => {
  await open(page, "?readonly")
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "false")
  await open(page)
  const editor = page.locator(".tiptap")
  await expect(editor).toHaveAttribute("contenteditable", "true")
  await editor.fill("Keep draft")
  const close = async () => {
    await page.getByRole("article", { name: "Minutes" }).hover()
    await page.getByRole("button", { name: "Actions for Minutes" }).click()
    await page.getByRole("menuitem", { name: "Close viewer" }).click()
  }
  await close()
  await expect.poll(() => page.evaluate(() => window.noteHarness.pending())).toBe(1)
  await page.evaluate(() => window.noteHarness.release(0, "failed"))
  await page.getByRole("button", { name: "Keep editing" }).click()
  await expect(editor).toContainText("Keep draft")
  await page.getByLabel("Chat message").fill("Still typing")
  await expect(editor).toContainText("Keep draft")
  await close()
  await expect.poll(() => page.evaluate(() => window.noteHarness.pending())).toBe(1)
  await page.evaluate(() => window.noteHarness.release())
  await expect(editor).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("org-a/note-a")!).body.content)).toBe("Keep draft")
})
