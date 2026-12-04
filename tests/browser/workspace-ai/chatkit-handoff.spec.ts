import { expect, test } from "@playwright/test"
import { embeddingDisclosureFixture } from "../../acceptance/fixtures/document-embedding-fixtures"
import { scope } from "./fixture-data"

for (const existing of [false, true]) test(`the managed composer opens document consent in the ${existing ? "selected" : "new"} conversation`, async ({ page }) => {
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
  for (const endpoint of ["chatkit", "research"]) {
    await page.route(`**/api/workspace-ai/${endpoint}`, route => { sends.push(endpoint); return route.abort() })
  }
  await page.goto("/?revisions&new-objective&staging-quote&chat=chatkit")
  if (existing) await expect(page.getByText("Earlier answer", { exact: true })).toBeVisible()
  const composer = page.getByRole("form", { name: "Chat composer" })
  await composer.getByRole("textbox", { name: "Message" }).fill("Help with our documents")
  const send = composer.getByRole("button", { name: "Send message" })
  await expect(send).toBeDisabled()
  const reviewQuote = page.waitForResponse(response => response.url().endsWith("/__fixture/quote"))
  await page.getByRole("button", { name: "Review document processing agreement" }).click()
  await reviewQuote
  expect(new URL(page.url()).searchParams.get("chat")).toBe("chatkit")
  const approve = page.getByRole("button", { name: "Approve document processing" })
  await expect(approve).toBeVisible()
  await expect(page.getByText(/Document search sends permitted document excerpts/)).toBeVisible()
  await approve.click()
  await expect(page.getByRole("button", { name: "Document processing approved" })).toBeDisabled()
  await expect(send).toBeEnabled()
  expect(parents).toEqual(existing ? [id] : [])
  expect(sends).toEqual([])
})

test("bottom dock keeps the conversation and draft accessible while navigating the canvas", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const id = "00000000-0000-4000-8000-000000000976"
  const turn = { id, rootId: id, turn: 1, createdAt: "2026-11-19T12:00:00Z", status: "succeeded",
    responseKind: "answer", title: "Saved chat", prompt: "Earlier question", summary: "Earlier answer", unavailable: false }
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: route.request().postDataJSON().rootId
    ? { entries: [turn], turns: [turn] } : { entries: [turn] } }))
  await page.goto("/?revisions&chat=chatkit&visible-placement")
  const minimize = page.getByRole("button", { name: "Minimize chat" })
  const editor = page.getByRole("textbox", { name: "Message" })
  const panel = page.getByRole("region", { name: "Chat conversation" })
  await expect(minimize).toBeInViewport({ ratio: 1 })
  await expect(editor).toBeVisible()
  await expect(panel).toBeVisible()
  const view = page.viewportSize()!
  await expect(page.locator("openai-chatkit")).toHaveCount(0)
  const host = page.locator("[data-workspace-chat-session]")
  const initialWidth = (await host.boundingBox())!.width
  expect(initialWidth).toBeLessThanOrEqual(768)
  const form = page.getByRole("form", { name: "Chat composer" })
  const bounds = await form.boundingBox()
  const camera = () => page.locator(".react-flow__viewport").evaluate(el => getComputedStyle(el).transform)
  const original = await camera()
  await page.mouse.move(view.width - 60, 160)
  await page.mouse.wheel(0, -200)
  await expect.poll(camera).not.toBe(original)
  await expect.poll(() => form.boundingBox()).toEqual(bounds)
  await page.mouse.down()
  await page.mouse.move(view.width - 260, 260, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => form.boundingBox()).toEqual(bounds)
  const surface = (await page.locator(".workspace-layout-surface").boundingBox())!
  expect(bounds!.width).toBeCloseTo(768, 0)
  expect(surface.y + surface.height - bounds!.y - bounds!.height).toBeCloseTo(8, 0)
  expect(bounds!.x + bounds!.width / 2).toBeCloseTo(surface.x + surface.width / 2, 0)
  await expect(page.getByRole("button", { name: "Return to chat" })).toHaveCount(0)
  await expect(panel).toBeInViewport({ ratio: .99 })
  await editor.fill("Keep this draft")
  await minimize.press("Enter")
  await expect(editor).toBeInViewport({ ratio: .99 })
  await expect(page.getByRole("button", { name: "Send message" })).toBeInViewport({ ratio: .99 })
  await expect(panel).toBeHidden()
  await expect(editor).toHaveValue("Keep this draft")
  await page.getByRole("button", { name: "Open chat" }).click()
  await expect(panel).toBeVisible()
  await expect(editor).toHaveValue("Keep this draft")
})

test("history failure and automatic retry keep the new chat composer and its draft", async ({ page }) => {
  let offline = false
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: offline
    ? { error: "Chat could not be loaded. Retry." } : { entries: [] } }))
  await page.goto("/?revisions&chat=chatkit&visible-placement")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Unsent")
  const shell = page.locator("[data-managed-composer]")
  const initialWidth = (await shell.boundingBox())!.width
  offline = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  const unavailable = page.getByText("Chats temporarily unavailable.", { exact: true })
  await expect(unavailable).toBeVisible()
  await expect(page.locator("[data-workspace-chatkit]").getByRole("alert")).toHaveCount(0)
  await expect(page.getByRole("group", { name: "Chat composer unavailable" })).toBeInViewport({ ratio: .99 })
  expect((await shell.boundingBox())!.width).toBeCloseTo(initialWidth, 0)
  offline = false
  await expect(unavailable).toHaveCount(0)
  await expect(editor).toHaveValue("Unsent")
})

test("history retries back off, pause in hidden tabs, and stop after three attempts", async ({ page }) => {
  await page.clock.install()
  let reads = 0
  let unavailable = true
  await page.route("**/__fixture/conversation", route => {
    reads++
    return route.fulfill({ json: unavailable ? { error: "Chat could not be loaded. Retry." } : { entries: [] } })
  })
  await page.goto("/?revisions&new-objective&chat=managed")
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
