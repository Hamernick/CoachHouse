"use client"

import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { formatDataViewValue } from "./data-view-cell"

export function WorkspaceDataViewPreview({ organizationId, viewId }: { organizationId: string; viewId: string }) {
  const { data, error } = useWorkspaceDataViewsController(organizationId, viewId, true)
  const view = data?.view

  if (!data || !view || !data.rows.length) {
    const message = error ? "Data unavailable." : !data ? "Loading saved view…" : !view ? "No source selected." : "No records match this view."
    return <p role="status" className="text-muted-foreground text-xs">{message}</p>
  }

  const columns = view.config.columns.map(key => data.columns.find(column => column.key === key))
    .filter(column => column !== undefined)

  return (
    <div
      role="region"
      aria-label={view.name}
      tabIndex={0}
      className="nodrag nopan nowheel max-w-full overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]"
    >
      <table aria-label={view.name} className="w-full text-xs">
        {data.total > data.rows.length && <caption className="caption-bottom bg-background px-2 py-1 text-left text-muted-foreground">
          {data.rows.length.toLocaleString()} of {data.total.toLocaleString()} records
        </caption>}
        <TableHeader className="bg-muted/50">
          <TableRow>{columns.map(column => <TableHead key={column.key} scope="col" className="h-auto px-2 py-1.5">{column.label}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {data.rows.map(row => (
            <TableRow key={row.id}>
              {columns.map(column => {
                const value = row.values[column.key]
                const display = view.source === "responses" && column.key === "submitted_at" && value != null
                  ? new Date(String(value)).toLocaleString()
                  : formatDataViewValue(value)
                return <TableCell key={column.key} title={display} className="max-w-48 truncate px-2 py-1.5 tabular-nums">{display}</TableCell>
              })}
            </TableRow>
          ))}
        </TableBody>
      </table>
    </div>
  )
}
