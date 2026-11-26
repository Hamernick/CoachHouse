"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { BudgetCellInput, BudgetSheet, budgetFrame, budgetColumnAddress, useBudgetSheetHistory, type BudgetSheetColumn } from "@/features/workspace-data-views/client"
import type { ChatWorksheet } from "../lib/managed-chat-worksheet"
import { composerDraftStorage } from "../lib/conversation-composer-draft"
import { emptyOverrides, worksheetLayout, worksheetOverridesSchema, worksheetView, type WorksheetOverrides } from "../lib/chat-worksheet-overrides"

type Props = { sheet: ChatWorksheet; scope: string }

export function ManagedChatWorksheet({ sheet, scope }: Props) {
  const key = "workspace-ai:composer-draft:" + scope + ":worksheet:" + sheet.id
  return <WorksheetEditor key={key} sheet={sheet} storageKey={key} />
}

function WorksheetEditor({ sheet, storageKey }: { sheet: ChatWorksheet; storageKey: string }) {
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
    const numeric = values.length > 0 && values.every(value => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))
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

  return <section aria-label={sheet.title} className={budgetFrame}>
    {storageError && <p role="status" className="px-2 py-1 text-xs">Changes could not be saved in this browser.</p>}
    <BudgetSheet title={sheet.title} columns={typedColumns} rows={rows} layout={layout} busy={!ready} history={history}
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
  </section>
}
