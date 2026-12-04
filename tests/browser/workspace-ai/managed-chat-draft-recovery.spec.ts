import { expect, test, type Page } from "@playwright/test"

import { creditOrg as secondary } from "./credit-actions"
import { scope } from "./fixture-data"

const primary = scope.organizationId
const url = (organizationId: string) => `/managed-chat-history.html?staging-quote&chat=managed&staff&workspace=${organizationId}`

async function serveChats(page: Page) {
  const threads = ["Garden", "Campaign"].map((title, index) => {
    const id = `00000000-0000-4000-8000-00000000040${index}`
    return { id, rootId: id, title, createdAt: "2026-11-23T12:00:00Z", turn: 1,
      status: "succeeded", responseKind: "answer", prompt: title, summary: "Saved reply", unavailable: false }
  })
  let sends = 0
  let gardenVisible = true
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, tariffVersion: "fixture-v1" } }))
  await page.route("**/__fixture/conversation", route => {
    const { target, rootId } = route.request().postDataJSON()
    const entries = target.organizationId === primary ? threads.filter(thread => gardenVisible || thread.title !== "Garden") : []
    const turns = entries.filter(thread => thread.rootId === rootId)
    return route.fulfill({ json: rootId ? { entries: turns, turns } : { entries } })
  })

  return { revokeGarden: () => { gardenVisible = false }, sends: () => sends }
}

test("unsent drafts follow the workspace and chat across navigation and reload", async ({ page }) => {
  const history = await serveChats(page)
  const editor = page.getByRole("textbox", { name: "Message" })
  const chat = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto(url(primary))
  await chat("Garden").click()
  await editor.fill("Garden follow-up")
  await chat("Campaign").click()
  await expect(editor).toHaveValue("")
  await editor.fill("Campaign follow-up")
  await chat("New chat").click()
  await expect(editor).toHaveValue("")
  await editor.fill("New primary draft")
  await page.reload()
  await expect(editor).toHaveValue("New primary draft")
  await chat("Garden").click()
  await expect(editor).toHaveValue("Garden follow-up")

  await chat("Secondary workspace").click()
  await expect(editor).toHaveValue("")
  await expect(chat("Garden")).toHaveCount(0)
  await editor.fill("New secondary draft")
  await page.goBack()
  await expect(editor).toHaveValue("Garden follow-up")
  await page.reload()
  await expect(editor).toHaveValue("Garden follow-up")
  await chat("Campaign").click()
  await expect(editor).toHaveValue("Campaign follow-up")
  await chat("New chat").click()
  await expect(editor).toHaveValue("New primary draft")
  await chat("Secondary workspace").click()
  await expect(editor).toHaveValue("New secondary draft")

  expect(history.sends()).toBe(0)
})

test("draft recovery isolates actors and skips a revoked chat on reload", async ({ page }) => {
  const history = await serveChats(page)
  const editor = page.getByRole("textbox", { name: "Message" })
  const chat = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto(url(secondary))
  await editor.fill("Private secondary draft")
  await chat("Switch account").click()
  await expect(editor).toHaveValue("")
  await chat("Primary workspace").click()
  await chat("Garden").click()
  await editor.fill("Private garden draft")
  history.revokeGarden()
  await page.reload()
  await expect(chat("Garden")).toHaveCount(0)
  await expect(chat("Campaign")).toHaveAttribute("aria-current", "page")
  await expect(editor).toHaveValue("")
  expect(history.sends()).toBe(0)
})

test("a minimized conversation stays closed across reload and opens from Recents", async ({ page }) => {
  await serveChats(page)
  await page.goto(url(primary))
  const minimize = page.getByRole("button", { name: "Minimize chat", exact: true })
  const open = page.getByRole("button", { name: "Open chat", exact: true })
  await page.getByRole("button", { name: "Garden", exact: true }).click()
  await minimize.click()
  await page.reload()
  await expect(open).toBeVisible()
  await expect(page.getByText("Saved reply", { exact: true })).toBeHidden()
  await page.getByRole("button", { name: "Garden", exact: true }).click()
  await expect(minimize).toBeVisible()
  await expect(page.getByText("Saved reply", { exact: true })).toBeVisible()
})

