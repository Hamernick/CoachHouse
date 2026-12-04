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

    // Exercise the member controls with a qualified export, including an interrupted Save.
    const revision = "8".repeat(64)
    const fileId = "90000000-0000-4000-8000-000000000012"
    const versionId = "90000000-0000-4000-8000-000000000013"
    await page.route("**/__fixture/managed-document-export", route => route.fulfill({ json: {
      fileVersions: "edit", slides: [{ heading: draft.title, lines: [draft.body] }], provenance: { sourceRevision: revision },
    } }))
    let versionAttempts = 0
    await page.route("**/__fixture/managed-version-save-pptx", route => {
      expect(route.request().postDataJSON()).toEqual({ runId, organizationId: creditOrg, canvasId: null, expectedSourceRevision: revision })
      versionAttempts++
      return versionAttempts === 1 ? route.abort("failed") : route.fulfill({ json: { version: { fileId, versionId } } })
    })
    await page.route("**/__fixture/managed-version-list-pptx", route => {
      expect(route.request().postDataJSON()).toEqual({ organizationId: creditOrg, sectionId: "chat-document-" + runId, limit: 1 })
      return route.fulfill({ json: { versions: [{ fileId, versionId, sequence: 1 }] } })
    })
    await page.route("**/__fixture/managed-version-open-pptx", route => {
      expect(route.request().postDataJSON()).toEqual({ organizationId: creditOrg, fileId, versionId })
      return route.fulfill({ json: { version: { contentType: "application/octet-stream" }, bytes: [10, 11], filename: "saved.pptx" } })
    })
    await card.getByRole("button", { name: "Preview slides" }).click()
    const privateSave = page.getByRole("button", { name: "Save private version" })
    await privateSave.click()
    await expect(page.getByRole("dialog")).toContainText("Try again.")
    await privateSave.click()
    await expect(privateSave).toBeDisabled()
    await expect(page.getByRole("dialog")).toContainText("Private version saved.")
    const savedDownload = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download latest saved version" }).click()
    expect(await readFile(await (await savedDownload).path())).toEqual(Buffer.from([10, 11]))
  } finally { database.close() }
})

