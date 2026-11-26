"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { useBudgetSheetLayout } from "../hooks/use-budget-sheet-layout"
import { budgetGridPageRows } from "../lib/budget-grid-page"
import { inferBudgetBlankType } from "../lib/budget-blank-value"
import { parseDataCell } from "../lib/import"
import type { DataColumn, DataViewPage } from "../lib/schema"
import { BudgetSheet, budgetCellDisplay } from "./budget-sheet"
import { BudgetCellInput } from "./budget-cell-input"

type SheetColumn = DataColumn & { type: "text" | "number" }
export function isBudgetView(data: DataViewPage) {
  return data.view?.source === "table" &&
    data.columns.some(c => c.key === "category" && c.type === "text") &&
    data.columns.some(c => c.key === "amount" && c.type === "number") && budgetViewColumns(data).length > 0
}

export function budgetViewColumns(data: DataViewPage): SheetColumn[] {
  if (data.view?.source !== "table") return []
  const visible = data.view.config.columns.map(key => data.columns.find(c => c.key === key))
  return visible.every((c): c is SheetColumn => c?.type === "text" || c?.type === "number") ? visible : []
}

function SavedCell({ column, index, value, revision, pending, save }: {
  column: SheetColumn; index: number; value: string; revision: string; pending: boolean
  save: (value: string, revision: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<{ value: string; revision: string } | null>(null)
  const [error, setError] = useState("")
  async function commit() {
    if (!draft || pending) return
    if (draft.value === value) { setDraft(null); return }
    try {
      parseDataCell(column, draft.value)
      if (await save(draft.value, draft.revision)) setDraft(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not confirm this edit.") }
  }
  return <><BudgetCellInput aria-label={column.label + ", row " + (index + 1)} value={draft?.value ?? value}
    currency={column.key === "amount"} inputMode={column.type === "number" ? "decimal" : "text"}
    readOnly={pending} maxLength={4000} aria-invalid={Boolean(error)}
    onChange={event => { setError(""); setDraft({ value: event.target.value, revision: draft?.revision ?? revision }) }}
    onBlur={() => void commit()} onKeyDown={event => {
      if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === "Escape") { event.preventDefault(); setDraft(null); setError("") }
    }} />
    {error && <span role="alert">{error}</span>}
    {draft && draft.revision !== revision && draft.value !== value && <span role="status">This row changed. Press Escape to use its saved value.</span>}
  </>
}

export function NativeBudgetSheet({ organizationId, viewId, canvasId: suppliedCanvas, editable, blocked = false, controller }: {
  organizationId: string; viewId: string; canvasId?: string; editable: boolean; blocked?: boolean
  controller: ReturnType<typeof useWorkspaceDataViewsController>
}) {
  const { data, mutate, pending, uncertain, setError, page, setPage } = controller
  const canvasId = suppliedCanvas ?? controller.canvasId
  const [layout, setLayout] = useBudgetSheetLayout(organizationId, viewId)
  useEffect(() => {
    if (!uncertain || !("viewId" in uncertain) || uncertain.viewId !== viewId || uncertain.organizationId !== organizationId) return
    const replay = () => { void mutate(uncertain) }
    const timer = window.setTimeout(replay, 1200)
    window.addEventListener("online", replay)
    return () => { window.clearTimeout(timer); window.removeEventListener("online", replay) }
  }, [mutate, uncertain, organizationId, viewId])
  const view = data?.view
  if (!data || !view) return null
  const columns = budgetViewColumns(data)
  const offset = data.page * 25
  const extent = data.gridExtent
  const grid = extent !== undefined
  const sortedRows = budgetGridPageRows(data)
  const rows = sortedRows.map(row => row ? Object.fromEntries([
    ...columns.map(c => [c.key, String(row.values[c.key] ?? "")]), ["id", row.id],
  ]) : {})
  const busy = pending || blocked || Boolean(uncertain) || data.page !== page
  const writable = editable && data.canEdit
  const base = { organizationId, viewId }
  const totalPages = grid && writable ? Math.min(20, Math.max(1, Math.ceil((extent + 2) / 25))) : Math.ceil((extent ?? data.total) / 25)
  function rename(key: string, label: string, type: SheetColumn["type"]) {
    if (!writable || busy || !view) return
    void mutate({ ...base, action: "edit_table_column", ...(canvasId ? { canvasId } : {}),
      mode: "rename", revision: view.revision, column: key, label, type, requestId: crypto.randomUUID() })
  }
  async function saveCell(index: number, key: string, value: string, revision?: string) {
    const row = sortedRows[index], column = columns.find(c => c.key === key)
    if (!writable || busy || !row || !column?.writable) return false
    try {
      const next = parseDataCell(column, value)
      if (next === (row.values[key] ?? null)) return true
      if (grid && typeof next !== "boolean") return await mutate({ ...base, action: "write_budget_grid", ...(canvasId ? { canvasId } : {}),
        requestId: crypto.randomUUID(), revision: view!.revision, mode: "cell", row: offset + index + 1,
        columnIndex: columns.indexOf(column) + 1, type: column.type, rowId: row.id, rowRevision: revision ?? row.revision, value: next })
      return await mutate({ ...base, action: "edit_cell", ...(canvasId ? { canvasId } : {}), requestId: crypto.randomUUID(), column: key,
        rowId: row.id, revision: revision ?? row.revision, value: next })
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to edit this cell."); return false }
  }
  async function commitBlank(rowIndex: number | null, colIndex: number, input: string) {
    if (!input.trim()) return true
    if (!grid || !view || !writable || busy || colIndex < 0 || colIndex >= 12) return false
    const column = columns[colIndex], row = rowIndex === null ? undefined : sortedRows[rowIndex]
    if (rowIndex !== null && column && !column.writable) return false
    const type = rowIndex === null ? "text" : column?.type ?? inferBudgetBlankType(input)
    const value = type === "number" ? Number(input) : input
    if (typeof value === "number" && !Number.isFinite(value)) { setError("Enter a finite number."); return false }
    return await mutate({ ...base, action: "write_budget_grid", ...(canvasId ? { canvasId } : {}), requestId: crypto.randomUUID(),
      mode: rowIndex === null ? "header" : "cell", revision: view.revision, columnIndex: colIndex + 1,
      row: rowIndex === null ? null : offset + rowIndex + 1, rowId: row?.id ?? null, rowRevision: row?.revision ?? null, type, value })
  }
  return <><BudgetSheet title={view.name} columns={columns} rows={rows} layout={layout} onLayoutChange={setLayout} busy={busy}
    maxRows={grid ? 25 : rows.length} maxColumns={grid ? 12 : columns.length} rowOffset={offset}
    isBlankRow={grid ? index => !sortedRows[index] : undefined}
    onBlankCommit={writable && grid ? commitBlank : undefined}
    onBlankHeaderCommit={writable && grid ? (index, value) => commitBlank(null, index, value) : undefined}
    onHeaderChange={writable ? (key, label) => {
      const column = columns.find(c => c.key === key)
      if (column && column.label !== label) rename(key, label, column.type)
    } : undefined}
    onCellCommit={writable ? saveCell : undefined}
    renderCell={(row, key, index) => {
      const column = columns.find(c => c.key === key)!
      const savedRow = sortedRows[index]
      if (!savedRow) return null
      return writable && column.writable ? <SavedCell column={column} index={offset + index} value={row[key] ?? ""}
        revision={savedRow.revision} pending={busy} save={(value, revision) => saveCell(index, key, value, revision)} />
        : budgetCellDisplay(row[key] ?? "", key === "amount")
    }} />
    {totalPages > 1 && <nav aria-label="Table pages" className="flex items-center justify-end gap-2 border-t px-2 py-1 text-xs">
      <Button size="sm" variant="ghost" disabled={busy || !data.page} onClick={() => setPage(page - 1)}>Previous</Button>
      {data.page + 1} / {totalPages}
      <Button size="sm" variant="ghost" disabled={busy || page + 1 >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </>
}
