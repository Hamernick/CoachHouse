import { expect, test, type Locator } from "@playwright/test"
import type { ManagedBudgetTable } from "../../../src/features/workspace-ai/lib/managed-budget-table"
import type { ManagedBudgetTablePlacementInput } from "../../../src/features/workspace-ai/lib/managed-budget-table-placement"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"
import { budgetTableDatabase } from "./budget-table-database"

test("chat revisions keep the original budget through editing, placement and reload, while an explicit copy gets its own table", async ({ page }) => {
  test.skip(process.env.CH_BUDGET_TABLE_POSTGRES !== "1", "Requires disposable local PostgreSQL.")
  test.setTimeout(90_000)
  const database = await budgetTableDatabase()
  const title = "Workshop budget"
  const prompts = [
    "Create a workshop budget with space and supplies.",
    "Update space to 510 and supplies to 180.",
    "Revise supplies to 245 and add 60 for printing.",
    "Create a separate copy of this budget with supplies at 300.",
  ]
  const table = (space: string, supplies: string, printing?: string): ManagedBudgetTable => ({
    kind: "budget_table", title, rows: [{ category: "Space", amount: space }, { category: "Supplies", amount: supplies },
      ...(printing ? [{ category: "Printing", amount: printing }] : [])],
  })
  const output = [table("500.00", "125.00"), table("510.00", "180.00"), table("510.00", "245.00", "60.00"), table("510.00", "300.00", "60.00")]
  const turns: ResearchConversationTurn[] = []
  const placements: ManagedBudgetTablePlacementInput[] = []
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  try {
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort("blockedbyclient"))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 0, tariffVersion: "fixture-budget-revision", billingMode: "staging_allowance",
    } }))
    await page.route("**/__fixture/budget-table/board", route => route.fulfill({ json: database.graph() }))
    await page.route("**/__fixture/budget-table/read", async route => route.fulfill({ json: await database.runDataViewCommand(route.request().postDataJSON()) }))
    await page.route("**/__fixture/budget-table/place", async route => {
      const input: ManagedBudgetTablePlacementInput = route.request().postDataJSON()
      placements.push(input)
      return route.fulfill({ json: await database.placeManagedBudgetTable(input) })
    })
    await page.route("**/__fixture/conversation", route => {
      const { rootId } = route.request().postDataJSON()
      const entries = turns.slice(-1)
      return route.fulfill({ json: rootId ? { entries, turns: turns.filter(turn => turn.rootId === rootId) } : { entries } })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request(), { type, params } = request.postDataJSON()
      const index = turns.length, id = request.headers()["x-chat-run"]
      const rootId = turns[0]?.id ?? id
      expect(type).toBe(index === 0 ? "threads.create" : "threads.add_user_message")
      expect(params.thread_id).toBe(index === 0 ? undefined : rootId)
      expect(params.input.content).toEqual([{ type: "input_text", text: prompts[index] }])
      const revision = index === 1 || index === 2
      const saved = revision ? { kind: "budget_table_revision", sourceRunId: rootId, previousRunId: turns[index - 1].id, table: output[index] } : output[index]
      const summary = JSON.stringify(saved)
      if (!revision) database.recordDraft(id, output[index])
      turns.push({ id, rootId, turn: index + 1, createdAt: new Date().toISOString(), title, prompt: prompts[index],
        summary, applied: false, unavailable: false, responseKind: "answer", status: "succeeded" })
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({
        type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: summary }] },
      })}\n\n` })
    })

    await page.goto("/budget-table.html?chat=managed&staging-quote")
    const chat = page.getByRole("list", { name: "Conversation", exact: true })
    const canvas = page.getByRole("region", { name: "Workspace canvas" })
    const editor = page.getByRole("textbox", { name: "Message", exact: true })
    const grids = chat.getByRole("table", { name: title, exact: true })
    const placed = canvas.getByRole("table", { name: title, exact: true })
    const amount = (grid: Locator, row: number) => grid.getByRole("textbox", { name: `Amount (USD), row ${row}`, exact: true })
    async function send(index: number) {
      await editor.fill(prompts[index])
      await editor.press("Enter")
      await expect(chat.locator(':scope > [role="listitem"]')).toHaveCount(index + 1)
    }
    const counts = () => database.sql("select (select count(*) from public.organization_data_tables), (select count(*) from public.organization_data_views)")
    await send(0)
    await amount(grids, 1).fill("475.00")
    await amount(grids, 1).press("Enter")
    await send(1)
    await expect(grids).toHaveCount(1)
    await expect(amount(grids, 1)).toHaveValue("475.00")
    await expect(amount(grids, 2)).toHaveValue("180.00")
    expect(counts()).toBe("0|0")
    await page.reload()
    await expect(grids).toHaveCount(1)
    await expect(amount(grids, 1)).toHaveValue("475.00")
    await expect(amount(grids, 2)).toHaveValue("180.00")
    await chat.getByRole("button", { name: "Add to canvas", exact: true }).click()
    await expect(placed).toHaveCount(1)
    await expect(placed.getByRole("row").filter({ hasText: "Space" })).toContainText("$475.00")
    await expect(placed.getByRole("row").filter({ hasText: "Supplies" })).toContainText("$180.00")
    expect(placements.map(p => p.runId)).toEqual([turns[0].id])
    const openSheet = chat.getByRole("button", { name: "Open sheet", exact: true })
    await openSheet.click()
    const sheet = canvas.getByRole("dialog", { name: title })
    await expect.poll(() => sheet.boundingBox()).toEqual(await canvas.boundingBox())
    await sheet.press("Escape")
    await expect(openSheet).toBeFocused()
    await openSheet.click()
    await page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "Recents" }).click()
    await expect(sheet).toHaveCount(0)
    const originalParticle = database.graph().particles[0]
    const originalIdentity = database.sql("select id,table_id from public.organization_data_views")

    await send(2)
    await expect(grids).toHaveCount(1)
    const apply = chat.getByRole("button", { name: "Apply revision", exact: true })
    await expect(apply).toBeEnabled()
    await expect(placed.getByRole("row").filter({ hasText: "Supplies" })).toContainText("$180.00")
    expect(database.sql("select count(*) from public.organization_data_rows")).toBe("2")
    await apply.click()
    await expect(placed.getByRole("row").filter({ hasText: "Supplies" })).toContainText("$245.00")
    await expect(placed.getByRole("row").filter({ hasText: "Printing" })).toContainText("$60.00")
    await expect(placed.getByRole("row").filter({ hasText: "Space" })).toContainText("$475.00")
    await expect(apply.and(page.locator(":enabled"))).toHaveCount(0)
    expect(counts()).toBe("1|1")
    expect(database.sql("select id,table_id from public.organization_data_views")).toBe(originalIdentity)
    expect(database.graph().particles).toEqual([originalParticle])
    await page.reload()
    await expect(grids).toHaveCount(1)
    await expect(amount(grids, 1)).toHaveValue("475")
    await expect(amount(grids, 2)).toHaveValue("245")
    await expect(amount(grids, 3)).toHaveValue("60")
    expect(database.sql("select grid_position, values->>'category', values->>'amount' from public.organization_data_rows order by grid_position")).toBe("1|Space|475\n2|Supplies|245\n3|Printing|60")

    // Deliberately give the copy the same title so only its source identity can distinguish it.
    await send(3)
    await expect(grids).toHaveCount(2)
    await expect(amount(grids.first(), 2)).toHaveValue("245")
    await expect(amount(grids.last(), 2)).toHaveValue("300.00")
    expect(counts()).toBe("1|1")
    await chat.getByRole("button", { name: "Add to canvas", exact: true }).click()
    await expect(placed).toHaveCount(2)
    expect(placements.map(p => p.runId)).toEqual([turns[0].id, turns[3].id])
    expect(counts()).toBe("2|2")
    expect(database.graph().particles).toContainEqual(originalParticle)
    expect(database.sql("select count(*) from public.organization_data_rows")).toBe("6")
    expect(database.sql("select string_agg(values->>'amount',',' order by (values->>'amount')::numeric) from public.organization_data_rows where values->>'category'='Supplies'")).toBe("245,300")
    expect(turns).toHaveLength(4)
    expect(errors).toEqual([])
  } finally {
    database.close()
  }
})
