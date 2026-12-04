import { test, expect } from "@playwright/test"
import type { DataViewCommand } from "../../../src/features/workspace-data-views/lib/schema"
import { zipSync, strToU8 } from "fflate"
import { budgetTableDatabase } from "./budget-table-database"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"

function exampleWorkbook() {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  const sheet = (title: string, value: string) => `<worksheet xmlns="${ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${title}</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${value}</t></is></c></row></sheetData></worksheet>`
  return Buffer.from(zipSync(Object.fromEntries(Object.entries({
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${ns}" xmlns:r="${relationships}"><sheets><sheet name="Donors" sheetId="1" r:id="rId1"/><sheet name="Programs" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1,2].map(i => `<Relationship Id="rId${i}" Type="${relationships}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}</Relationships>`,
    "xl/worksheets/sheet1.xml": sheet("Donor ID", "00072"),
    "xl/worksheets/sheet2.xml": sheet("Program", "Food pantry"),
  }).map(([key,value]) => [key, strToU8(value)]))))
}

test("chat, CSV, and workbook tabs reopen canonical edits in the native sheet", async ({ browser, baseURL }) => {
  test.skip(process.env.CH_BUDGET_TABLE_POSTGRES !== "1", "Requires disposable local PostgreSQL.")
  test.setTimeout(120000)
  const db = await budgetTableDatabase()
  const runId = "10000000-0000-4000-8000-000000000321"
  const labels = Array.from({ length: 24 }, (_, index) => "Field " + (index + 1))
  const turn: ResearchConversationTurn = {
    id: runId, rootId: runId, title: "Volunteer roster", prompt: "Show the volunteer roster", status: "succeeded", responseKind: "answer",
    summary: ["### Volunteer roster", labels.join("|"), labels.map(() => "---").join("|"), labels.map((_, i) => "0" + (i + 1)).join("|")].join("\n"),
    turn: 1, createdAt: new Date().toISOString(), applied: false, unavailable: false,
  }
  db.recordDraft(runId, turn.summary)
  const imports: Extract<DataViewCommand, { action: "import_workbook" }>[] = []
  async function open() {
    const context = await browser.newContext({ baseURL })
    await context.route("**/__fixture/budget-table/board", route => route.fulfill({ json: db.graph() }))
    await context.route("**/__fixture/budget-table/read", async route => {
      const command: DataViewCommand = route.request().postDataJSON()
      if (command.action === "import_workbook") imports.push(command)
      await route.fulfill({ json: await db.runDataViewCommand(command) })
    })
    await context.route("**/__fixture/budget-table/place", async route => route.fulfill({ json: await db.placeManagedBudgetTable(route.request().postDataJSON()) }))
    await context.route("**/__fixture/quote", route => route.fulfill({ json: { billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "fixture" } }))
    await context.route("**/__fixture/conversation", route => route.fulfill({ json: {
      entries: [turn], ...(route.request().postDataJSON().rootId ? { turns: [turn] } : {}),
    } }))
    const page = await context.newPage()
    await page.goto("/budget-table.html?chat=managed&staging-quote")
    await page.getByRole("button", { name: "Volunteer roster", exact: true }).click()
    return page
  }
  try {
    const page = await open()
    const chat = page.getByRole("list", { name: "Conversation", exact: true })
    await chat.getByRole("textbox", { name: "Field 24, row 1", exact: true }).fill("0072")
    const actions = chat.getByRole("group", { name: "Response actions" })
    await expect(actions.getByRole("button", { name: "Copy response" })).toBeVisible()
    const add = actions.getByRole("button", { name: "Add to workspace", exact: true })
    await add.hover()
    await expect(page.getByRole("tooltip", { name: "Add to workspace", exact: true })).toBeVisible()
    await add.focus()
    await add.press("Enter")
    const confirmation = page.getByRole("dialog", { name: "Add to workspace" })
    await confirmation.getByRole("button", { name: "Cancel" }).click()
    await expect(add).toBeFocused()
    await add.press("Enter")
    await confirmation.getByRole("button", { name: "Save to workspace", exact: true }).click()
    await expect(actions.getByRole("button", { name: "Added to workspace" })).toBeDisabled()
    await actions.getByRole("button", { name: "Open sheet", exact: true }).click()
    const dialog = page.getByRole("dialog")
    const canvas = page.getByRole("region", { name: "Workspace canvas" })
    for (const width of [1100, 960]) {
      await page.setViewportSize({ width, height: 950 })
      await expect.poll(() => dialog.boundingBox()).toEqual(await canvas.boundingBox())
      await expect(page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "Recents" })).toBeVisible()
    }
    const field = dialog.getByRole("textbox", { name: "Field 24, row 1", exact: true })
    await expect(field).toHaveValue("0072")
    await field.fill("0081"); await field.press("Enter")
    await expect.poll(() => db.sql("select values->>'column_24' from public.organization_data_rows")).toBe("0081")
    await page.context().close()
    const fresh = await open()
    await expect(fresh.getByRole("list", { name: "Conversation" }).getByRole("textbox", { name: "Field 24, row 1" })).toHaveValue("0081")
    await expect(fresh.getByRole("region", { name: "Workspace canvas" }).getByRole("cell", { name: "0081", exact: true })).toHaveCount(1)
    const input = fresh.locator('[data-managed-composer] input[type=file]')
    for (const excel of [false, true]) {
      const name = excel ? "Roster.xlsx" : "Contacts.csv"
      if (excel) await input.setInputFiles({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: exampleWorkbook() })
      else {
        const transfer = await fresh.evaluateHandle(() => {
          const payload = new DataTransfer()
          payload.items.add(new File(['ID,Notes\r\n001,"Line 1\nLine 2"'], "Contacts.csv", { type: "text/csv" }))
          return payload
        })
        await fresh.locator("[data-managed-composer]").dispatchEvent("drop", { dataTransfer: transfer })
        await expect(fresh.getByRole("button", { name: "Ask about file" })).toBeVisible()
        await transfer.dispose()
      }
      await fresh.getByRole("button", { name: "Open as sheet", exact: true }).click()
      const editor = fresh.getByRole("dialog")
      await expect(editor.getByRole("textbox", { name: "View name" })).toHaveValue(excel ? "Roster" : "Contacts")
      expect(db.sql("select count(*) from public.organization_data_tables")).toBe(excel ? "2" : "1")
      await editor.getByRole("checkbox").check()
      await editor.getByRole("button", { name: "Create saved view" }).click()
      const cell = editor.getByRole("textbox", { name: excel ? "Donor ID, row 1" : "ID, row 1", exact: true })
      await expect(cell).toHaveValue(excel ? "00072" : "001")
      await editor.getByRole("button", { name: "Add to canvas" }).click()
      await expect(editor.getByRole("button", { name: "Added to canvas" })).toBeDisabled()
      if (excel) {
        await editor.getByRole("navigation", { name: "Workbook sheets" }).getByRole("button", { name: "Programs" }).click()
        const program = editor.getByRole("textbox", { name: "Program, row 1" })
        await expect(program).toHaveValue("Food pantry")
        await program.fill("Community pantry"); await program.press("Enter")
        await expect.poll(() => db.sql("select count(*) from public.organization_data_rows where values->>'column_1'='Community pantry'")).toBe("1")
      } else await expect(editor.getByRole("textbox", { name: "Notes, row 1" })).toHaveValue("Line 1\nLine 2")
      await editor.getByRole("button", { name: "Close", exact: true }).click()
    }
    expect(imports).toHaveLength(1)
    expect(await db.runDataViewCommand(imports[0])).toMatchObject({ ok: true })
    const invalid = { ...imports[0], viewId: crypto.randomUUID(), requestId: crypto.randomUUID(),
      sheets: [imports[0].sheets[0], { ...imports[0].sheets[1], rows: [{ undeclared: "invalid" }] }] }
    expect(await db.runDataViewCommand(invalid)).toMatchObject({ ok: false })
    expect(db.graph().particles).toHaveLength(3)
    expect(db.sql("select count(*) from public.organization_data_tables")).toBe("4")
    expect(db.sql("select values->>'column_2' from public.organization_data_rows where values->>'column_1'='001'")).toBe("Line 1\nLine 2")
    await fresh.context().close()
  } finally { db.close() }
})
