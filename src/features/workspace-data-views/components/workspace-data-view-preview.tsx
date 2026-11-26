"use client"

import { TableRow } from "@/components/ui/table"
import { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { BudgetSheet, budgetFrame } from "./budget-sheet"
import { PreviewTable, PreviewTableCell } from "./preview-table"
import { formatDataViewValue } from "./data-view-cell"

export function WorkspaceDataViewPreview({ organizationId, viewId }: { organizationId: string; viewId: string }) {
  const { data, error } = useWorkspaceDataViewsController(organizationId, viewId)
  const view = data?.view

  if (!data || !view || !data.rows.length) {
    const message = error ? "Data unavailable." : !data ? "Loading saved view…" : !view ? "No source selected." : "No records match this view."
    return <p role="status" className="text-muted-foreground text-xs">{message}</p>
  }

  const columns = view.config.columns.map(key => data.columns.find(column => column.key === key))
    .filter(column => column !== undefined)

  if (view.source === "table" && columns.length === 2 && columns[0].key === "category" &&
      columns[1].key === "amount" && columns[1].type === "number" && columns[1].label === "Amount (USD)") {
    return <div role="region" aria-label={view.name} tabIndex={0} className={budgetFrame}>
      <BudgetSheet title={view.name} rows={data.rows.map(row => ({ id: row.id,
        category: String(row.values.category ?? ""), amount: String(row.values.amount ?? "") }))} />
      {data.total > data.rows.length && <p className="px-2 py-1 text-xs text-muted-foreground">{data.rows.length} of {data.total} records</p>}
    </div>
  }
  return (
    <PreviewTable title={view.name} columns={columns} focusable
      caption={data.total > data.rows.length ? `${data.rows.length.toLocaleString()} of ${data.total.toLocaleString()} records` : undefined}>
      {data.rows.map(row => (
        <TableRow key={row.id}>
          {columns.map(column => {
            const value = row.values[column.key]
            const display = view.source === "responses" && column.key === "submitted_at" && value != null
              ? new Date(String(value)).toLocaleString()
              : formatDataViewValue(value)
            return <PreviewTableCell key={column.key} title={display}>{display}</PreviewTableCell>
          })}
        </TableRow>
      ))}
    </PreviewTable>
  )
}