test("loading preserves the transcript and composer footprint across first load, switches and restore", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await serveChats(page)
  let quotes = 0
  await page.route("**/__fixture/quote", route => {
    quotes++
    return route.fulfill({ json: {
      billingMode: "staging_allowance", maximumCredits: 0, availableCredits: 5000, tariffVersion: "fixture-v1",
    } })
  })
  const invitation = page.getByText("What should we work on?", { exact: true })
  const chat = (name: string) => page.getByRole("button", { name, exact: true })
  const region = page.getByRole("region", { name: "Chat conversation", exact: true })
  const skeleton = region.locator("[data-chat-transcript-skeleton]")
  const placeholder = page.getByRole("group", { name: "Loading chat composer" })
  const composer = page.getByRole("form", { name: "Chat composer" })
  const editor = page.getByRole("textbox", { name: "Message" })
  let gate: Promise<void>, release!: () => void
  function hold() { gate = new Promise<void>(resolve => { release = resolve }) }
  hold()
  let releaseFirstTurn!: () => void
  const firstTurnGate = new Promise<void>(resolve => { releaseFirstTurn = resolve })
  await page.route("**/__fixture/conversation", async route => {
    await gate
    if (route.request().postDataJSON().rootId) await firstTurnGate
    await route.fallback()
  })
  const panel = page.locator("[data-chat-transcript-state]")
  const height = async () => (await panel.boundingBox())!.height

  await page.goto(url(primary))
  await expect(skeleton).toBeVisible()
  await expect(region).toHaveAttribute("aria-busy", "true")
  await expect(placeholder).toBeVisible()
  await expect(invitation).toBeHidden()
  const pendingHeight = await height()
  const initialPanel = await panel.elementHandle()
  expect(pendingHeight).toBeGreaterThan(200)
  const composerHeight = (await placeholder.boundingBox())!.height
  expect(quotes).toBe(0)
  const firstTurn = page.waitForRequest(request => request.url().endsWith("/__fixture/conversation")
    && Boolean(request.postDataJSON().rootId))
  release()
  await firstTurn
  await expect(skeleton).toBeVisible()
  expect(quotes).toBe(0)
  releaseFirstTurn()
  await expect(region.getByText("Campaign", { exact: true })).toBeVisible()
  await expect.poll(() => quotes).toBe(1)
  await expect(editor).toBeEditable()
  expect(await height()).toBe(pendingHeight)
  expect(await initialPanel!.evaluate(node => node.isConnected)).toBe(true)
  expect((await composer.boundingBox())!.height).toBeCloseTo(composerHeight, 0)

  hold()
  await chat("Garden").click()
  await expect(skeleton).toBeVisible()
  await expect(region.getByText("Campaign", { exact: true })).toHaveCount(0)
  await expect(invitation).toBeHidden()
  expect(await height()).toBe(pendingHeight)
  expect(await initialPanel!.evaluate(node => node.isConnected)).toBe(true)
  release()
  const garden = region.getByText("Garden", { exact: true })
  await expect(garden).toBeVisible()
  expect(quotes).toBe(1)

  hold()
  const refreshing = page.waitForRequest("**/__fixture/conversation")
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await refreshing
  await expect(garden).toBeVisible()
  await expect(skeleton).toHaveCount(0)
  await editor.fill("Still typing during refresh")
  const refreshed = page.waitForResponse(response => response.url().endsWith("/__fixture/conversation")
    && Boolean(response.request().postDataJSON().rootId))
  release()
  await refreshed

  hold()
  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(skeleton).toBeVisible()
  await expect(garden).toHaveCount(0)
  release()
  await expect(garden).toBeVisible()
  await expect(editor).toHaveValue("Still typing during refresh")
  await expect.poll(() => quotes).toBe(2)
  await chat("Minimize chat").click()
  await expect(chat("Open chat")).toBeVisible()
  await chat("New chat").click()
  await expect(invitation).toBeVisible()
  await expect(skeleton).toHaveCount(0)
  const promptBounds = (await invitation.boundingBox())!
  const gap = (await composer.boundingBox())!.y - promptBounds.y - promptBounds.height
  expect(gap).toBeGreaterThan(0)
  expect(gap).toBeLessThan(40)
  await expect(editor).toHaveAttribute("placeholder", "Let's get to work...")
  await expect(chat("Minimize chat")).toHaveCount(0)
  await expect(chat("Open chat")).toHaveCount(0)
  await editor.fill("Draft from the primary workspace")
  await expect(invitation).toBeVisible()

  hold()
  await chat("Garden").click()
  await expect(skeleton).toBeVisible()
  await chat("New chat").click()
  await expect(editor).toHaveValue("Draft from the primary workspace")
  const lateRead = page.waitForResponse("**/__fixture/conversation")
  release()
  await lateRead
  await expect(invitation).toBeVisible()
  await expect(garden).toHaveCount(0)

  hold()
  await chat("Secondary workspace").click()
  await expect(skeleton).toBeVisible()
  await expect(editor).toHaveCount(0)
  release()
  await expect(editor).toHaveValue("")
  await expect(invitation).toBeVisible()
  await expect(skeleton).toHaveCount(0)
  await expect(chat("Minimize chat")).toHaveCount(0)
  await expect(chat("Open chat")).toHaveCount(0)
})

