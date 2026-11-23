import { expect, test } from "@playwright/test"
import { creditOrg } from "./credit-actions"
import { startHistoryDatabase } from "./managed-chat-history-database"

test("analyzes a private uploaded budget and reopens one saved result", async ({ page }) => {
  const database = await startHistoryDatabase([], { privateAttachments: true })
  const file = {
    name: "campaign-budget.csv",
    content: "Category,USD\nOutreach,350\nMaterials,800\nOutreach,245\nTravel,200\nOutreach,275\n",
  }
  const question = "What is the total outreach amount in the attached budget?"
  const expected = "The 3 outreach lines total $870 in campaign-budget.csv."
  const uploads: { run: string; reference: { id: string; revision: string } }[] = []
  const sends: string[] = []
  try {
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue() : route.abort("blockedbyclient"))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 10, tariffVersion: "fixture-v1", billingMode: "staging_allowance",
    } }))
    await page.route("**/__fixture/conversation", route => {
      const { target, rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      expect(target.organizationId).toBe(creditOrg)
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/api/workspace-ai/attachments", async route => {
      const request = route.request()
      const form = await new Request(request.url(), {
        method: request.method(), headers: request.headers(), body: new Uint8Array(request.postDataBuffer()!),
      }).formData()
      expect(JSON.parse(String(form.get("target")))).toMatchObject({ organizationId: creditOrg, canvasId: null })
      expect(form.has("rootId")).toBe(false)
      const run = String(form.get("uploadScope"))
      const upload = form.get("file")
      if (!(upload instanceof File)) throw new Error("Expected the original budget upload")
      const uploaded = { name: upload.name, content: await upload.text() }
      expect(uploaded).toEqual(file)
      const receipt = database.attachment(run, { file: uploaded })
      uploads.push({ run, reference: receipt.reference })
      return route.fulfill({ json: receipt })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request()
      const { type, params } = request.postDataJSON()
      const headers = request.headers()
      const run = headers["x-chat-run"]
      expect(type).toBe("threads.create")
      expect(headers["x-chat-client"]).toBe("managed")
      expect(headers["x-chat-upload-scope"]).toBe(run)
      expect(params.input.content).toEqual([{ type: "input_text", text: question }])
      expect(params.input.attachments).toEqual([uploads[0].reference])
      const attachedText = database.attachment(run, { reference: params.input.attachments[0] })
      // Deterministic offline responder reads bytes from the actor-bound RPC.
      // The expected answer above is derived separately from the fixture values.
      const entries = attachedText.content.split("\n").slice(1).map(line => line.split(","))
        .filter(([category]) => category === "Outreach")
      const total = entries.reduce((sum, entry) => sum + Number(entry[1]), 0)
      const reply = `The ${entries.length} outreach lines total $${total} in ${attachedText.name}.`
      database.create(run, JSON.stringify({ message: question, attachedText }), reply)
      sends.push(run)
      const done = { type: "thread.item.done", item: { id: run + ":assistant", content: [{ text: reply }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })

    await page.goto("/managed-chat-history.html?staff&chat=managed&staging-quote")
    const composer = page.getByRole("form", { name: "Chat composer" })
    const editor = composer.getByRole("textbox", { name: "Message" })
    await composer.locator("input[type=file]").setInputFiles({
      name: file.name, mimeType: "text/csv", buffer: Buffer.from(file.content),
    })
    await expect(composer.getByRole("button", { name: `Remove ${file.name}` })).toBeVisible()
    await editor.fill(question)
    const send = composer.getByRole("button", { name: "Send message" })
    await expect(send).toBeEnabled()
    await send.click()

    const transcript = page.getByRole("list", { name: "Conversation", exact: true })
    await expect(transcript.getByText(expected, { exact: true })).toBeVisible()
    await expect(editor).toHaveValue("")
    expect(sends).toEqual(uploads.map(upload => upload.run))
    expect(sends).toHaveLength(1)
    const stored = database.read(sends[0])
    expect("turns" in stored && stored.turns).toEqual([expect.objectContaining({
      id: sends[0], rootId: sends[0], prompt: JSON.stringify({ message: question, attachedText: file }), summary: expected,
    })])

    await page.reload()
    await expect(transcript.getByText(expected, { exact: true })).toBeVisible()
    await expect(transcript.getByRole("listitem")).toHaveCount(1)
    await expect(transcript.getByText(question)).toBeVisible()
    await transcript.locator("summary").filter({ hasText: file.name }).click()
    await expect(transcript.locator("pre")).toBeVisible()
    expect(await transcript.locator("pre").textContent()).toBe(file.content)
    expect(sends).toHaveLength(1)

    database.revoke()
    await page.reload()
    await expect(page.getByText("Chats temporarily unavailable.")).toBeVisible()
    await expect(transcript.getByText(expected, { exact: true })).toHaveCount(0)
    expect(() => database.attachment(sends[0], { reference: uploads[0].reference })).toThrow(/Chat unavailable/)
    expect(sends).toHaveLength(1)
  } finally {
    database.close()
  }
})
