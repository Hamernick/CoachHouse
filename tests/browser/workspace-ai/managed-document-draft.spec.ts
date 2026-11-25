import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import { creditOrg } from "./credit-actions"
import { initialSection, scope } from "./fixture-data"
import { startHistoryDatabase } from "./managed-chat-history-database"

test.use({ hasTouch: true })

test("a generated draft saves once, reopens in the editor and exports the saved revision", async ({ page }) => {
  const database = await startHistoryDatabase([])
  const prompt = "Draft a standalone volunteer briefing."
  const draft = { kind: "document_draft", title: "Volunteer briefing", body: "Bring gloves for the garden cleanup." }
  let runId = "", creates = 0, attempts = 0
  let saved: typeof initialSection | null = null
  try {
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue() : route.abort("blockedbyclient"))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 0, tariffVersion: "fixture-v1", billingMode: "staging_allowance",
    } }))
    await page.route("**/__fixture/conversation", route => {
      const { rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request()
      expect(runId).toBe("")
      runId = request.headers()["x-chat-run"]
      expect(request.postDataJSON().params.input.content).toEqual([{ type: "input_text", text: prompt }])
      const summary = JSON.stringify(draft)
      database.create(runId, prompt, summary)
      const done = { type: "thread.item.done", item: { id: runId + ":assistant", content: [{ text: summary }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    const assertScope = (input: unknown) => expect(input).toEqual({ runId, organizationId: creditOrg, canvasId: null })
    const reference = () => saved ? { id: saved.id, title: saved.title } : null
    await page.route("**/__fixture/managed-document-read", route => {
      assertScope(route.request().postDataJSON())
      return route.fulfill({ json: { document: reference() } })
    })
    await page.route("**/__fixture/managed-document-save", route => {
      assertScope(route.request().postDataJSON())
      attempts++
      if (!saved) {
        creates++
        saved = { ...initialSection, id: "chat-document-" + runId, slug: "volunteer-briefing",
          title: draft.title, content: `<p>${draft.body}</p>`, status: "in_progress", isPublic: false }
        return route.abort("failed")
      }
      return route.fulfill({ json: { document: reference() } })
    })
    await page.route("**/__fixture/state", route => route.fulfill({ json: {
      section: saved, sourceScope: { userId: scope.userId, organizationId: creditOrg },
    } }))
    await page.route("**/__fixture/save", route => {
      const input = route.request().postDataJSON()
      expect(saved).not.toBeNull()
      expect(input.sectionId).toBe(saved!.id)
      expect(input.expectedLastUpdated).toBe(saved!.lastUpdated)
      saved = { ...saved!, content: input.content, lastUpdated: "2026-11-23T16:00:00.000Z" }
      return route.fulfill({ json: { section: saved } })
    })
    await page.route("**/__fixture/managed-document-export", route => {
      assertScope(route.request().postDataJSON())
      return route.fulfill({ json: { filename: "volunteer-briefing.html", content: saved?.content } })
    })
    const chat = "/managed-chat-history.html?staff&staging-quote&chat=managed"
    await page.goto(chat)
    await page.getByRole("textbox", { name: "Message" }).fill(prompt)
    await page.getByRole("button", { name: "Send message" }).click()
    const card = page.getByRole("region", { name: draft.title })
    await expect(card.getByText(draft.body)).toBeVisible()
    expect(creates).toBe(0)
    await expect(card.getByRole("button", { name: "Save document" })).toHaveCount(0)
    const save = page.getByRole("group", { name: "Response actions" }).getByRole("button", { name: "Save document" })
    await save.click()
    await expect(card.getByRole("alert")).toContainText("Save could not be confirmed")
    await save.click()
    const open = card.getByRole("link", { name: "Open document" })
    await expect(open).toHaveAttribute("href", "/workspace?drawer=roadmap&section=chat-document-" + runId)
    expect(creates).toBe(1)
    expect(attempts).toBe(2)

    const readEditor = page.waitForResponse(response => response.url().endsWith("/__fixture/state"))
    await open.click()
    expect((await readEditor).ok()).toBe(true)
    const editor = page.getByLabel(`${draft.title} document`, { exact: true })
    await expect(editor).toContainText(draft.body)
    await editor.fill("Bring gloves and a reusable water bottle.")
    await page.getByRole("button", { name: "Save document", exact: true }).click()
    await expect(page.getByTestId("editor-state")).toHaveText("Saved · Private")
    await page.reload()
    await expect(editor).toContainText("Bring gloves and a reusable water bottle.")

    await page.goto(chat)
    await expect(open).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(open).toBeInViewport()
    expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await page.setViewportSize({ width: 1920, height: 1080 })
    await expect(open).toBeInViewport()
    const downloading = page.waitForEvent("download")
    await card.getByRole("button", { name: "Download HTML" }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe("volunteer-briefing.html")
    expect(await readFile(await download.path(), "utf8")).toContain("Bring gloves and a reusable water bottle.")
    expect(creates).toBe(1)
    expect(attempts).toBe(2)
  } finally { database.close() }
})
