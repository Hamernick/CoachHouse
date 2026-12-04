"use client"

import { useEffect, useState, type KeyboardEvent } from "react"
import { parseDataCell } from "../lib/import"
import type { DataColumn } from "../lib/schema"
import { Button } from "@/components/ui/button"
import { BudgetCellInput } from "./budget-cell-input"

type SheetColumn = DataColumn & { type: "text" | "number" }

export function SavedCell({ rowId, column, index, value, display, revision, pending, save, onDirty }: {
  rowId: string; column: SheetColumn; index: number; value: string; display: string; revision: string; pending: boolean
  onDirty?: (key: string, dirty: boolean) => void; save: (value: string, revision: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<{ value: string; revision: string } | null>(null)
  const [error, setError] = useState("")
  const dirty = draft !== null
  const cellId = rowId + ":" + column.key
  useEffect(() => {
    if (!dirty) return
    onDirty?.(cellId, true)
    return () => onDirty?.(cellId, false)
  }, [dirty, cellId, onDirty])
  async function commit(expectedRevision = draft?.revision) {
    if (!draft || pending || expectedRevision !== revision) return
    if (draft.value === value) { setDraft(null); return }
    try {
      parseDataCell(column, draft.value)
      if (await save(draft.value, expectedRevision)) setDraft(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not confirm this edit.") }
  }
  const label = column.label + ", row " + (index + 1)
  const change = (value: string) => { setError(""); setDraft({ value, revision: draft?.revision ?? revision }) }
  function keyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault(); event.currentTarget.blur()
    }
    if (event.key === "Escape") { event.preventDefault(); setDraft(null); setError("") }
  }
  return <>{value.includes("\n") || value.includes("\r") ? <span className="group/cell">
    <span aria-hidden className="whitespace-pre-wrap group-focus-within/cell:invisible">{display}</span>
    <textarea aria-label={label} value={draft?.value ?? value} readOnly={pending} maxLength={4000} aria-invalid={Boolean(error)}
      className="absolute inset-0 h-full w-full resize-none bg-transparent px-2 text-inherit opacity-0 focus:opacity-100 focus:outline-none"
      onChange={event => change(event.target.value)} onBlur={() => void commit()} onKeyDown={keyDown} />
  </span> : <BudgetCellInput aria-label={label} value={draft?.value ?? value} display={display}
    currency={column.key === "amount"} inputMode={column.type === "number" ? "decimal" : "text"}
    readOnly={pending} maxLength={4000} aria-invalid={Boolean(error)}
    onChange={event => change(event.target.value)} onBlur={() => void commit()} onKeyDown={keyDown} />}
    {error && <span role="alert">{error}</span>}
    {draft && draft.revision !== revision && draft.value !== value && <span role="status" className="relative z-10 block bg-card text-xs">
      Saved value changed to {value || "empty"}. <Button type="button" size="sm" variant="ghost" disabled={pending}
        onClick={() => void commit(revision)}>Save my edit against latest revision</Button>
    </span>}
  </>
}
