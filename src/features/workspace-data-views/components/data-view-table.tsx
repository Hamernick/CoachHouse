"use client"

import type { ReactNode } from "react"
import { BudgetSheet, budgetFrame } from "./budget-sheet"
import ChevronLeft from "lucide-react/dist/esm/icons/chevron-left"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import type { DataColumn, DataViewPage } from "../lib/schema"

type ViewRow = DataViewPage["rows"][number]
const pageSize = 25

export function DataViewTable({ fillWindow = false, data, view, loading, blocked, onPageChange, renderCell }: {
  fillWindow?: boolean
  data: DataViewPage
  view: NonNullable<DataViewPage["view"]>
  loading: boolean
  blocked: boolean
  onPageChange: (page: number) => void
  renderCell: (row: ViewRow, column: DataColumn) => ReactNode
}) {
  const byKey = new Map(data.columns.map(column => [column.key, column]))
  const columns = view.config.columns.flatMap(key => byKey.get(key) ?? [])
  const pageCount = Math.min(401, Math.ceil(data.total / pageSize))
  const nextPage = data.page + 1 < pageCount
  return <>
    <div className={fillWindow ? "flex min-h-0 flex-1 flex-col" : budgetFrame}>
      <BudgetSheet title={view.name} busy={loading} sort={view.config.sort} fillWindow={fillWindow}
        columns={columns.map(c => ({ ...c, type: c.type === "number" ? "number" : "text" }))}
        rows={data.rows.map(row => Object.fromEntries(columns.map(c => [c.key, String(row.values[c.key] ?? "")])))}
        maxColumns={columns.length} maxRows={data.rows.length} rowIds={data.rows.map(row => row.id)} rowOffset={data.page * pageSize}
        renderCell={(_row, key, index) => renderCell(data.rows[index], byKey.get(key)!)} />
      {!data.rows.length && <p role="status" className="p-2 text-sm text-muted-foreground">
        {data.total === 0 ? "No matching records." : "No records on this page."}
      </p>}
    </div>
      {(data.page > 0 || nextPage) && <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-muted-foreground text-sm tabular-nums">
          Page {data.page + 1} of {Math.max(data.page + 1, pageCount)}
        </span>
        <Button type="button" size="md" color="secondary" variant="outline" uniform aria-label="Previous page"
          className="size-9 [@media(pointer:coarse)]:size-11" disabled={blocked || data.page === 0} onClick={() => onPageChange(data.page - 1)}><ChevronLeft aria-hidden /></Button>
        <Button type="button" size="md" color="secondary" variant="outline" uniform aria-label="Next page"
          className="size-9 [@media(pointer:coarse)]:size-11" disabled={blocked || !nextPage} onClick={() => onPageChange(data.page + 1)}><ChevronRight aria-hidden /></Button>
      </div>}
    </>
}
