"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { useBudgetSheetLayout } from "../hooks/use-budget-sheet-layout"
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

export function NativeBudgetSheet({ organizationId, viewId, canvasId, editable, blocked = false, controller }: {
  organizationId: string; viewId: string; canvasId?: string; editable: boolean; blocked?: boolean
  controller: ReturnType<typeof useWorkspaceDataViewsController>
}) {
  const { data, mutate, pending, uncertain, setError, page, setPage } = controller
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
  const rows = data.rows.map(row => Object.fromEntries([
    ...columns.map(c => [c.key, String(row.values[c.key] ?? "")]), ["id", row.id],
  ]))
  const busy = pending || blocked || Boolean(uncertain) || data.page !== page
  const writable = editable && data.canEdit
  const base = { organizationId, viewId }
  function renameOrAdd(mode: "rename" | "add", key: string, label: string, type: SheetColumn["type"]) {
    if (!writable || busy || !view) return
    void mutate({ ...base, action: "edit_table_column", ...(canvasId ? { canvasId } : {}), mode, revision: view.revision, column: key,
      label, type, requestId: crypto.randomUUID() })
  }
  async function saveCell(index: number, key: string, value: string, revision?: string) {
    const row = data?.rows[index], column = columns.find(c => c.key === key)
    if (!writable || busy || !row || !column?.writable) return false
    try {
      const next = parseDataCell(column, value)
      if (next === (row.values[key] ?? null)) return true
      return await mutate({ ...base, action: "edit_cell", requestId: crypto.randomUUID(), column: key,
        rowId: row.id, revision: revision ?? row.revision, value: next })
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to edit this cell."); return false }
  }
  async function addRow() {
    if (!writable || busy || !data || !view) return
    const added = await mutate({ ...base, action: "add_row", requestId: crypto.randomUUID(), values: {} })
    if (added && !view.config.filter && data.total >= 25) setPage(Math.min(400, Math.floor(data.total / 25)))
  }
  return <><BudgetSheet title={view.name} columns={columns} rows={rows} layout={layout} onLayoutChange={setLayout} busy={busy}
    canAddColumn={data.columns.length < 12}
    onAddRow={writable && !view.config.filter ? addRow : undefined}
    onAddColumn={writable ? (label, type) => renameOrAdd("add", "col_" + crypto.randomUUID().replaceAll("-", ""), label, type) : undefined}
    onHeaderChange={writable ? (key, label) => {
      const column = columns.find(c => c.key === key)
      if (column && column.label !== label) renameOrAdd("rename", key, label, column.type)
    } : undefined}
    onCellCommit={writable ? (index, key, value) => { void saveCell(index, key, value) } : undefined}
    renderCell={(row, key, index) => {
      const column = columns.find(c => c.key === key)!
      return writable && column.writable ? <SavedCell column={column} index={index} value={row[key] ?? ""}
        revision={data.rows[index].revision} pending={busy} save={(value, revision) => saveCell(index, key, value, revision)} />
        : budgetCellDisplay(row[key] ?? "", key === "amount")
    }} />
    {data.total > 25 && <nav aria-label="Table pages" className="flex items-center justify-end gap-2 border-t px-2 py-1 text-xs">
      <Button size="sm" variant="ghost" disabled={busy || !data.page} onClick={() => setPage(page - 1)}>Previous</Button>
      {data.page + 1} / {Math.ceil(data.total / 25)}
      <Button size="sm" variant="ghost" disabled={busy || (page + 1) * 25 >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </>
}