test("an unsent follow-up keeps its draft and explains a conversation conflict", async ({ page }) => {
  await serveChats(page)
  let submits = 0
  await page.route("**/api/workspace-ai/chatkit", route => {
    submits++
    const run = route.request().headers()["x-chat-run"]
    const effect = { type: "client_effect", name: "admission_denied", data: { run, reason: "conversation_changed" } }
    return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(effect) + "\n\n" })
  })
  await page.goto(url(primary))
  await page.getByRole("button", { name: "Garden", exact: true }).click()
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Update the program budget")
  await editor.press("Enter")
  await expect(page.getByText("This message wasn’t sent because the conversation changed.")).toBeVisible()
  await expect(editor).toHaveValue("Update the program budget")
  await expect(editor).toBeEditable()
  expect(submits).toBe(1)
})

for (const [reason, message] of [
  ["managed_profile_changed", "This chat uses a different AI configuration. Open a new chat to send your draft."],
  ["message_not_sent", "Your message wasn’t sent. You can edit it and try again."],
  ["pricing_changed", "Chat pricing changed. Review the current maximum before sending again."],
  ["ai_disabled", "AI is disabled for this organization. Your draft is saved."],
  ["staging_not_authorized", "This chat is not authorized for staging. Your draft is saved."],
]) {
  test(`a confirmed ${reason} refusal explains why the draft was not sent`, async ({ page }) => {
    await serveChats(page)
    let sends = 0
    await page.route("**/api/workspace-ai/chatkit", route => {
      sends++
      const run = route.request().headers()["x-chat-run"]
      const effect = { type: "client_effect", name: "admission_denied", data: { run, reason } }
      const late = { type: "thread.item.done", item: { id: run + ":assistant", content: [{ text: "Late reply" }] } }
      const body = [effect, late].map(value => "data: " + JSON.stringify(value) + "\n\n").join("")
      return route.fulfill({ contentType: "text/event-stream", body })
    })
    await page.goto(url(primary))
    const editor = page.getByRole("textbox", { name: "Message" })
    await editor.fill("Keep this message")
    await editor.press("Enter")
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    await expect(editor).toHaveValue("Keep this message")
    await expect(page.getByText(/reply was interrupted|late reply/i)).toHaveCount(0)
    expect(sends).toBe(1)
    await page.reload()
    await expect(editor).toHaveValue("Keep this message")
  })
}

test("a credit refusal before streaming restores the exact submitted draft", async ({ page }) => {
  await serveChats(page)
  const prompt = "Review our event budget"
  const editor = page.getByRole("textbox", { name: "Message", exact: true })
  const conversation = page.getByRole("list", { name: "Conversation", exact: true })
  let sends = 0
  let release!: () => void
  const headers = new Promise<void>(resolve => { release = resolve })
  await page.route("**/api/workspace-ai/chatkit", async route => {
    sends++
    expect(route.request().postDataJSON().params.input.content[0].text).toBe(prompt)
    await headers
    await route.fulfill({ status: 409, json: { reserved: false, failure: { code: "credits_unavailable" } } })
  })

  await page.goto(url(secondary))
  await editor.fill(prompt)
  await editor.press("Enter")
  try {
    await expect.poll(() => sends).toBe(1)
    await expect(editor).toHaveValue("")
    await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(1)
    await expect(page.getByText("Sending…", { exact: true })).toBeVisible()
  } finally {
    release()
  }
  await expect(editor).toHaveValue(prompt)
  await expect(page.getByText("The workspace has insufficient credits for this message. Your draft is preserved.")).toBeVisible()
  await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(editor).toHaveValue(prompt)
  expect(sends).toBe(1)
})

