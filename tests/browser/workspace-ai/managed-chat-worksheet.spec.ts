import { randomUUID } from "node:crypto"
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
