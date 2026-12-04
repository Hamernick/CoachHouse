"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BudgetCellInput, BudgetSheet, budgetFrame, budgetColumnAddress, useBudgetSheetLayout, useBudgetSheetHistory, type BudgetSheetColumn } from "@/features/workspace-data-views/client"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import Maximize2 from "lucide-react/dist/esm/icons/maximize-2"
import { ReplyAction, WorksheetReplyActions } from "./reply-actions"
import { SavedSheetDialog } from "@/features/workspace-data-views/client"
import { WorkspaceDataViewsPanel } from "@/features/workspace-data-views"
import { usePlanFormCanvas } from "./research-board-drop"
import { ChatWorksheetPlacement } from "./chat-worksheet-placement"
import { budgetIdentity } from "../lib/managed-budget-table-placement"
import type { ChatWorksheet } from "../lib/managed-chat-worksheet"
import { composerDraftStorage } from "../lib/conversation-composer-draft"
import { emptyOverrides, worksheetLayout, worksheetOverridesSchema, worksheetView, type WorksheetOverrides } from "../lib/chat-worksheet-overrides"

type Props = { sheet: ChatWorksheet; scope: string; organizationId: string; canvasId: string | null }

export function ManagedChatWorksheet(props: Props) {
  const key = "workspace-ai:composer-draft:" + props.scope + ":worksheet:" + props.sheet.id + (props.sheet.block ? ":" + props.sheet.block.start : "")
  return <WorksheetEditor key={key} {...props} storageKey={key} />
}

