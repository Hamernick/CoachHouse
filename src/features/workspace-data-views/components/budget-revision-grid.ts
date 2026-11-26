import { runDataViewCommand } from "../source-actions"
import { dataViewPageSchema, type DataViewPage } from "../lib/schema"

type Scope = { organizationId: string; viewId: string; canvasId: string }

export async function readBudgetGridPage(scope: Scope) {
  const result = await runDataViewCommand({ ...scope, action: "read", budgetGrid: true, page: 0 })
  if (!result.ok) throw new Error(result.error)
  const page = dataViewPageSchema.safeParse(result.data)
  return page.success && page.data.view?.id === scope.viewId ? page.data : null
}

export async function writeBudgetGridCell(scope: Scope, revision: number, row: DataViewPage["rows"][number] | undefined,
  position: number, key: "category" | "amount", value: string) {
  const numeric = key === "amount"
  const result = await runDataViewCommand({
    ...scope, action: "write_budget_grid", requestId: crypto.randomUUID(), revision, mode: "cell",
    row: position, columnIndex: numeric ? 2 : 1, rowId: row?.id ?? null, rowRevision: row?.revision ?? null,
    type: numeric ? "number" : "text", value: numeric ? (value ? Number(value) : null) : value,
  })
  if (!result.ok) throw new Error(result.error)
}
