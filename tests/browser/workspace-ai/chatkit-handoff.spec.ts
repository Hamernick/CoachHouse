import { expect, test } from "@playwright/test"
import { embeddingDisclosureFixture } from "../../acceptance/fixtures/document-embedding-fixtures"
import { scope } from "./fixture-data"

for (const existing of [false, true]) test(`ChatKit opens document consent in the ${existing ? "selected" : "new"} conversation`, async ({ page }) => {
  const id = "00000000-0000-4000-8000-000000000975"
  const target = { mode: "new_objective", organizationId: scope.organizationId, canvasId: null, revision: 0 }
  const entry = { id, rootId: id, turn: 1, createdAt: "2026-11-19T12:00:00Z", status: "succeeded", responseKind: "answer", title: "Earlier conversation", target }
  const entries = existing ? [entry] : []
  const parents: string[] = [], sends: string[] = []
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: route.request().postDataJSON().rootId
    ? { entries, turns: [{ ...entry, prompt: "Earlier question", summary: "Earlier answer", applied: false, unavailable: false }] } : { entries } }))
  await page.route("**/__fixture/conversation-prepare", route => {
    parents.push(route.request().postDataJSON().parentRunId)
    return route.fulfill({ json: { target } })
  })
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, tariffVersion: "fixture-v1", embedding: embeddingDisclosureFixture } }))
  await page.route("**/api/workspace-ai/research", route => { sends.push(route.request().method()); return route.abort() })
  await page.goto("/?revisions&new-objective&staging-quote&chat=chatkit")
  const reviewQuote = page.waitForResponse(response => response.url().endsWith("/__fixture/quote"))
  await page.getByRole("button", { name: "Review document processing agreement" }).click()
  await reviewQuote
  expect(new URL(page.url()).searchParams.get("chat")).toBe("chatkit")
  const approve = page.getByRole("button", { name: "Approve document processing" })
  await expect(approve).toBeVisible()
  await expect(page.getByText(/Document search sends permitted document excerpts/)).toBeVisible()
  await approve.click()
  await expect(page.getByRole("button", { name: "Document processing approved" })).toBeDisabled()
  expect(parents).toEqual(existing ? [id] : [])
  expect(sends).toEqual([])
})

test("canvas Return restores keyboard focus to the visible ChatKit control", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.goto("/?revisions&chat=chatkit&visible-placement")
  const minimize = page.getByRole("button", { name: "Minimize chat" })
  const editor = page.frameLocator("openai-chatkit iframe").getByRole("textbox")
  await expect(minimize).toBeInViewport({ ratio: 1 })
  await expect(editor).toBeVisible()
  const view = page.viewportSize()!
  const host = page.locator("openai-chatkit")
  await expect(editor).toHaveAccessibleName("Plan anything…")
  await expect(host).toHaveCSS("overflow", "hidden")
  expect(await host.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThan(0)
  const height = await host.evaluate(el => el.clientHeight)
  const initialWidth = (await host.boundingBox())!.width
  expect(initialWidth).toBeLessThanOrEqual(768)
  await page.mouse.move(view.width * .75, view.height - 22)
  await page.mouse.wheel(0, -200)
  await expect.poll(async () => (await host.boundingBox())!.width).toBeGreaterThan(initialWidth)
  expect(await host.evaluate(el => el.clientHeight)).toBe(height)
  async function returnWithKeyboard() {
    await page.mouse.move(view.width * .75, view.height - 22)
    await page.mouse.down()
    await page.mouse.move(view.width * .35, view.height - 22, { steps: 10 })
    await page.mouse.up()
    await page.getByRole("button", { name: "Return to chat" }).press("Enter")
  }
  await returnWithKeyboard()
  await expect(editor).toBeFocused()
  await editor.fill("Keep this draft")
  await minimize.press("Enter")
  // The canvas transform can round iframe bounds by a fraction of a pixel.
  await expect(editor).toBeInViewport({ ratio: .99 })
  await expect(page.frameLocator("openai-chatkit iframe").getByRole("button", { name: "Send message" })).toBeInViewport({ ratio: .99 })
  expect(await host.evaluate(el => el.clientHeight)).toBeLessThan(height)
  await returnWithKeyboard()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText("Keep this draft")
  await page.getByRole("button", { name: "Open chat" }).click()
  expect(await host.evaluate(el => el.clientHeight)).toBe(height)
})

test("history failure and automatic retry keep the new chat composer and its draft", async ({ page }) => {
  let offline = false
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: offline
    ? { error: "Chat could not be loaded. Retry." } : { entries: [] } }))
  await page.goto("/?revisions&chat=chatkit&visible-placement")
  const editor = page.frameLocator("openai-chatkit iframe").getByRole("textbox")
  await editor.fill("Unsent")
  offline = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  const unavailable = page.getByText("Chats temporarily unavailable.", { exact: true })
  await expect(unavailable).toBeVisible()
  await expect(page.locator("[data-workspace-chatkit]").getByRole("alert")).toHaveCount(0)
  await expect(editor).toBeInViewport({ ratio: 1 })
  offline = false
  await expect(unavailable).toHaveCount(0)
  await expect(editor).toHaveText("Unsent")
})

test("history retries back off, pause in hidden tabs, and stop after three attempts", async ({ page }) => {
  await page.clock.install()
  let reads = 0
  let unavailable = true
  await page.route("**/__fixture/conversation", route => {
    reads++
    return route.fulfill({ json: unavailable ? { error: "Chat could not be loaded. Retry." } : { entries: [] } })
  })
  await page.goto("/?revisions&new-objective")
  const status = page.getByText("Chats temporarily unavailable.", { exact: true })
  await expect(status).toBeVisible()
  const first = reads
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await page.clock.fastForward(60000)
  expect(reads).toBe(first)
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })
    document.dispatchEvent(new Event("visibilitychange"))
  })
  // Returning to the tab revalidates once, then uses the bounded retry schedule.
  await page.clock.fastForward(150)
  await expect.poll(() => reads).toBe(first + 1)
  for (const [index, delay] of [1100, 2100, 4100].entries()) {
    await page.clock.fastForward(delay)
    await expect.poll(() => reads).toBe(first + index + 2)
  }
  await page.clock.fastForward(60000)
  expect(reads).toBe(first + 4)
  unavailable = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await page.clock.fastForward(150)
  await expect(status).toHaveCount(0)
})
