import { mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, test } from "@playwright/test"

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "dark" })

test("narrow touch composer supports IME, multiline, command dismissal and minimize", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  let sends = 0
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 0, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&visible-placement")
  const editor = page.getByRole("textbox", { name: "Message" })
  await expect(editor).toBeInViewport({ ratio: .98 })
  await editor.fill("/create")
  await expect(page.getByRole("listbox", { name: "Commands" })).toBeVisible()
  await editor.press("ArrowDown")
  await editor.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await editor.fill("Plan our next grant")
  await editor.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true })
  await expect(editor).toHaveValue("Plan our next grant")
  await editor.press("Shift+Enter")
  await editor.pressSequentially("Keep the existing draft.")
  await expect(editor).toHaveValue("Plan our next grant\nKeep the existing draft.")
  const metrics = await editor.evaluate(el => {
    if (!(el instanceof HTMLTextAreaElement)) throw new Error("Expected the composer textarea.")
    const local = getComputedStyle(el)
    const zoom = el.getBoundingClientRect().width / el.offsetWidth
    return { font: parseFloat(local.fontSize) * zoom, line: parseFloat(local.lineHeight) * zoom }
  })
  expect(metrics.font).toBeGreaterThanOrEqual(15.9)
  expect(metrics.line).toBeGreaterThan(metrics.font)
  const attachment = page.getByRole("button", { name: "Attach a private file" })
  await expect(attachment).toBeInViewport({ ratio: .98 })
  expect(await attachment.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  const composer = page.getByRole("form", { name: "Chat composer" })
  expect(await composer.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await page.getByRole("button", { name: "Minimize chat" }).tap()
  await expect(page.getByRole("region", { name: "Chat conversation" })).toHaveCount(0)
  await expect(editor).toBeInViewport({ ratio: .98 })
  await page.getByRole("button", { name: "Open chat" }).tap()
  await expect(editor).toHaveValue("Plan our next grant\nKeep the existing draft.")
  expect(sends).toBe(0)
  const destination = resolve(".tmp/unified-delivery")
  await mkdir(destination, { recursive: true })
  await page.screenshot({ path: resolve(destination, "chat-narrow-refill.png") })
})