test("an email Particle edits, copies and restores the draft across chat and canvas", async ({ page }, testInfo) => {
  const database = await startHistoryDatabase([])
  const recipients = { from: "coordinator@example.org", to: "volunteers@example.org", cc: "team@example.org", bcc: "archive@example.org" }
  let saved: { id: string; title: string; emailHtml: string; emailRecipients?: typeof recipients } | null = null
  const placements = new Map<string, import("@/features/workspace-particles").Particle>()
  let lostReceipt = true
  const prompt = "Draft an email inviting volunteers to orientation."
  try {
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 0, tariffVersion: "fixture-v1", billingMode: "staging_allowance",
    } }))
    await page.route("**/__fixture/conversation", route => {
      const { rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const id = route.request().headers()["x-chat-run"]
      const summary = JSON.stringify({ kind: "email_draft", subject: "Orientation", body: "Hello volunteers." })
      database.create(id, prompt, summary)
      const done = { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: summary }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    await page.route("**/__fixture/managed-document-read", route => route.fulfill({ json: { document: saved } }))
    await page.route("**/__fixture/managed-document-save", route => {
      const { scope, edit } = route.request().postDataJSON()
      expect(edit).toEqual({ subject: "Friday orientation", body: "Please join us at noon.", recipients })
      saved = { id: "chat-document-" + scope.runId, title: edit.subject, emailRecipients: edit.recipients, emailHtml: "<p>Please join us at noon.</p>" }
      return route.fulfill({ json: { document: saved } })
    })
    await page.route("**/__fixture/board", route => {
      if (route.request().method() === "POST") {
        const { particle } = route.request().postDataJSON()
        expect(particle.data.widget).toMatchObject({ kind: "document", particleKind: "email", source: { kind: "roadmap", sectionId: saved?.id } })
        expect(JSON.stringify(particle)).not.toContain("Please join us at noon.")
        placements.set(particle.id, particle)
        if (lostReceipt) { lostReceipt = false; return route.abort("failed") }
      }
      return route.fulfill({ json: [...placements.values()] })
    })
    await page.route("**/api/account/workspace-documents-index/item?**", route => {
      const query = new URL(route.request().url()).searchParams
      expect(query.get("id")).toBe("roadmap:" + saved?.id)
      expect(query.get("organizationId")).toBe(creditOrg)
      return route.fulfill({ json: { detail: { title: saved?.title, contentHtml: saved?.emailHtml, emailRecipients: saved?.emailRecipients } } })
    })
    await page.goto("/managed-chat-history.html?staff&staging-quote&chat=managed&shared-canvas")
    await page.getByRole("textbox", { name: "Message", exact: true }).fill(prompt)
    await page.getByRole("button", { name: "Send message" }).click()
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    const particle = page.getByRole("region", { name: "Chat conversation" }).locator('[data-particle-kind="email"]')
    const email = particle.getByRole("region", { name: "Email draft" })
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    const subject = email.getByRole("textbox", { name: "Subject" })
    const body = email.getByRole("textbox", { name: "Email body" })
    const undo = email.getByRole("button", { name: "Undo", exact: true })
    const redo = email.getByRole("button", { name: "Redo", exact: true })
    await body.fill("")
    await expect(body).toHaveAttribute("placeholder", "Start writing")
    await subject.fill("")
    await expect(subject).toHaveAttribute("placeholder", "Subject")
    await particle.screenshot({ path: testInfo.outputPath("empty-email.png") })
    await undo.click()
    await expect(subject).toHaveValue("Orientation")
    await undo.click()
    await expect(body).toHaveValue("Hello volunteers.")
    await redo.click()
    await expect(body).toHaveValue("")
    await subject.fill("Friday orientation")
    await expect(redo).toBeDisabled()
    await body.fill("Please join us at noon.")
    await email.getByRole("button", { name: "Recipients", exact: true }).click()
    await email.getByRole("textbox", { name: "From", exact: true }).fill(recipients.from)
    await email.getByRole("textbox", { name: "To", exact: true }).fill(recipients.to)
    for (const [label, value] of [["Cc", recipients.cc], ["Bcc", recipients.bcc]]) {
      await expect(email.getByRole("textbox", { name: label, exact: true })).toHaveCount(0)
      await email.getByRole("button", { name: label, exact: true }).click()
      await email.getByRole("textbox", { name: label, exact: true }).fill(value)
    }
    await particle.screenshot({ path: testInfo.outputPath("addressed-email.png") })
    await email.getByRole("button", { name: "Copy email", exact: true }).click()
    const clipboard = await page.evaluate(() => navigator.clipboard.readText())
    for (const value of [...Object.values(recipients), "Friday orientation", "Please join us at noon."]) expect(clipboard).toContain(value)
    await expect(email.getByRole("button", { name: /send/i })).toHaveCount(0)
    const actions = page.getByRole("group", { name: "Response actions" }).filter({ has: page.getByRole("button", { name: "Add to canvas" }) })
    await expect(actions.getByRole("button", { name: "Save draft" })).toHaveCount(0)
    const add = actions.getByRole("button", { name: "Add to canvas" })
    await expect(actions.getByRole("button", { name: "Copy response" })).toHaveCount(0)
    await expect(add).toHaveText("")
    await add.click()
    await expect(page.getByRole("alert")).toContainText("Draft saved.")
    await add.click()
    const board = page.getByRole("complementary", { name: "Shared canvas" })
    const card = board.locator('[data-particle-kind="email"]')
    await expect(card).toContainText("Please join us at noon.")
    await expect(page.getByRole("button", { name: "Added to canvas" })).toBeDisabled()
    expect(placements.size).toBe(1)
    await expect(page.getByRole("region", { name: "Chat conversation" }).getByRole("link", { name: "Open draft" })).toBeVisible()
    await page.reload()
    await card.getByRole("button", { name: "Recipients", exact: true }).click()
    await expect(card.getByRole("textbox", { name: "Bcc", exact: true })).toHaveValue(recipients.bcc)
    await email.getByRole("button", { name: "Recipients", exact: true }).click()
    await expect(email.getByRole("textbox", { name: "Cc", exact: true })).toHaveValue(recipients.cc)
    // Older saved emails have a body and a title without addressing metadata.
    const latest = [...placements.values()][0]
    saved = { id: "chat-document-" + latest.id, title: "Updated Friday subject", emailHtml: "<p>Meet in room two.</p>" }
    await page.reload()
    await expect(card).toContainText("Meet in room two.")
    await expect(card).toContainText("Updated Friday subject")
    await expect(page.getByRole("button", { name: "Added to canvas" })).toBeDisabled()
    await expect(email).toContainText("Updated Friday subject")
    await expect(email).toContainText("Meet in room two.")
    await expect(page.getByRole("region", { name: "Chat conversation" }).getByRole("link", { name: "Open draft" })).toBeVisible()
  } finally { database.close() }
})
