"use client"

import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import type { useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { useBudgetSheetHistory } from "../hooks/use-budget-sheet-history"
import { useBudgetSheetLayout } from "../hooks/use-budget-sheet-layout"
import { budgetGridPageRows } from "../lib/budget-grid-page"
import { inferBudgetBlankType } from "../lib/budget-blank-value"
import { parseDataCell } from "../lib/import"
import type { DataColumn, DataViewCommand, DataViewPage } from "../lib/schema"
import { BudgetSheet } from "./budget-sheet"
import { BudgetCellInput } from "./budget-cell-input"

const newCellReceipt = z.object({ viewId: z.uuid(), revision: z.int().positive(), rowId: z.uuid(), column: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/) })
type SheetWrite = Extract<DataViewCommand, { action: "edit_cell" | "write_budget_grid" | "edit_table_column" }>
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

function SavedCell({ column, index, value, display, revision, pending, save }: {
  column: SheetColumn; index: number; value: string; display: string; revision: string; pending: boolean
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
  return <><BudgetCellInput aria-label={column.label + ", row " + (index + 1)} value={draft?.value ?? value} display={display}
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
  const canWrite = Boolean(editable && data?.canEdit && !pending && !blocked && !uncertain && data?.page === page)
  const history = useBudgetSheetHistory(!canWrite)
  const schemaRevision = useRef<{ current: number } | undefined>(undefined)
  const revisions = useRef(new Map<string, { current: string }>())
  const recovery = useRef<{ id: string; waiting: boolean; onReceipt?: (receipt: unknown) => void; resolve: (ok: boolean) => void } | null>(null)
  const [review, requestReview] = useReducer((value: number) => value + 1, 0)
  function settle(id: string | undefined, ok: boolean) {
    const entry = recovery.current
    if (entry && entry.id === id) { recovery.current = null; entry.resolve(ok) }
  }
  async function acknowledged(command: SheetWrite, onReceipt?: (receipt: unknown) => void) {
    if (recovery.current) return false
    return new Promise<boolean>(resolve => {
      recovery.current = { id: command.requestId, waiting: false, onReceipt, resolve }
      void mutate(command, onReceipt).then(ok => {
        if (ok) settle(command.requestId, true)
        else if (recovery.current?.id === command.requestId) {
          recovery.current.waiting = true
          requestReview()
        }
      }, () => settle(command.requestId, false))
    })
  }
  // An unknown outcome keeps its exact request and history position until replay resolves.
  useEffect(() => {
    const entry = recovery.current
    if (entry?.waiting && !pending && (!uncertain || !("requestId" in uncertain) || uncertain.requestId !== entry.id)) {
      settle(entry.id, false)
    }
  }, [pending, uncertain, review])
  useEffect(() => () => { settle(recovery.current?.id, false) }, [])
  useEffect(() => {
    if (pending || !uncertain || !("requestId" in uncertain) || uncertain.viewId !== viewId || uncertain.organizationId !== organizationId) return
    const replay = () => { void mutate(uncertain, recovery.current?.id === uncertain.requestId ? recovery.current.onReceipt : undefined).then(ok => { if (ok) settle(uncertain.requestId, true) }) }
    const timer = window.setTimeout(replay, 1200)
    window.addEventListener("online", replay)
    return () => { window.clearTimeout(timer); window.removeEventListener("online", replay) }
  }, [mutate, pending, uncertain, organizationId, viewId])
  const scope = JSON.stringify([organizationId, viewId, canvasId])
  const live = useRef({ canWrite, scope, acknowledged })
  useLayoutEffect(() => { live.current = { canWrite, scope, acknowledged } })
  function rememberCell(rowId: string, key: string, before: string | number | null, after: string | number | null, revision: string) {
    const previous = revisions.current.get(rowId)
    // Own successive edits share a revision counter. A new external revision
    // starts a different chain, so an old undo can never erase another edit.
    const stamp = previous?.current === revision ? previous : { current: revision }
    stamp.current = String(Number(revision) + 1)
    revisions.current.set(rowId, stamp)
    async function restore(value: string | number | null) {
      if (!live.current.canWrite || live.current.scope !== scope) return false
      if (revisions.current.get(rowId) !== stamp) {
        setError("This row changed after your edit.")
        return false
      }
      const ok = await live.current.acknowledged({ action: "edit_cell", organizationId, viewId, ...(canvasId ? { canvasId } : {}),
        requestId: crypto.randomUUID(), rowId, column: key, revision: stamp.current, value })
      if (ok) stamp.current = String(Number(stamp.current) + 1)
      return ok
    }
    history.record({ undo: () => restore(before), redo: () => restore(after) })
  }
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
  async function rename(key: string, before: string, after: string, type: SheetColumn["type"]) {
    if (!writable || busy || !view) return false
    const stamp = schemaRevision.current?.current === view.revision ? schemaRevision.current : { current: view.revision }
    const write = (label: string) => live.current.acknowledged({ ...base, action: "edit_table_column",
      ...(canvasId ? { canvasId } : {}), mode: "rename", revision: stamp.current, column: key, label, type, requestId: crypto.randomUUID() })
    if (!await write(after)) return false
    schemaRevision.current = stamp
    stamp.current++
    async function restore(label: string) {
      if (!live.current.canWrite || live.current.scope !== scope || schemaRevision.current !== stamp) return false
      if (!await write(label)) return false
      stamp.current++
      return true
    }
    history.record({ undo: () => restore(before), redo: () => restore(after) })
    return true
  }
  async function saveCell(index: number, key: string, value: string, revision?: string) {
    const row = sortedRows[index], column = columns.find(c => c.key === key)
    if (!writable || busy || !row || !column?.writable) return false
    try {
      const next = parseDataCell(column, value)
      const previous = row.values[key] ?? null, expected = revision ?? row.revision
      if (next === previous) return true
      if (typeof next === "boolean" || typeof previous === "boolean") return false
      const command: SheetWrite = grid
        ? { ...base, action: "write_budget_grid", ...(canvasId ? { canvasId } : {}), requestId: crypto.randomUUID(),
          revision: view!.revision, mode: "cell", row: offset + index + 1, columnIndex: columns.indexOf(column) + 1,
          type: column.type, rowId: row.id, rowRevision: expected, value: next }
        : { ...base, action: "edit_cell", ...(canvasId ? { canvasId } : {}), requestId: crypto.randomUUID(),
          column: key, rowId: row.id, revision: expected, value: next }
      const ok = await acknowledged(command)
      if (ok) rememberCell(row.id, key, previous, next, expected)
      return ok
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
    const command: SheetWrite = { ...base, action: "write_budget_grid", ...(canvasId ? { canvasId } : {}), requestId: crypto.randomUUID(),
      mode: rowIndex === null ? "header" : "cell", revision: view.revision, columnIndex: colIndex + 1,
      row: rowIndex === null ? null : offset + rowIndex + 1, rowId: row?.id ?? null, rowRevision: row?.revision ?? null, type, value }
    let receipt: unknown
    const ok = await acknowledged(command, accepted => { receipt = accepted })
    if (ok && rowIndex === null) {
      // Native columns have stable identities and cannot be deleted. A new
      // header establishes a boundary before the next reversible action.
      history.clear()
      schemaRevision.current = undefined
    }
    if (ok && rowIndex !== null) {
      const canonical = newCellReceipt.safeParse(receipt)
      if (canonical.success && canonical.data.viewId === view.id &&
          canonical.data.revision === view.revision + Math.max(0, colIndex + 1 - columns.length) &&
          (!row || row.id === canonical.data.rowId) && (!column || column.key === canonical.data.column)) {
        if (schemaRevision.current?.current === view.revision) schemaRevision.current.current = canonical.data.revision
        rememberCell(canonical.data.rowId, canonical.data.column, null, value, row?.revision ?? "0")
      }
    }
    return ok
  }
  return <><BudgetSheet history={history} title={view.name} columns={columns} rows={rows} layout={layout} onLayoutChange={writable ? setLayout : undefined} busy={busy}
    maxRows={grid ? 25 : rows.length} maxColumns={grid ? 12 : columns.length} rowOffset={offset}
    isBlankRow={grid ? index => !sortedRows[index] : undefined}
    onBlankCommit={writable && grid ? commitBlank : undefined}
    onBlankHeaderCommit={writable && grid ? (index, value) => commitBlank(null, index, value) : undefined}
    onHeaderChange={writable ? (key, label) => {
      const column = columns.find(c => c.key === key)
      if (column?.writable && column.label !== label) void rename(key, column.label, label, column.type)
    } : undefined}
    onCellCommit={writable ? saveCell : undefined}
    renderCell={(row, key, index, display) => {
      const column = columns.find(c => c.key === key)!
      const savedRow = sortedRows[index]
      if (!savedRow) return null
      return writable && column.writable ? <SavedCell column={column} index={offset + index} value={row[key] ?? ""} display={display}
        revision={savedRow.revision} pending={busy} save={(value, revision) => saveCell(index, key, value, revision)} />
        : display
    }} />
    {totalPages > 1 && <nav aria-label="Table pages" className="flex items-center justify-end gap-2 border-t px-2 py-1 text-xs">
      <Button size="sm" variant="ghost" disabled={busy || !data.page} onClick={() => setPage(page - 1)}>Previous</Button>
      {data.page + 1} / {totalPages}
      <Button size="sm" variant="ghost" disabled={busy || page + 1 >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </>
}