function WorksheetEditor({ sheet, organizationId, canvasId, storageKey }: Props & { storageKey: string }) {
  const canvas = usePlanFormCanvas()
  const [binding, setBinding] = useState<{ particleId: string; viewId: string } | null>(null)
  const [locked, setLocked] = useState(false)
  const [, saveLayout] = useBudgetSheetLayout(organizationId, binding?.viewId ?? null)
  const [expanded, setExpanded] = useState(false)
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    let active = true
    void Promise.all([budgetIdentity("particle", organizationId, sheet.id, sheet.block?.start), budgetIdentity("view", organizationId, sheet.id, sheet.block?.start)])
      .then(([particleId, viewId]) => { if (active) setBinding({ particleId, viewId }) })
    return () => { active = false }
  }, [organizationId, sheet.id, sheet.block?.start])
  const [edits, setEdits] = useState(emptyOverrides)
  const [storageError, setStorageError] = useState(false)
  const [ready, setReady] = useState(false)
  const current = useRef(edits)
  const typing = useRef<{ address: string; before: WorksheetOverrides; after: WorksheetOverrides } | null>(null)
  const history = useBudgetSheetHistory(!ready)
  useLayoutEffect(() => {
    try {
      const raw = composerDraftStorage()?.getItem(storageKey)
      if (raw) {
        const restored = worksheetOverridesSchema.safeParse(JSON.parse(raw))
        if (restored.success) { current.current = restored.data; setEdits(restored.data) }
      }
    } catch { /* In-memory edits remain available without session storage. */ }
    setReady(true)
  }, [storageKey])

  const { rows, columns } = useMemo(() => worksheetView(sheet, edits), [edits, sheet])
  const typedColumns = useMemo<BudgetSheetColumn[]>(() => columns.map(column => {
    const values = rows.map(row => row[column.key]).filter(value => value?.trim())
    const numeric = values.length > 0 && values.every(value => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) &&
      String(Number(value)) === value && (!Number.isInteger(Number(value)) || Number.isSafeInteger(Number(value))))
    return { ...column, type: numeric ? "number" : "text" }
  }), [columns, rows])
  const keys = columns.map(column => column.key)
  const labels = new Map(columns.map(column => [column.key, column.label]))
  const layout = worksheetLayout(edits, keys)

  function persist(next: WorksheetOverrides) {
    current.current = next
    setEdits(next)
    try {
      const storage = composerDraftStorage()
      if (storage) storage.setItem(storageKey, JSON.stringify(next))
      setStorageError(!storage)
    } catch { setStorageError(true) }
  }
  function record(next: WorksheetOverrides, address?: string) {
    const before = current.current
    persist(next)
    if (address && typing.current?.address === address) { typing.current.after = next; return }
    const step = { before, after: next, address: address ?? "" }
    typing.current = address ? step : null
    // Layout has its own history entries in the shared grid.
    function restore(data: WorksheetOverrides) {
      typing.current = null
      persist({ ...data, layout: current.current.layout, layoutColumns: current.current.layoutColumns })
    }
    history.record({ undo: () => restore(step.before), redo: () => restore(step.after) })
  }

  function writeCell(data: WorksheetOverrides, row: number, key: string, value: string) {
    if (row < sheet.rows.length) {
      return { ...data, baseEdits: { ...data.baseEdits, [row]: { ...data.baseEdits[row], [key]: value } } }
    }
    const position = row - sheet.rows.length
    const addedRows = Array.from({ length: Math.max(position + 1, data.addedRows.length) }, (_, i) => data.addedRows[i] ?? {})
    addedRows[position] = { ...addedRows[position], [key]: value }
    return { ...data, addedRows }
  }
  function ensureColumn(index: number) {
    const data = current.current
    const existing = [...sheet.columns, ...data.addedColumns]
    if (index < existing.length) return { data, key: existing[index].key }
    const addedColumns = [...data.addedColumns]
    for (let i = existing.length; i <= index; i++) addedColumns.push({ key: "local_" + crypto.randomUUID(), label: budgetColumnAddress(i) })
    return { data: { ...data, addedColumns }, key: addedColumns[addedColumns.length - 1].key }
  }

  const saved = binding && canvas?.graph?.particles.some(particle => particle.id === binding.particleId &&
    particle.type === "activity" && particle.data.widget?.kind === "data_view" && particle.data.widget.viewId === binding.viewId)
  if (binding && (saved || placed)) return <section aria-label={sheet.title} className={budgetFrame}>
    <WorksheetReplyActions>
      <ReplyAction label={sheet.block ? `Open ${sheet.title} sheet` : "Open sheet"} onClick={() => setExpanded(true)}><Maximize2 aria-hidden /></ReplyAction>
      <ReplyAction label="Added to workspace" disabled><CheckIcon aria-hidden /></ReplyAction>
    </WorksheetReplyActions>
    {expanded && <SavedSheetDialog organizationId={organizationId} canvasId={canvasId ?? "default"} viewId={binding.viewId}
      title={sheet.title} editable={Boolean(canvas?.editable)} onClose={() => setExpanded(false)} />}
    <WorkspaceDataViewsPanel organizationId={organizationId} canvasId={canvasId ?? "default"} viewId={binding.viewId} editable={Boolean(canvas?.editable)} />
    {sheet.sourceRunIds.length > 1 && <details className="border-t px-2 py-1 text-xs"><summary>Latest chat proposal</summary>
      <BudgetSheet title="Proposed worksheet" columns={typedColumns} rows={rows} />
    </details>}
  </section>
  return <section aria-label={sheet.title} className={budgetFrame}>
    {storageError && <p role="status" className="px-2 py-1 text-xs">Changes could not be saved in this browser.</p>}
    <fieldset className="min-w-0" disabled={locked}>
    <BudgetSheet title={sheet.title} columns={typedColumns} rows={rows} layout={layout} busy={!ready || locked} history={history}
      maxColumns={Math.max(26, columns.length + 2)}
      onLayoutChange={next => { typing.current = null; persist({ ...current.current, layout: next, layoutColumns: keys }) }}
      onHeaderChange={(key, label) => { const data = current.current; record({ ...data, labels: { ...data.labels, [key]: label } }) }}
      onBlankHeaderCommit={(index, label) => {
        const { data, key } = ensureColumn(index)
        record({ ...data, labels: { ...data.labels, [key]: label } })
        return true
      }}
      onBlankCommit={(row, col, value) => {
        const { data, key } = ensureColumn(col)
        record(writeCell(data, row, key, value))
        return true
      }}
      onCellCommit={(row, key, value) => record(writeCell(current.current, row, key, value))}
      renderCell={(row, key, index, display) => <BudgetCellInput value={row[key] ?? ""} display={display} currency={false}
        aria-label={labels.get(key) + ", row " + (index + 1)} readOnly={!ready} maxLength={4000}
        onChange={event => record(writeCell(current.current, index, key, event.target.value), index + ":" + key)}
        onBlur={() => { typing.current = null }}
        onKeyDown={event => {
          if (event.key === "Escape" && typing.current?.address === index + ":" + key) {
            event.preventDefault()
            void history.undo()
            event.currentTarget.blur()
          }
        }} />}
    />
    </fieldset>
    {ready && binding && canvas?.placeBudgetTable && <WorksheetReplyActions><ChatWorksheetPlacement {...{ sheet, organizationId, canvasId, rows }} columns={typedColumns} onLock={setLocked} onSaved={() => {
      saveLayout({ ...layout, widths: Object.fromEntries(columns.flatMap((column, i) => {
        const width = layout.widths[column.key]
        return width ? [["column_" + (i + 1), width]] : []
      })) })
      setPlaced(true)
    }} /></WorksheetReplyActions>}
  </section>
}
