"use client"

import { useEffect, useRef, useState } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import type { RegisterWorkspaceSpreadsheetDrop } from "@/lib/workspace/spreadsheet-file"

import { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { budgetGridPageRows } from "../lib/budget-grid-page"
import { useBudgetSheetLayout } from "../hooks/use-budget-sheet-layout"
import { BudgetSheet, budgetFrame } from "./budget-sheet"
import { SavedSheetDialog } from "./saved-sheet-dialog"
import { WorkspaceDataViewEmpty } from "./workspace-data-view-empty"


function SheetPreviewLoading() {
  return <div role="status" className="flex h-full w-full flex-col items-center justify-center gap-2 overflow-hidden px-2 py-1.5 text-center">
    <div aria-hidden="true" className="w-24 max-w-full overflow-hidden rounded-md border border-border bg-card">
      <div className="grid h-2.5 grid-cols-[1fr_2fr_1.5fr] divide-x divide-border border-b bg-muted">
        <span /><span /><span />
      </div>
      <div className="grid grid-cols-[1fr_2fr_1.5fr] gap-px bg-border">
        {["w-2/3", "w-4/5", "w-1/2", "w-1/2", "w-3/5", "w-3/4"].map((width, index) => (
          <div key={index} className="flex h-3 items-center bg-card px-1">
            <Skeleton className={`h-1 rounded-sm bg-muted-foreground/25 motion-reduce:animate-none ${width}`} />
          </div>
        ))}
      </div>
    </div>
    <span className="text-xs leading-4 text-muted-foreground">Loading sheet…</span>
  </div>
}

export function WorkspaceDataViewPreview({ organizationId, viewId, editable = false, registerFileDrop }: {
  organizationId: string
  viewId: string
  editable?: boolean
  registerFileDrop?: RegisterWorkspaceSpreadsheetDrop
}) {
  const { data, error, canvasId } = useWorkspaceDataViewsController(organizationId, viewId, false, {})
  const view = data?.view
  const [layout] = useBudgetSheetLayout(organizationId, viewId)
  const [reviewFile, setReviewFile] = useState<File>()
  const table = useRef<HTMLDivElement>(null)
  const canAddSource = Boolean(editable && data?.canEdit && !error)
  useEffect(() => {
    if (!reviewFile || !view) return
    table.current?.focus({ preventScroll: true })
    setReviewFile(undefined)
  }, [view, reviewFile])

  const review = reviewFile && editable && !view && <SavedSheetDialog organizationId={organizationId} viewId={viewId} canvasId={canvasId}
    file={reviewFile} creating title="Import table source" onClose={() => setReviewFile(undefined)} />
  if (!data && !error) return <><SheetPreviewLoading />{review}</>

  if (data && !view && !error) {
    return <>
      <WorkspaceDataViewEmpty organizationId={organizationId} editable={canAddSource} reviewing={Boolean(reviewFile)}
        registerFileDrop={registerFileDrop} onFile={setReviewFile} />
      {review}
    </>
  }
  if (!data || !view || (!data.rows.length && view.source !== "table")) {
    const message = error ? "Data unavailable." : "No records match this view."
    return <><p role="status" className="text-muted-foreground text-xs">{message}</p>{review}</>
  }

  const columns = view.config.columns.map(key => data.columns.find(column => column.key === key))
    .filter(column => column !== undefined)

  const records = budgetGridPageRows(data)
  const rows = records.map(row => Object.fromEntries(columns.map(column => {
    const value = row?.values[column.key]
    const display = view.source === "responses" && column.key === "submitted_at" && value != null
      ? new Date(String(value)).toLocaleString() : value == null ? "" : String(value)
    return [column.key, display]
  })))
  return <div ref={table} role="region" aria-label={view.name} tabIndex={0} className={`${budgetFrame} motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200`}>
    <BudgetSheet title={view.name} layout={layout} rows={rows} rowIds={records.map(row => row?.id)}
      columns={columns.map(column => ({ ...column, type: column.type === "number" ? "number" : "text" }))}
      sort={data.gridExtent === undefined ? view.config.sort : undefined} />
    {data.total > data.rows.length && <p className="px-2 py-1 text-xs text-muted-foreground">{data.rows.length} of {data.total} records</p>}
  </div>
}
