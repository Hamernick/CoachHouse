import { expect, test } from "@playwright/test"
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
      await cell.fill(amount)
      return card
    }

    const firstCard = await enterAndEdit(first, "425.75")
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
    expect(boardReads).toBe(readsBeforeAdd)
    await expect(firstCard.getByRole("columnheader", { name: "Amount (USD)" })).toHaveCSS("text-align", "right")
    await expect(firstCard.getByRole("rowheader", { name: "1" })).toBeVisible()
    await expect(firstCard.getByRole("table")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
    const headerStyle = (el: HTMLElement) => {
      const css = getComputedStyle(el)
      return [css.fontSize, css.paddingBlock, css.paddingInline, css.height, css.textAlign]
    }
    expect(await firstCard.getByRole("columnheader").first().evaluate(headerStyle)).toEqual(
      await nativeTable(first).getByRole("columnheader").first().evaluate(headerStyle))
    expect(placements).toHaveLength(1)
    expect(placements[0]).toMatchObject({ runId: entries[0].id, audienceConfirmed: true, positionMode: "managed", draft: {
      rows: [{ category: "Supplies", amount: "425.75" }, { category: "Venue", amount: "125.00" }],
    } })
    const supplies = firstCard.getByRole("row").filter({ has: page.locator('input[value="Supplies"]') })
    const savedAmount = supplies.getByRole("textbox", { name: /Amount/ })
    await savedAmount.fill("480.25")
    await savedAmount.press("Enter")
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Supplies" })).toContainText("480.25")
    await page.evaluate(() => {
      for (const key of Object.keys(sessionStorage)) if (key.includes("ch:budget-table")) sessionStorage.removeItem(key)
    })
    await page.reload()
    await expect(savedAmount).toHaveValue("480.25")
    await expect(supplies).toContainText("$480.25")
    await expect(nativeTable(first).getByRole("row").filter({ hasText: "Supplies" })).toContainText("480.25")

    await page.getByRole("button", { name: "New chat", exact: true }).click()
    const secondCard = await enterAndEdit(second, "232.19")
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
      rows: [{ category: "Printing", amount: "232.19" }, { category: "Transport", amount: "150.00" }],
    } })
    expect(drag.position.x).toBeCloseTo(drop.x, 0)
    expect(drag.position.y).toBeCloseTo(drop.y, 0)
    await page.reload()
    await expect(nativeTable(second).getByRole("row").filter({ hasText: "Printing" })).toContainText("232.19")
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
    expect(database.sql("select command->>'action', count(*) from public.organization_data_view_receipts group by 1 order by 1")).toBe("create_view|2\nedit_cell|1")
    expect(database.sql("select count(*) from public.organization_data_rows")).toBe("4")
    expect(database.sql("select values->>'amount' from public.organization_data_rows where values->>'category'='Printing'")).toBe("232.19")
    expect(database.sql("select values->>'amount' from public.organization_data_rows where values->>'category'='Supplies'")).toBe("480.25")
    await expect(nativeTable(second)).toHaveCount(1)
    await expect(nativeTable(first)).toHaveCount(1)
    expect(issues).toEqual([])
  } finally {
    database.close()
  }
})
