"use client"

import { useRef, useState } from "react"
import { TableHead } from "@/components/ui/table"
import type { BudgetSheetColumn, BudgetSheetProps } from "./budget-sheet"

export const minBudgetColumnWidth = 72
export const maxBudgetColumnWidth = 640
const clamp = (value: number) => Math.max(minBudgetColumnWidth, Math.min(maxBudgetColumnWidth, Math.round(value)))

export function BudgetSheetHeader({ column, width, letter, busy, onHeaderChange, resize, preview }: {
  column: BudgetSheetColumn; width: number; letter?: string; busy?: boolean; onHeaderChange: BudgetSheetProps["onHeaderChange"]
  resize?: (widths: Record<string, number>) => void; preview: (widths: Record<string, number> | null) => void
}) {
  const [name, setName] = useState<string | null>(null)
  const drag = useRef<{ id: number; x: number; widths: Record<string, number> } | null>(null)
  function measure(handle: HTMLElement) {
    const headers = handle.closest("tr")?.querySelectorAll<HTMLElement>("[data-budget-column]")
    return Object.fromEntries(Array.from(headers ?? [], th => [th.dataset.budgetColumn!, clamp(th.getBoundingClientRect().width)]))
  }
  function draggedWidth(x: number) {
    const start = drag.current!
    return { ...start.widths, [column.key]: clamp(start.widths[column.key] + x - start.x) }
  }

  return <TableHead data-budget-column={column.key} scope="col" aria-label={column.label}
    className={`relative h-8 border-r border-border px-3 text-xs font-semibold last:border-r-0 ${column.type === "number" ? "text-right" : ""}`}>
    <div className="flex items-center gap-1">
      {letter && <span aria-hidden className="text-[10px] font-normal text-muted-foreground">{letter}</span>}
      {onHeaderChange ? <input value={name ?? column.label} onChange={e => setName(e.target.value)} aria-label={`Rename ${column.label}`} maxLength={80}
      disabled={busy} className="w-full min-w-0 truncate border-0 bg-transparent text-inherit outline-none focus-visible:ring-1 focus-visible:ring-ring"
      style={{ textAlign: "inherit" }} onBlur={e => {
        const label = e.currentTarget.value.trim()
        if (label && label !== column.label) onHeaderChange(column.key, label)
        setName(null)
      }} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === "Escape") { e.currentTarget.value = column.label; e.currentTarget.blur() }
        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur() }
      }} /> : <span className="block flex-1 truncate">{column.label}</span>}
    </div>
    {resize && <span role="separator" tabIndex={busy ? -1 : 0} aria-label={`Resize ${column.label}`} aria-orientation="vertical"
      aria-disabled={busy} aria-valuemin={minBudgetColumnWidth} aria-valuemax={maxBudgetColumnWidth} aria-valuenow={width}
      title={`Resize ${column.label} · Left or Right arrow`} className="nodrag nopan absolute inset-y-0 right-0 w-2 touch-none cursor-col-resize select-none hover:bg-ring/30 focus-visible:bg-ring/40 focus-visible:outline-ring"
      onPointerDown={e => {
        if (busy || e.button !== 0) return
        e.preventDefault()
        drag.current = { id: e.pointerId, x: e.clientX, widths: measure(e.currentTarget) }
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={e => { if (drag.current?.id === e.pointerId) preview(draggedWidth(e.clientX)) }}
      onPointerUp={e => {
        if (drag.current?.id !== e.pointerId) return
        if (!busy && e.clientX !== drag.current.x) resize(draggedWidth(e.clientX))
        drag.current = null
        preview(null)
      }} onLostPointerCapture={() => { drag.current = null; preview(null) }}
      onKeyDown={e => {
        if (busy || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const widths = measure(e.currentTarget)
        let next = widths[column.key] + (e.key === "ArrowRight" ? 8 : -8)
        if (e.key === "Home") next = minBudgetColumnWidth
        if (e.key === "End") next = maxBudgetColumnWidth
        resize({ ...widths, [column.key]: clamp(next) })
      }} />}
  </TableHead>
}
