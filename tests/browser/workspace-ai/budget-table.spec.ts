import { expect, test, type Locator } from "@playwright/test"
import type { ManagedBudgetTable } from "../../../src/features/workspace-ai/lib/managed-budget-table"
import type { ManagedBudgetTablePlacementInput } from "../../../src/features/workspace-ai/lib/managed-budget-table-placement"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"
import { budgetTableDatabase } from "./budget-table-database"

const samples = [
  { prompt: "Create a sample budget table for a volunteer workshop in USD.", draft: {
    kind: "budget_table", title: "Volunteer workshop budget",
    rows: [{ category: "Supplies", amount: "400.00" }, { category: "Venue", amount: "125.00" }],
  } },
  { prompt: "Create a sample budget table for a community outreach day in USD.", draft: {
    kind: "budget_table", title: "Community outreach budget",
    rows: [{ category: "Printing", amount: "200.00" }, { category: "Transport", amount: "150.00" }],
  } },
] satisfies { prompt: string; draft: ManagedBudgetTable }[]

async function verifySheetSelection(card: Locator) {
  const cell = (row: number, column: number) => card.locator(`[data-sheet-cell="${row}:${column}"] input`)
  const selected = card.locator('[data-sheet-cell][data-selected="true"]')
  const rows = await card.getByRole("button", { name: /^Select row \d+$/ }).count()
  const cols = await card.getByRole("button", { name: /^Select column [A-Z]+$/ }).count()
  expect(rows).toBeGreaterThanOrEqual(12)
  expect(cols).toBeGreaterThanOrEqual(6)
  await cell(0, 0).click()
  await expect(selected).toHaveCount(1)
  await cell(1, 2).click({ modifiers: ["Shift"] })
  await expect(selected).toHaveCount(6)
  await cell(0, 1).click({ modifiers: ["Control"] })
  await expect(selected).toHaveCount(5)
  await expect(card.locator('[data-sheet-cell="0:1"]')).not.toHaveAttribute("data-selected", "true")
  await cell(2, 3).click({ modifiers: ["Control"] })
  await expect(selected).toHaveCount(6)
  await card.getByRole("button", { name: "Select row 2", exact: true }).click()
  await expect(selected).toHaveCount(cols)
  await card.getByRole("button", { name: "Select row 4", exact: true }).click({ modifiers: ["Control"] })
  await expect(selected).toHaveCount(2 * cols)
  await card.getByRole("button", { name: "Select column C", exact: true }).click()
  await expect(selected).toHaveCount(rows)
  await card.getByRole("button", { name: "Select column E", exact: true }).click({ modifiers: ["Shift"] })
  await expect(selected).toHaveCount(3 * rows)
  await cell(0, 0).click()
  await cell(0, 0).press("Shift+ArrowRight")
  await cell(0, 1).press("Shift+ArrowDown")
  await expect(selected).toHaveCount(4)
  await expect(card.locator('[data-sheet-cell="1:1"]')).toHaveAttribute("data-selected", "true")
  const copied = await cell(1, 1).evaluate(input => {
    const clipboard = new DataTransfer()
    input.dispatchEvent(new ClipboardEvent("copy", { clipboardData: clipboard, bubbles: true, cancelable: true }))
    return clipboard.getData("text/plain")
  })
  expect(copied).toBe("Supplies\t425.75\nVenue\t125.00")
}

