import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { creditOrg } from "./credit-actions"
import { expect, test } from "@playwright/test"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"

test("a header-only chat revision extends one editable tracker and preserves all twelve rows", async ({ page }) => {
  const turns: ResearchConversationTurn[] = []
  const columns = ["Piece", "Status", "Seller", "Price", "Commission", "Net", "Received"]
  const additions = ["Title", "Buyer", "Email", "Phone", "Billing", "Shipping", "Invoice", "Sent", "Due", "Paid", "Balance", "Delivered", "Method", "Notes"]
  const pipe = (values: string[]) => "| " + values.join(" | ") + " |"
  const rows = Array.from({ length: 12 }, (_, index) => ["Piece " + (index + 1), "Reserved", "Studio", "100", "20", "80", "0"])
  const base = ["Here is the tracker.", "", pipe(columns), pipe(columns.map(() => "---")), ...rows.map(pipe), "", "Amounts are estimates."].join("\n")
  // The saved model output included one fewer divider than column headings.
  const revision = ["Updated fields.", "", pipe([...columns, ...additions]), pipe(Array.from({ length: 20 }, () => "---")), "", "Leave unknown addresses blank."].join("\n")
  const outputs = [base, revision, base]
  const questions = ["Make a sales tracker spreadsheet.", "Can you add contacts and invoices?", "Make a separate copy of the tracker."]
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "worksheet-fixture" } }))
  await page.route("**/__fixture/conversation", route => {
    const entries = turns.length ? [turns[turns.length - 1]] : []
    return route.fulfill({ json: route.request().postDataJSON().rootId ? { entries, turns } : { entries } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    const id = route.request().headers()["x-chat-run"] ?? randomUUID()
    const index = turns.length
    const prompt = route.request().postDataJSON().params.input.content[0].text
    expect(prompt).toBe(questions[index])
    const summary = outputs[index]
    turns.push({ id, title: questions[0], rootId: turns[0]?.id ?? id, turn: index + 1, createdAt: new Date().toISOString(),
      prompt, summary, status: "succeeded", responseKind: "answer", applied: false, unavailable: false })
    const done = { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: summary }] } }
    return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(done) + "\n\n" })
  })
  await page.goto("/managed-chat-history.html?staging-quote&chat=managed&staff")
  const composer = page.getByRole("textbox", { name: "Message", exact: true })
  const transcript = page.getByRole("list", { name: "Conversation", exact: true })
  const sheet = transcript.getByRole("table")
  const lastPiece = sheet.locator('[data-sheet-cell="11:0"] input')
  async function send(index: number) { await composer.fill(questions[index]); await composer.press("Enter") }
  await send(0)
  await expect(lastPiece).toHaveValue("Piece 12")
  await lastPiece.fill("Portrait Twelve")
  await lastPiece.press("Tab")
  await send(1)
  await expect(transcript.getByText("Leave unknown addresses blank.")).toBeVisible()
  await expect(sheet).toHaveCount(1)
  await expect(sheet.getByRole("columnheader", { name: "Notes", exact: true })).toHaveCount(1)
  await expect(lastPiece).toHaveValue("Portrait Twelve")
  await expect(transcript.getByText("Amounts are estimates.")).toBeVisible()
  await page.reload()
  await expect(sheet).toHaveCount(1)
  await expect(lastPiece).toHaveValue("Portrait Twelve")
  await expect(sheet.locator('[data-sheet-cell="11:3"] input')).toHaveValue("100")
  await send(2)
  await expect(sheet).toHaveCount(2)
})

test("a saved variance report opens its cited row and downloads until source access changes", async ({ page }) => {
  const runId = randomUUID()
  const rowId = randomUUID()
  const columns = ["budget", "actual", "period", "currency", "category"]
  const citation = {
    version: 1 as const, actorId: randomUUID(), organizationId: creditOrg, canvasId: "default" as const,
    selection: { workbookId: randomUUID(), viewId: randomUUID(), tableId: randomUUID(), viewRevision: 1, columns },
    rowId, rowRevision: "3", columns,
  }
  const totals = { budget: "115.00", actual: "120.00", delta: "5.00", matchedRows: 1, deltaDefinition: "actual_minus_budget" as const }
  const report: NonNullable<ResearchConversationTurn["varianceReport"]> = { ...totals, period: "2026-12", currency: "USD", publishedAt: "2026-12-03T21:00:00Z",
    sourceRevision: "a".repeat(64), selectedRows: 1, filter: null, groups: [{ ...totals, label: "Travel", citation }] }
  const turn: ResearchConversationTurn = { id: runId, rootId: runId, title: "December variance", status: "succeeded",
    turn: 1, createdAt: report.publishedAt, prompt: "Show December variance", summary: "Saved variance report",
    responseKind: "answer", managedChat: true, applied: false, unavailable: false, varianceReport: report }
  const csv = "group,budget,actual,delta\r\nTravel,115.00,120.00,5.00\r\n"
  let readable = true
  await page.route("**/__fixture/conversation", route => {
    const saved = readable ? turn : { ...turn, summary: null, varianceReport: undefined, unavailable: true }
    return route.fulfill({ json: { entries: [saved], turns: route.request().postDataJSON().rootId ? [saved] : [] } })
  })
  await page.route("**/__fixture/worksheet-report-row", route => {
    expect(route.request().postDataJSON()).toMatchObject({ runId, rowId, rowRevision: "3" })
    return route.fulfill({ json: { ok: true, values: { category: "Travel", actual: 120 } } })
  })
  await page.route("**/__fixture/worksheet-report-csv", route => {
    expect(route.request().postDataJSON()).toMatchObject({ id: runId, target: { organizationId: creditOrg } })
    return route.fulfill({ json: { ok: true, csv, filename: "budget-vs-actual-2026-12-USD.csv" } })
  })
  await page.route("**/__fixture/worksheet-report", route => route.fulfill({ json: readable ? report : null }))
  await page.goto("/managed-chat-history.html?staging-quote&chat=managed&staff")
  await page.getByRole("button", { name: "December variance", exact: true }).click()
  const panel = page.getByRole("region", { name: "Budget versus actual", exact: true })
  await expect(panel.getByRole("heading")).toHaveText("Budget versus actual · 2026-12 · USD")
  await expect(panel.getByRole("row", { name: /Total/ })).toContainText("115.00")
  await panel.getByRole("button", { name: "Open source row for Travel" }).click()
  await expect(panel.getByRole("region", { name: "Source row for Travel" })).toContainText(rowId)
  const download = page.waitForEvent("download")
  await panel.getByRole("button", { name: "Download CSV" }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe("budget-vs-actual-2026-12-USD.csv")
  expect(await readFile((await saved.path())!, "utf8")).toBe(csv)
  readable = false
  await page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", { detail: { orgId } })), creditOrg)
  await expect(panel).toHaveCount(0)
  await expect(page.getByText(rowId, { exact: false })).toHaveCount(0)
})