test("an unconfirmed saved message outside Recents recovers by ID without sending again", async ({ page }) => {
  await serveChats(page)
  const prompt = "Summarize the workshop plans"
  const sends: string[] = []
  const conversation = page.getByRole("list", { name: "Conversation", exact: true })
  const editor = page.getByRole("textbox", { name: "Message", exact: true })
  let recovered = false
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const turn = rootId && rootId === sends[0] ? {
      id: rootId, rootId, turn: 1, createdAt: "2026-12-03T12:00:00Z", status: "running",
      deliveryState: "unconfirmed", responseKind: "answer", title: prompt, prompt, summary: null,
      unavailable: false, applied: false, managedChat: true, sources: [],
    } : null
    if (turn) recovered = true
    return route.fulfill({ json: { entries: [], turns: turn ? [turn] : [] } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    sends.push(route.request().headers()["x-chat-run"])
  })
  await page.goto(url(secondary))
  await editor.fill(prompt)
  await page.getByRole("button", { name: "Send message", exact: true }).click()
  await expect.poll(() => sends.length).toBe(1)
  await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(1)
  await expect(editor).toHaveValue("")
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { error: "Chat is unavailable.", failure: { code: "staging_capacity_busy" } } }))
  await page.reload()
  await expect.poll(() => recovered).toBe(true)
  await expect(page.getByText("Your message is saved. Coach House couldn’t recover a reply from OpenAI.", { exact: true })).toBeVisible()
  await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(1)
  await expect(editor).toHaveValue("")
  await expect(page.getByRole("status", { name: "Assistant activity" })).toHaveCount(0)
  let statusChecks = 0
  await page.route("**/__fixture/managed-delivery", route => {
    const { runId, target } = route.request().postDataJSON()
    expect(runId).toBe(sends[0])
    expect(target.organizationId).toBe(secondary)
    statusChecks++
    return route.fulfill({ json: { deliveryState: statusChecks === 1 ? "unconfirmed" : "provider_working" } })
  })
  await page.getByRole("button", { name: "Check status", exact: true }).click()
  await expect(page.getByText("Checked just now. Your message is saved, but no reply could be recovered.", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Check status", exact: true }).click()
  await expect(page.getByText("The provider confirmed that this turn is active.", { exact: true })).toBeVisible()
  await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(1)
  expect(statusChecks).toBe(2)
  expect(sends).toHaveLength(1)
  await page.getByRole("button", { name: "Open new chat", exact: true }).click()
  await expect(editor).toBeEditable()
  await expect(editor).toHaveValue("")
  await expect(conversation).toHaveCount(0)
  await page.reload()
  await expect(editor).toBeEditable()
  await expect(conversation).toHaveCount(0)
  await editor.fill("Save this next question")
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeDisabled()
  await expect(page.getByText(/New messages are paused while Coach House checks an earlier request/)).toBeVisible()
  expect(sends).toHaveLength(1)
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, tariffVersion: "fixture-v1" } }))
  const send = page.getByRole("button", { name: "Send message", exact: true })
  await expect(send).toBeEnabled({ timeout: 12_000 })
  await expect(editor).toHaveValue("Save this next question")
  await send.click()
  await expect.poll(() => sends.length).toBe(2)
  expect(sends[1]).not.toBe(sends[0])
})

test("reload recovers a late first-turn reply into the original chat without another send", async ({ page }) => {
  await serveChats(page)
  const prompt = "What is the next finance deadline?"
  let runId: string | undefined, sends = 0, checks = 0, settled = false
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; runId = route.request().headers()["x-chat-run"] })
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const turn = rootId && rootId === runId ? { id: rootId, rootId, turn: 1, createdAt: "2026-12-03T12:00:00Z",
      status: settled ? "succeeded" : "running", deliveryState: settled ? undefined : "recoverable",
      responseKind: "answer", title: prompt, prompt, summary: settled ? "The deadline is Friday." : null,
      unavailable: false, applied: false, managedChat: true, sources: [] } : null
    return route.fulfill({ json: { entries: [], turns: turn ? [turn] : [] } })
  })
  await page.route("**/__fixture/managed-delivery", route => {
    expect(route.request().postDataJSON().runId).toBe(runId)
    checks++; settled = true
    return route.fulfill({ json: { deliveryState: "settled" } })
  })
  await page.goto(url(secondary))
  const editor = page.getByRole("textbox", { name: "Message", exact: true })
  await editor.fill(prompt)
  await page.getByRole("button", { name: "Send message", exact: true }).click()
  await expect.poll(() => sends).toBe(1)
  await page.reload()
  const conversation = page.getByRole("list", { name: "Conversation", exact: true })
  await expect(conversation.getByText("The deadline is Friday.", { exact: true })).toBeVisible({ timeout: 12_000 })
  await expect(conversation.getByText(prompt, { exact: true })).toHaveCount(1)
  await expect(editor).toHaveValue("")
  expect(checks).toBe(1)
  expect(sends).toBe(1)
})