test("budget previews save edited cells by keyboard Add and pointer drag, then replay without duplicates", async ({ page }) => {
  test.skip(process.env.CH_BUDGET_TABLE_POSTGRES !== "1", "Set CH_BUDGET_TABLE_POSTGRES=1 with local PostgreSQL binaries installed.")
  test.setTimeout(90000)
  const database = await budgetTableDatabase()
  const entries: ResearchConversationTurn[] = []
  const placements: ManagedBudgetTablePlacementInput[] = []
  const issues: string[] = []
  let boardReads = 0
  let releaseDrop!: () => void
  const delayedDrop = new Promise<void>(resolve => { releaseDrop = resolve })
  let loseDragReceipt = true
  page.on("pageerror", cause => issues.push(cause.message))
  try {
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue() : route.abort("blockedbyclient"))
    await page.route("**/__fixture/budget-table/board", route => { boardReads++; return route.fulfill({ json: database.graph() }) })
    await page.route("**/__fixture/budget-table/read", async route => route.fulfill({
      json: await database.runDataViewCommand(route.request().postDataJSON()),
    }))
    await page.route("**/__fixture/budget-table/place", async route => {
      const input: ManagedBudgetTablePlacementInput = route.request().postDataJSON()
      placements.push(input)
      if (input.positionMode === "manual" && loseDragReceipt) await delayedDrop
      const result = await database.placeManagedBudgetTable(input)
      if (result.ok && input.positionMode === "manual" && loseDragReceipt) {
        loseDragReceipt = false
        return route.abort("failed")
      }
      return route.fulfill({ json: result })
    })
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "fixture-budget-table",
    } }))
    await page.route("**/__fixture/conversation", route => {
      const { rootId } = route.request().postDataJSON()
      return route.fulfill({ json: { entries, ...(rootId ? { turns: entries.filter(entry => entry.id === rootId) } : {}) } })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request(), id = request.headers()["x-chat-run"]
      const input = request.postDataJSON().params.input.content
      const sample = samples.find(value => value.prompt === input[0]?.text)
      if (!sample) throw new Error("Unexpected synthetic budget prompt")
      expect(request.headers()["x-chat-client"]).toBe("managed")
      expect(input).toEqual([{ type: "input_text", text: sample.prompt }])
      expect(entries.some(entry => entry.id === id)).toBe(false)
      const summary = JSON.stringify(sample.draft)
      database.recordDraft(id, sample.draft)
      entries.push({
        id, rootId: id, createdAt: new Date().toISOString(), title: sample.prompt, prompt: sample.prompt, summary,
        status: "succeeded", responseKind: "answer", turn: 1, applied: false, unavailable: false,
      })
      const done = { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: summary }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    await page.goto("/budget-table.html?chat=managed&staging-quote")

    const conversation = page.getByRole("list", { name: "Conversation" })
    const canvas = page.getByRole("region", { name: "Workspace canvas" })
    const composer = page.getByRole("textbox", { name: "Message", exact: true })
    const first = samples[0]
    const second = samples[1]
    const preview = (sample: typeof first) => conversation.getByRole("region", { name: sample.draft.title, exact: true })
    const nativeTable = (sample: typeof first) => canvas.getByRole("table", { name: sample.draft.title, exact: true })
    const enterAndEdit = async (sample: typeof first, amount: string) => {
      await composer.fill(sample.prompt)
      await composer.press("Enter")
      const card = preview(sample)
      await expect(card.getByRole("columnheader", { name: "Category" })).toBeVisible()
      await expect(card.getByRole("columnheader", { name: "Amount (USD)" })).toBeVisible()
      await expect(card.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
      const category = card.getByRole("textbox", { name: "Category, row 1", exact: true })
      const cell = card.getByRole("textbox", { name: "Amount (USD), row 1", exact: true })
      await category.focus()
      await category.press("Tab")
      await expect(cell).toBeFocused()
      await cell.fill("invalid")
      await expect(cell).toHaveAttribute("aria-invalid", "true")
      await expect(conversation.getByRole("button", { name: "Add to canvas", exact: true })).toBeDisabled()
      await cell.press("Escape")
      await expect(cell).toHaveValue(sample.draft.rows[0].amount)
      await cell.fill(amount)
      return card
    }

    const firstCard = await enterAndEdit(first, "425.75")
    await expect(firstCard.getByRole("button", { name: /Add row|Add column/ })).toHaveCount(0)
    await verifySheetSelection(firstCard)
    const blank = (address: string) => firstCard.getByRole("textbox", { name: "Cell " + address, exact: true })
    const rename = async (from: string, to: string) => {
      const field = firstCard.getByRole("textbox", { name: "Rename " + from, exact: true })
      await field.fill(to)
      await field.press("Enter")
      await expect(firstCard.getByRole("columnheader", { name: to, exact: true })).toBeVisible()
    }
    await rename("Category", "Expense")
    await blank("C3").fill("10")
    await blank("C3").press("Enter")
    await expect(firstCard.getByRole("columnheader", { name: "Column C", exact: true })).toBeVisible()
    await rename("Column C", "Units")
    await firstCard.getByRole("textbox", { name: "Expense, row 3" }).fill("Water")
    await firstCard.getByRole("textbox", { name: "Units, row 3" }).focus()
    const formula = firstCard.getByRole("textbox", { name: "Formula bar, C3" })
    await formula.fill("=SUM(B1:B2)")
    await formula.press("Enter")
    await expect(firstCard.getByRole("textbox", { name: "Units, row 3" })).toHaveValue("550.75")
    await blank("E5").fill("0012")
    await blank("E5").press("Tab")
    await expect(firstCard.getByRole("textbox", { name: "Column E, row 5" })).toHaveValue("0012")
    const newHeader = firstCard.getByRole("textbox", { name: "Name column G" })
    await newHeader.fill("Cancelled header")
    await newHeader.press("Escape")
    await expect(newHeader).toHaveValue("")
    const resize = firstCard.getByRole("separator", { name: "Resize Expense" })
    await resize.press("Home")
    await expect(resize).toHaveAttribute("aria-valuenow", "72")
    await resize.press("ArrowRight")
    const width = await resize.getAttribute("aria-valuenow")
    expect(Number(width)).toBeGreaterThan(72)
    const tool = (name: string) => firstCard.getByRole("button", { name, exact: true })
    const cell = (row: number, col: number) => firstCard.locator(`[data-sheet-cell="${row}:${col}"]`)
    const boardCell = (row: number, col: number) => nativeTable(first).locator("tbody tr").nth(row).getByRole("cell").nth(col)
    const mode = (from: string, to: string) => tool(`Text display: ${from}. Switch to ${to}`)
    const align = (from: string, to: string) => tool(`Alignment: ${from}. Switch to ${to}`)

    const ratio = cell(1, 2).getByRole("textbox")
    await ratio.fill("0.25")
    await ratio.press("Enter")
    await tool("Undo").click()
    await expect(ratio).toHaveValue("")
    await tool("Redo").click()
    await expect(ratio).toHaveValue("0.25")
    await ratio.click()
    await tool("Currency").click()
    await expect(tool("Currency")).toHaveAttribute("aria-pressed", "true")
    await expect(cell(1, 2)).toContainText("$0.25")
    await tool("Percent").click()
    await expect(tool("Percent")).toHaveAttribute("aria-pressed", "true")
    await expect(tool("Currency")).toHaveAttribute("aria-pressed", "false")
    await expect(cell(1, 2)).toContainText("25%")
    await expect(ratio).toHaveValue("0.25")

    await cell(0, 0).getByRole("textbox").click()
    await cell(1, 0).getByRole("textbox").click({ modifiers: ["Shift"] })
    await tool("Bold").click()
    await expect(tool("Bold")).toHaveAttribute("aria-pressed", "true")
    await expect(cell(0, 0)).toHaveCSS("font-weight", "700")
    await expect(cell(1, 0)).toHaveCSS("font-weight", "700")
    await expect(cell(2, 0)).not.toHaveCSS("font-weight", "700")
    await tool("Undo").click()
    await expect(cell(0, 0)).not.toHaveCSS("font-weight", "700")
    await expect(cell(1, 0)).not.toHaveCSS("font-weight", "700")
    await tool("Redo").click()
    await expect(cell(0, 0)).toHaveCSS("font-weight", "700")
    await align("left", "center").click()
    await expect(cell(0, 0)).toHaveCSS("text-align", "center")
    await expect(cell(1, 0)).toHaveCSS("text-align", "center")
    await align("center", "right").click()
    await expect(cell(0, 0)).toHaveCSS("text-align", "right")
    await align("right", "left").click()
    await align("left", "center").click()
    await mode("wrap", "clip").click()
    await mode("clip", "overflow").click()
    await expect(mode("overflow", "wrap")).toBeVisible()
    if (process.env.CH_BUDGET_TOOLBAR_SCREENSHOT) {
      await firstCard.getByRole("group", { name: "Table formatting" }).locator("..")
        .screenshot({ path: process.env.CH_BUDGET_TOOLBAR_SCREENSHOT })
    }
    expect(database.sql("select count(*) from public.organization_data_tables")).toBe("0")
    const actions = conversation.getByRole("group", { name: "Response actions" })
    await expect(firstCard.getByRole("button", { name: "Add to canvas" })).toHaveCount(0)
    const add = actions.getByRole("button", { name: "Add to canvas", exact: true })
    await expect(firstCard.getByText("Organization members can read the saved table.")).toHaveCount(0)
    await expect(add).toBeEnabled()
    const readsBeforeAdd = boardReads
    await add.press("Enter")
    await expect(actions.getByRole("button", { name: "Added to canvas", exact: true })).toBeVisible()
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Supplies" })).toContainText("425.75")
    const geometry = await nativeTable(first).evaluate(table => {
      const frame = table.closest<HTMLElement>('[data-workspace-node-part="root"]')!
      const body = table.closest<HTMLElement>('[data-workspace-node-part="body"]')!
      const header = frame.querySelector('[data-workspace-node-part="header"]')!.getBoundingClientRect()
      const grid = table.getBoundingClientRect()
      const bounds = frame.getBoundingClientRect()
      return {
        left: grid.left - bounds.left - frame.clientLeft,
        top: grid.top - header.bottom,
        remainingWidth: Math.max(0, frame.clientWidth - grid.width),
        bottom: Math.max(0, body.getBoundingClientRect().bottom - grid.bottom),
      }
    })
    for (const gap of Object.values(geometry)) expect(Math.abs(gap)).toBeLessThanOrEqual(1)
    expect(boardReads).toBe(readsBeforeAdd)
    const verifySavedFormatting = async () => {
      for (const sheetCell of [cell, boardCell]) {
        await expect(sheetCell(0, 0)).toHaveCSS("font-weight", "700")
        await expect(sheetCell(1, 0)).toHaveCSS("text-align", "center")
        await expect(sheetCell(1, 2)).toContainText("25%")
      }
      await expect(ratio).toHaveValue("0.25")
      await expect(canvas.getByRole("button", { name: "Bold", exact: true })).toHaveCount(0)
      expect(database.sql("select jsonb_typeof(values->'column_1'), values->>'column_1' from public.organization_data_rows where values->>'category'='Venue'")).toBe("number|0.25")
    }
    await verifySavedFormatting()
    await expect(firstCard.getByRole("columnheader", { name: "Amount (USD)" })).toHaveCSS("text-align", "right")
    await expect(firstCard.locator('[data-sheet-cell="0:1"]')).toHaveCSS("text-align", "right")
    await expect(firstCard.getByRole("button", { name: "Select row 1", exact: true })).toBeVisible()
    await expect(firstCard.getByRole("table")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
    const headerStyle = (el: HTMLElement) => {
      const css = getComputedStyle(el)
      return [css.fontSize, css.paddingBlock, css.paddingInline, css.height, css.textAlign]
    }
    expect(await firstCard.getByRole("columnheader").first().evaluate(headerStyle)).toEqual(
      await nativeTable(first).getByRole("columnheader").first().evaluate(headerStyle))
    expect(placements).toHaveLength(1)
    expect(placements[0]).toMatchObject({ runId: entries[0].id, audienceConfirmed: true, positionMode: "managed", draft: {
      columns: [{ key: "category", label: "Expense" }, { key: "amount" }, { key: "column_1", label: "Units", type: "number" },
        { key: "column_2", label: "Column D" }, { key: "column_3", label: "Column E", type: "text" }],
      rows: [{ category: "Supplies", amount: "425.75" }, { category: "Venue", amount: "125.00" }, { category: "Water", column_1: "550.75" },
        {}, { column_3: "0012" }],
    } })
    const supplies = firstCard.getByRole("row").filter({ has: page.locator('input[value="Supplies"]') })
    const savedAmount = supplies.getByRole("textbox", { name: /Amount/ })
    await savedAmount.fill("480.25")
    await savedAmount.press("Enter")
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Supplies" })).toContainText("480.25")
    await tool("Undo").click()
    await expect(savedAmount).toHaveValue("425.75")
    await expect(boardCell(0, 1)).toContainText("$425.75")
    await tool("Redo").click()
    await expect(savedAmount).toHaveValue("480.25")
    await expect(boardCell(0, 1)).toContainText("$480.25")
    await cell(0, 0).getByRole("textbox").click()
    await expect(mode("overflow", "wrap")).toBeVisible()
    await expect(resize).toHaveAttribute("aria-valuenow", width!)
    await rename("Expense", "Budget item")
    await tool("Undo").click()
    await expect(nativeTable(first).getByRole("columnheader", { name: "Expense", exact: true })).toBeVisible()
    await tool("Redo").click()
    await expect(nativeTable(first).getByRole("columnheader", { name: "Budget item", exact: true })).toBeVisible()
    const nativeCounts = () => database.sql("select (select count(*) from public.organization_data_rows), (select count(*) from public.organization_data_view_receipts)")
    const beforeTyping = nativeCounts()
    await blank("F12").fill("Cancelled value")
    expect(nativeCounts()).toBe(beforeTyping)
    await blank("F12").press("Escape")
    await expect(blank("F12")).toHaveValue("")
    expect(nativeCounts()).toBe(beforeTyping)
    await blank("F12").fill("Local supplier")
    await firstCard.getByRole("button", { name: "Select column A", exact: true }).focus()
    await expect(firstCard.locator('[data-sheet-cell="11:5"] input')).toHaveValue("Local supplier")
    const readback = "select count(*) from public.organization_data_rows where values::text like '%Local supplier%'"
    expect(database.sql(readback)).toBe("1")
    const vendor = firstCard.locator('[data-sheet-cell="11:5"] input')
    await newHeader.fill("Reviewer")
    await newHeader.press("Enter")
    await expect(firstCard.getByRole("columnheader", { name: "Reviewer", exact: true })).toBeVisible()
    await expect(tool("Undo")).toBeDisabled()
    await expect(tool("Redo")).toBeDisabled()
    await cell(0, 0).getByRole("textbox").click()
    await mode("overflow", "wrap").click()
    await mode("wrap", "clip").click()
    // An existing sparse sheet can have a later page even with fewer than 25 stored records.
    const existing = database.sql("select id,revision from public.organization_data_views").split("|")
    const laterPage = await database.runDataViewCommand({ action: "write_budget_grid", organizationId: database.organizationId,
      viewId: existing[0], requestId: crypto.randomUUID(), revision: Number(existing[1]), canvasId: "default",
      mode: "cell", row: 26, columnIndex: 1, rowId: null, rowRevision: null, type: "text", value: "Closing balance" })
    expect(laterPage).toMatchObject({ ok: true })
    await page.evaluate(() => {
      for (const key of Object.keys(sessionStorage)) if (key.includes("ch:budget-table")) sessionStorage.removeItem(key)
    })
    await page.reload()
    await expect(firstCard.getByRole("separator", { name: "Resize Budget item" })).toHaveAttribute("aria-valuenow", width!)
    await cell(0, 0).getByRole("textbox").click()
    await expect(mode("clip", "overflow")).toBeVisible()
    await verifySavedFormatting()
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Water" })).toContainText("550.75")
    await expect(nativeTable(first).getByRole("columnheader", { name: "Budget item" })).toHaveCSS("width", width + "px")
    await expect(boardCell(0, 0)).toHaveCSS("white-space", "nowrap")
    await mode("clip", "overflow").click()
    await mode("overflow", "wrap").click()
    await expect(boardCell(0, 0)).toHaveCSS("white-space", "normal")
    await expect(vendor).toHaveValue("Local supplier")
    const pages = firstCard.getByRole("navigation", { name: "Table pages" })
    await pages.getByRole("button", { name: "Next" }).click()
    await expect(firstCard.getByRole("button", { name: "Select row 26", exact: true })).toBeVisible()
    await expect(firstCard.locator('[data-sheet-cell="0:0"] input')).toHaveValue("Closing balance")
    await pages.getByRole("button", { name: "Previous" }).click()
    await expect(savedAmount).toHaveValue("480.25")
    await expect(supplies).toContainText("$480.25")
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Supplies" })).toContainText("480.25")

    await page.getByRole("button", { name: "New chat", exact: true }).click()
    const secondCard = await enterAndEdit(second, "232.19")
    const draftF12 = secondCard.getByRole("textbox", { name: "Cell F12", exact: true })
    await draftF12.fill("0007")
    await draftF12.press("Enter")
    await expect(secondCard.locator('[data-sheet-cell="11:5"] input')).toHaveValue("0007")
    expect(database.sql("select count(*) from public.organization_data_tables")).toBe("1")
    const pane = canvas.locator(".react-flow__pane")
    const drop = { x: 230, y: 350 }
    await page.evaluate(() => {
      document.addEventListener("drop", () => {
        performance.mark("budget-drop")
        const observer = new MutationObserver(() => {
          if (document.querySelector('[aria-label="Adding budget to canvas"]')) {
            performance.mark("budget-preview")
            observer.disconnect()
          }
        })
        observer.observe(document.body, { subtree: true, childList: true })
      }, { once: true, capture: true })
    })
    await secondCard.getByText(second.draft.title, { exact: true }).dragTo(pane, { sourcePosition: { x: 5, y: 5 }, targetPosition: drop })
    const pendingTable = canvas.getByRole("status", { name: "Adding budget to canvas" })
    await expect(pendingTable).toBeVisible()
    await expect(pendingTable).toContainText("232.19")
    expect(await pendingTable.evaluate(el => (el as HTMLElement).style.transform)).toBe("translate(230px, 350px)")
    console.log("Drop to pending table DOM (ms):", await page.evaluate(() =>
      Math.round(performance.measure("budget-placement-feedback", "budget-drop", "budget-preview").duration)))
    releaseDrop()
    await expect(secondCard.getByRole("status")).toContainText("Could not confirm placement.")
    await expect(pendingTable).toHaveCount(0)
    expect(placements).toHaveLength(2)
    const drag = placements[1]
    expect(drag).toMatchObject({ runId: entries[1].id, audienceConfirmed: true, positionMode: "manual", draft: {
      columns: expect.arrayContaining([{ key: "column_4", label: "Column F", type: "text" }]),
    } })
    if (drag.draft.kind !== "budget_table") throw new Error("Expected a budget placement.")
    expect(drag.draft.rows).toHaveLength(12)
    expect(drag.draft.rows[11]).toEqual({ column_4: "0007" })
    expect(drag.position.x).toBeCloseTo(drop.x, 0)
    expect(drag.position.y).toBeCloseTo(drop.y, 0)
    await page.reload()
    await expect(nativeTable(second).getByRole("row").filter({ hasText: "Printing" })).toContainText("232.19")
    await expect(nativeTable(second).locator("tbody tr").nth(11).getByRole("cell").nth(5)).toContainText("0007")
    await expect(secondCard.getByText(/232\.19/)).toBeVisible()

    await actions.getByRole("button", { name: "Add to canvas", exact: true }).press("Enter")
    await expect(actions.getByRole("button", { name: "Added to canvas", exact: true })).toBeVisible()
    expect(placements).toHaveLength(3)
    expect(placements[2]).toEqual(drag)
    const placementsBefore = database.graph().particles
    const dragReplay = await database.placeManagedBudgetTable({ ...drag, position: { x: 15, y: 25 } })
    expect(dragReplay).toMatchObject({ ok: true, value: { replayed: true } })
    const addReplay = await database.placeManagedBudgetTable(placements[0])
    expect(addReplay).toMatchObject({ ok: true, value: { replayed: true } })
    const staleAdd = await database.placeManagedBudgetTable({ ...placements[0], draft: first.draft })
    expect(staleAdd).toMatchObject({ ok: false, code: "conflict" })
    expect(database.graph().particles).toEqual(placementsBefore)
    expect(database.graph().particles).toHaveLength(2)
    expect(database.sql("select count(*) from public.organization_data_tables")).toBe("2")
    expect(database.sql("select count(*) from public.organization_data_views")).toBe("2")
    expect(database.sql(readback)).toBe("1")
    expect(database.sql("select count(*) from public.organization_data_rows")).toBe("9")
    expect(database.sql("select grid_position from public.organization_data_rows where values->>'column_3'='0012'")).toBe("5")
    expect(database.sql("select grid_position from public.organization_data_rows where values->>'column_4'='0007'")).toBe("12")
    expect(database.sql("select count(*) from public.organization_data_view_receipts where command->>'action'='create_view'")).toBe("2")
    expect(database.sql("select values->>'amount' from public.organization_data_rows where values->>'category'='Printing'")).toBe("232.19")
    expect(database.sql("select values->>'amount' from public.organization_data_rows where values->>'category'='Supplies'")).toBe("480.25")
    await expect(nativeTable(second)).toHaveCount(1)
    await expect(nativeTable(first)).toHaveCount(1)
    expect(issues).toEqual([])
  } finally {
    database.close()
  }
})

test("particle corner actions stay outside the card and add one reference to the draft", async ({ page }) => {
  const particle = { id: "00000000-0000-4000-8000-000000000001", workspaceId: "00000000-0000-4000-8000-000000000020",
    title: "Workshop", type: "activity", revision: 3, status: "backlog", size: "medium", locked: false, positionMode: "manual",
    createdAt: "2026-11-29T00:00:00Z", updatedAt: "2026-11-29T00:00:00Z", position: { x: 45, y: 90 }, data: { template: "task", steps: [] } }
  await page.route("**/__fixture/budget-table/board", route => route.fulfill({ json: { workspaceId: particle.workspaceId,
    schemaVersion: 1, revision: 3, rootId: null, minimumBaseRevision: 0, receipts: [], particles: [particle], connections: [] } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/budget-table.html?corner-actions&chat=managed&staging-quote")
  const input = page.getByRole("textbox", { name: "Message", exact: true })
  await input.fill("Tell me about")
  const frame = page.locator("[data-particle-frame]")
  const actions = page.getByRole("button", { name: "Actions for Workshop" })
  const add = page.getByRole("button", { name: "Add Workshop to chat" })
  const edit = page.getByRole("button", { name: "Edit Workshop", exact: true })
  const resize = page.getByRole("slider", { name: "Resize Workshop" })
  await page.mouse.move(0, 0)
  await expect(resize).toHaveCSS("opacity", "0")
  const handle = page.locator(".react-flow__node .react-flow__handle.source").first()
  await expect(handle).toHaveCSS("opacity", "0")
  await frame.hover()
  await expect(handle).toHaveCSS("opacity", "1")
  await page.mouse.move(0, 0)
  await expect(handle).toHaveCSS("opacity", "0")
  await frame.hover()
  await expect(resize).toHaveCSS("opacity", "1")
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(0)
  await expect(add).toBeVisible()
  const [card, menu, reference, pencil] = await Promise.all([frame, actions, add, edit].map(el => el.boundingBox()))
  expect(menu!.y + menu!.height).toBeLessThanOrEqual(card!.y)
  const cornerX = card!.x + card!.width
  expect(menu!.x + menu!.width / 2).toBeLessThan(cornerX)
  expect(reference!.x + reference!.width / 2).toBeGreaterThan(cornerX)
  expect(reference!.y + reference!.height / 2).toBeLessThan(card!.y)
  expect(pencil!.x).toBeGreaterThan(cornerX)
  expect(pencil!.y).toBeGreaterThan(card!.y)
  expect(pencil!.y).toBeGreaterThan(reference!.y)
  const editX = pencil!.x + pencil!.width / 2
  const editY = pencil!.y + pencil!.height / 2
  await page.mouse.move(cornerX - 12, editY)
  await page.mouse.move((cornerX + pencil!.x) / 2, editY, { steps: 8 })
  await expect(edit.locator("..")).toHaveCSS("pointer-events", "auto")
  await page.mouse.move(editX, editY, { steps: 8 })
  await page.mouse.click(editX, editY)
  const opened = page.getByLabel("Opened particle")
  await expect(opened).toHaveText(`${particle.id}:edit`)
  await actions.click()
  await expect(page.getByRole("menuitem", { name: /Edit details/ })).toBeVisible()
  await page.getByRole("menuitem", { name: "Share…" }).click()
  await expect(opened).toHaveText(`${particle.id}:share`)
  await add.click()
  await expect(input).toHaveValue("Tell me about @{Workshop} ")
  await expect(input).toBeFocused()
  await add.click()
  await expect(input).toHaveValue("Tell me about @{Workshop} ")
  await input.fill("Review")
  await page.getByRole("button", { name: "Select Planning group" }).focus()
  const group = page.getByRole("button", { name: "Add Planning group to chat" })
  await group.click()
  await expect(input).toHaveValue("Review Planning (@{Workshop}) ")
  await page.getByRole("button", { name: "Select Planning group" }).focus()
  await group.click()
  await expect(input).toHaveValue("Review Planning (@{Workshop}) ")
  let content: unknown
  await page.route("**/api/workspace-ai/chatkit", route => {
    content = route.request().postDataJSON().params.input.content
    return route.fulfill({ status: 503, body: "Fixture stopped after capturing the request" })
  })
  await input.press("Enter")
  await expect.poll(() => content).toContainEqual({ type: "input_tag", id: `particle:${particle.id}`, data: { revision: "3" } })
})

test("Table removal preserves the draft and composer menus while the canvas save is pending", async ({ page }) => {
  const workspaceId = "00000000-0000-4000-8000-000000000020"
  const id = "00000000-0000-4000-8000-000000000001"
  const particle = { id, workspaceId, title: "Table", type: "activity", revision: 3, status: "backlog",
    size: "medium", locked: false, positionMode: "manual", position: { x: 45, y: 90 },
    data: { template: "task", steps: [], widget: { kind: "data_view", viewId: id } },
    createdAt: "2026-11-29T00:00:00Z", updatedAt: "2026-11-29T00:00:00Z" }
  await page.route("**/__fixture/budget-table/board", route => route.fulfill({ json: { workspaceId,
    schemaVersion: 1, revision: 3, rootId: null, minimumBaseRevision: 0, receipts: [], particles: [particle], connections: [] } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route("**/__fixture/budget-table/commit", async route => {
    const { operations } = route.request().postDataJSON()
    await held
    await route.fulfill({ json: { ok: true, value: { replayed: false, inverse: [], graph: {
      workspaceId, schemaVersion: 1, revision: 4, rootId: null, minimumBaseRevision: 0, receipts: [],
      particles: [{ ...operations[0].particle, revision: 4 }], connections: [],
    } } } })
  })
  await page.goto("/budget-table.html?corner-actions&context-pickers&chat=managed&staging-quote")
  const editor = page.getByRole("textbox", { name: "Message", exact: true })
  const send = page.getByRole("button", { name: "Send message" })
  await editor.fill("Keep this draft")
  await expect(send).toBeEnabled()
  const remove = page.getByRole("menuitem", { name: "Remove from canvas" })
  await page.getByRole("heading", { name: "Table", exact: true }).click({ button: "right" })
  await expect(remove).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByLabel("Opened particle")).toBeEmpty()
  await page.getByRole("button", { name: "Actions for Table" }).click()
  const started = page.waitForRequest("**/__fixture/budget-table/commit")
  await remove.click()
  await started
  try {
    await expect(page.getByRole("heading", { name: "Table", exact: true })).toHaveCount(0)
    await expect(send).toBeDisabled()
    await page.getByRole("button", { name: "Add files and more", exact: true }).click()
    await expect(page.getByRole("menuitem", { name: "Attach a file" })).toBeVisible()
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Objectives", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Choose objective" })).toBeVisible()
    await page.keyboard.press("Escape")
    await editor.fill("Draft updated while saving")
  } finally { release() }
  await expect(send).toBeEnabled()
  await expect(editor).toHaveValue("Draft updated while saving")
})

test("particle and group resize grips scale with the canvas corner buttons", async ({ page }) => {
  const particle = { id: "00000000-0000-4000-8000-000000000001", workspaceId: "00000000-0000-4000-8000-000000000020",
    title: "Workshop", type: "activity", revision: 3, status: "backlog", size: "medium", locked: false, positionMode: "manual",
    createdAt: "2026-11-29T00:00:00Z", updatedAt: "2026-11-29T00:00:00Z", position: { x: 45, y: 90 }, data: { template: "task", steps: [] } }
  await page.route("**/__fixture/budget-table/board", route => route.fulfill({ json: { workspaceId: particle.workspaceId,
    schemaVersion: 1, revision: 3, rootId: null, minimumBaseRevision: 0, receipts: [], particles: [particle], connections: [] } }))
  await page.goto("/budget-table.html?corner-actions&resize-zoom")
  const resize = page.getByRole("slider", { name: "Resize Workshop" })
  await expect(resize).toHaveCount(1)
  const groupGrip = page.getByRole("button", { name: "Resize Planning group" })
  const canvas = page.getByRole("region", { name: "Workspace canvas" })
  const zoom = () => canvas.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const area = (await canvas.boundingBox())!
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  for (const delta of [-450, 900]) {
    await page.mouse.wheel(0, delta)
    await expect.poll(zoom)[delta < 0 ? "toBeGreaterThan" : "toBeLessThan"](delta < 0 ? 1.4 : 0.85)
    for (const handle of [resize, groupGrip]) {
      for (const [element, size] of [[handle, 44], [handle.locator("svg"), 28]] as const) {
        const { width, height, buttonScale } = await element.evaluate(el => {
          const button = el.closest(".react-flow")!.querySelector<HTMLElement>('[aria-label="Actions for Workshop"]')!
          const { width, height } = el.getBoundingClientRect()
          return { width, height, buttonScale: button.getBoundingClientRect().width / button.offsetWidth }
        })
        expect(width).toBeCloseTo(size * buttonScale, 1)
        expect(height).toBeCloseTo(size * buttonScale, 1)
      }
    }
  }
})
