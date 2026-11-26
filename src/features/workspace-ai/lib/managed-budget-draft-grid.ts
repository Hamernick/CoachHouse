import { inferBudgetBlankType } from "@/features/workspace-data-views/client"
import { defaultBudgetColumns, validBudgetCell, type EditableBudgetDraft } from "./managed-budget-table-placement"

type BlankEdit = { label: string } | { rowIndex: number; value: string }

export function editBlankBudgetSlot(draft: EditableBudgetDraft, columnIndex: number, edit: BlankEdit): EditableBudgetDraft | null {
  if (!Number.isInteger(columnIndex) || columnIndex < 0 || columnIndex >= 12) return null
  if ("rowIndex" in edit && (!Number.isInteger(edit.rowIndex) || edit.rowIndex < 0 || edit.rowIndex >= 500)) return null
  const label = "label" in edit ? edit.label.trim() : null
  if (label !== null && (!label || label.length > 80)) return null
  if ("value" in edit && edit.value === "") return draft

  const columns = [...(draft.columns ?? defaultBudgetColumns)]
  for (let slot = columns.length; slot <= columnIndex; slot++) {
    let ordinal = slot - 1
    while (columns.some(column => column.key === `column_${ordinal}`)) ordinal++
    const type = slot === columnIndex && "value" in edit ? inferBudgetBlankType(edit.value) : "text"
    columns.push({ key: `column_${ordinal}`, label: `Column ${String.fromCharCode(65 + slot)}`, type })
  }
  const column = columns[columnIndex]
  if ("label" in edit) {
    columns[columnIndex] = { ...column, label: edit.label.trim() }
    return { ...draft, columns }
  }
  if (edit.value.length > 4000 || !validBudgetCell(edit.value, column.type)) return null
  const rows = [...draft.rows]
  while (rows.length <= edit.rowIndex) rows.push({})
  rows[edit.rowIndex] = { ...rows[edit.rowIndex], [column.key]: edit.value }
  return { ...draft, columns, rows }
}
