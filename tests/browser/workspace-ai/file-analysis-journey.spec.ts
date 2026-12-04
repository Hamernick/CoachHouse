import { readFile } from "node:fs/promises"
import { calculateCsvCategorySummary } from "../../../src/features/workspace-data-views/lib/table-analysis"
import { serializeCsvCategorySummary } from "../../../src/features/workspace-data-views/lib/table-csv"
import { expect, test } from "@playwright/test"
import { uploadedCsvBudgetReply } from "../../../src/features/workspace-ai/lib/uploaded-csv-budget"
import { creditOrg } from "./credit-actions"
import { startHistoryDatabase } from "./managed-chat-history-database"

for (const grouped of [false, true]) test(`analyzes a private uploaded budget as ${grouped ? "a category chart, table and CSV" : "a single total"} and reopens it`, async ({ page }, testInfo) => {
  const database = await startHistoryDatabase([], { privateAttachments: true })
  const file = {
    name: "campaign-budget.csv",
    content: "Category,USD\nOutreach,350.01\nMaterials,800.50\nOutreach,245.02\nTravel,200\nOutreach,275\n",
  }
  const question = grouped ? "Show spending by category as a table and chart with a downloadable CSV." : "What is the total outreach amount in the attached budget?"
  const expected = grouped ? "1870.53" : "Outreach total: $870.03."
  const evidence = (grouped ? [[2, "Outreach,350.01"], [3, "Materials,800.50"], [4, "Outreach,245.02"], [5, "Travel,200"], [6, "Outreach,275"]]
    : [[2, "Outreach,350.01"], [4, "Outreach,245.02"], [6, "Outreach,275"]]) as [number, string][]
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
    await page.route("**/api/workspace-ai/attachments?**", async route => {
      const run = new URL(route.request().url()).searchParams.get("runId") ?? ""
      try {
        const history = database.read(run)
        if (!("turns" in history) || !history.turns?.some(turn => turn.id === run)) throw new Error("Unavailable")
        const { content } = database.attachment(run, { reference: uploads[0].reference })
        return route.fulfill({ contentType: "text/csv; charset=utf-8", headers: { "Content-Disposition": 'attachment; filename="campaign-budget-by-category.csv"' },
          body: serializeCsvCategorySummary(calculateCsvCategorySummary(content)) })
      } catch { return route.fulfill({ status: 404 }) }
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
      // Use the application calculation on the bytes returned by the attachment RPC.
      const reply = uploadedCsvBudgetReply(question, attachedText, uploads[0].reference)
      if (!reply) throw new Error("The application did not recognize the uploaded budget question")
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
    await composer.getByRole("button", { name: "Ask about file" }).click()
    await expect(composer.getByRole("button", { name: `Remove ${file.name}` })).toBeVisible()
    await editor.fill(question)
    const send = composer.getByRole("button", { name: "Send message" })
    await expect(send).toBeEnabled()
    await send.click()

    const transcript = page.getByRole("list", { name: "Conversation", exact: true })
    await expect(transcript.getByText(expected, { exact: true })).toBeVisible()
    await expect(transcript.getByRole("link", { name: /^Row \d+$/ })).toHaveCount(evidence.length)
    await expect(editor).toHaveValue("")
    expect(sends).toEqual(uploads.map(upload => upload.run))
    expect(sends).toHaveLength(1)
    const stored = database.read(sends[0])
    expect("turns" in stored && stored.turns).toEqual([expect.objectContaining({
      id: sends[0], rootId: sends[0], prompt: JSON.stringify({ message: question, attachedText: file }),
    })])
    const originalReference = uploads[0].reference
    const unrelatedId = "00000000-0000-4000-8000-000000000999"
    expect(() => database.attachment(sends[0], { reference: { ...originalReference, revision: unrelatedId } })).toThrow()
    expect(() => database.attachment(unrelatedId, { reference: originalReference })).toThrow()

    await page.reload()
    await expect(transcript.getByText(expected, { exact: true })).toBeVisible()
    await expect(transcript.locator(":scope > [role=listitem]")).toHaveCount(1)
    await expect(transcript.getByText(question)).toBeVisible()
    if (grouped) {
      await expect(transcript.getByRole("table", { name: "USD totals by category" })).toBeVisible()
      const chart = transcript.getByRole("figure", { name: "USD by category" })
      await expect(chart.locator(".recharts-bar-rectangles path").first()).toBeVisible()
      const chartBounds = await chart.boundingBox()
      const highestTick = await chart.getByText("1000", { exact: true }).boundingBox()
      expect(highestTick!.x).toBeGreaterThanOrEqual(chartBounds!.x)
      await transcript.getByRole("region", { name: "Spending by category" }).screenshot({ path: testInfo.outputPath("category-summary.png") })
      const link = transcript.getByRole("link", { name: "Download CSV" })
      const download = page.waitForEvent("download")
      await link.click()
      const saved = await download
      expect(saved.suggestedFilename()).toBe("campaign-budget-by-category.csv")
      const path = await saved.path()
      if (!path) throw new Error("The browser did not save a CSV")
      expect(await readFile(path, "utf8")).toBe('\ufeff"Category","USD","Source rows"\r\n"Outreach",870.03,"2, 4, 6"\r\n"Materials",800.50,"3"\r\n"Travel",200.00,"5"\r\n"Total",1870.53,""\r\n')
    }
    const attachment = transcript.locator("details").filter({ has: page.locator("summary").filter({ hasText: file.name }) })
    await expect(attachment).toHaveJSProperty("open", false)
    for (const [row, original] of evidence) {
      const link = transcript.getByRole("link", { name: `Row ${row}`, exact: true })
      await expect(link).toHaveAttribute("href", /^#[^#\s]+$/)
      const target = (await link.getAttribute("href"))!.slice(1)
      await link.click()
      const source = attachment.locator(`[id=${JSON.stringify(target)}]`)
      await expect(source).toHaveText(original)
      await expect(source).toBeVisible()
      await expect(source).toBeFocused()
    }
    expect(await attachment.locator("pre").textContent()).toBe(file.content)
    expect(sends).toHaveLength(1)

    database.revoke()
    await page.reload()
    await expect(page.getByText("Chats temporarily unavailable.")).toBeVisible()
    await expect(transcript.getByText(expected, { exact: true })).toHaveCount(0)
    await expect(transcript.getByRole("link", { name: /^Row \d+$/ })).toHaveCount(0)
    await expect(transcript.locator("pre")).toHaveCount(0)
    expect(() => database.attachment(sends[0], { reference: originalReference })).toThrow(/Chat unavailable/)
    expect(sends).toHaveLength(1)
  } finally {
    database.close()
  }
})
