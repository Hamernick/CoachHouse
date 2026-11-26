import { z } from "zod"
import { budgetColumnAddress, type BudgetSheetLayout } from "@/features/workspace-data-views/client"
import type { ChatWorksheet } from "./managed-chat-worksheet"

const cells = z.record(z.string(), z.string())
const column = z.strictObject({ key: z.string(), label: z.string() })
const formats = z.strictObject({
  bold: z.boolean(), align: z.enum(["left", "center", "right"]), number: z.enum(["plain", "currency", "percent"]),
  overflow: z.enum(["wrap", "clip", "overflow"]),
}).partial()
const layout = z.strictObject({
  widths: z.record(z.string(), z.number().min(72).max(640)), overflow: z.enum(["wrap", "clip", "overflow"]),
  cells: z.record(z.string(), formats).optional(),
})
export const worksheetOverridesSchema = z.strictObject({
  labels: cells, baseEdits: z.record(z.string(), cells), addedColumns: z.array(column), addedRows: z.array(cells),
  layout, layoutColumns: z.array(z.string()),
})
export type WorksheetOverrides = z.infer<typeof worksheetOverridesSchema>
export const emptyOverrides: WorksheetOverrides = {
  labels: {}, baseEdits: {}, addedColumns: [], addedRows: [], layout: { widths: {}, overflow: "wrap" }, layoutColumns: [],
}

export function worksheetView(sheet: ChatWorksheet, edits: WorksheetOverrides) {
  const columns = [...sheet.columns, ...edits.addedColumns].map(column => ({ ...column, label: edits.labels[column.key] ?? column.label }))
  const rows = sheet.rows.map((row, i) => ({ ...row, ...edits.baseEdits[i] })).concat(edits.addedRows)
  return { columns, rows }
}

// Align per-cell formats with the same fields when a generated revision inserts columns.
export function worksheetLayout(edits: WorksheetOverrides, keys: string[]): BudgetSheetLayout {
  const previous = edits.layoutColumns
  if (!previous.length || (keys.length === previous.length && keys.every((key, i) => key === previous[i]))) return edits.layout
  const index = new Map(keys.map((key, i) => [key, i]))
  const cells: NonNullable<BudgetSheetLayout["cells"]> = {}
  for (const [address, style] of Object.entries(edits.layout.cells ?? {})) {
    const parts = /^([A-Z]+)([1-9]\d*)$/.exec(address)
    if (!parts) continue
    const old = [...parts[1]].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0) - 1
    const next = old < previous.length ? index.get(previous[old]) : old
    if (next === undefined) continue
    cells[budgetColumnAddress(next) + parts[2]] = style
  }
  return { ...edits.layout, cells }
}
