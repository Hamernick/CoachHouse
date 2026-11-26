"use client"

import { TableRow } from "@/components/ui/table"
import { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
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
