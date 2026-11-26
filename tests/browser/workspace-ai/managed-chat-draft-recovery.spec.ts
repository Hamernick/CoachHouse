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

test("loading retains the composer footprint and new chats have no disclosure", async ({ page }) => {
  await serveChats(page)
  const invitation = "What should we work on?"
  let release!: () => void
  let gate = new Promise<void>(resolve => { release = resolve })
  await page.route("**/__fixture/conversation", async route => {
    await gate
    await route.fallback()
  })
  await page.goto(url(primary))
  const shell = page.getByRole("group", { name: "Loading chat composer" })
  const editor = page.getByRole("textbox", { name: "Message" })
  await expect(shell).toBeVisible()
  await expect(page.getByText(invitation)).toBeHidden()
  const loadingBounds = await shell.boundingBox()
  release()
  await expect(editor).toBeEditable()
  const readyBounds = await page.getByRole("form", { name: "Chat composer" }).boundingBox()
  expect(readyBounds!.height).toBeCloseTo(loadingBounds!.height, 0)
  const minimize = page.getByRole("button", { name: "Minimize chat", exact: true })
  const open = page.getByRole("button", { name: "Open chat", exact: true })
  await page.getByRole("button", { name: "Garden", exact: true }).click()
  await expect(page.getByText("Saved reply", { exact: true })).toBeVisible()
  await minimize.click()
  await expect(open).toBeVisible()
  await page.getByRole("button", { name: "New chat", exact: true }).click()
  const prompt = page.getByText(invitation, { exact: true })
  await expect(prompt).toBeVisible()
  const promptBounds = (await prompt.boundingBox())!
  const composerBounds = (await page.getByRole("form", { name: "Chat composer" }).boundingBox())!
  const gap = composerBounds.y - promptBounds.y - promptBounds.height
  expect(gap).toBeGreaterThan(0)
  expect(gap).toBeLessThan(40)
  await expect(editor).toHaveAttribute("placeholder", "Let's get to work...")
  await expect(minimize).toHaveCount(0)
  await expect(open).toHaveCount(0)
  await editor.fill("Draft from the primary workspace")
  await expect(prompt).toBeVisible()
  await expect(minimize).toHaveCount(0)
  gate = new Promise<void>(resolve => { release = resolve })
  await page.getByRole("button", { name: "Secondary workspace" }).click()
  await expect(shell).toBeVisible()
  await expect(editor).toHaveCount(0)
  release()
  await expect(editor).toHaveValue("")
  await expect(prompt).toBeVisible()
  await expect(minimize).toHaveCount(0)
  await expect(open).toHaveCount(0)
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
