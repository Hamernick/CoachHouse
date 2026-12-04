"use client"

import { useRef, useState, type ComponentProps } from "react"
import { TableHead } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { BudgetSheetBlankInput } from "./budget-sheet-blank-input"
import type { BudgetSheetColumn, BudgetSheetProps } from "./budget-sheet"

export const minBudgetColumnWidth = 72
export const maxBudgetColumnWidth = 640
const clamp = (value: number) => Math.max(minBudgetColumnWidth, Math.min(maxBudgetColumnWidth, Math.round(value)))

type HeaderProps = {
  column: BudgetSheetColumn; sort?: "asc" | "desc"; width?: number; letter: string; busy?: boolean; placeholder: boolean; selected: boolean
  onHeaderChange: BudgetSheetProps["onHeaderChange"]; onBlankHeader?: (label: string) => boolean | Promise<boolean>
  buttonProps?: ComponentProps<"button">
  resize?: (width: number) => void; preview: (width: number | null) => void
}

export function BudgetSheetHeader({ column, sort, width, letter, busy, placeholder, onHeaderChange, onBlankHeader, buttonProps,
  selected, resize, preview }: HeaderProps) {
  const [name, setName] = useState<string | null>(null)
  const drag = useRef<{ id: number; x: number; width: number; scale: number } | null>(null)
  const measure = (handle: HTMLElement) => handle.closest("th")!.offsetWidth
  const visibleName = !placeholder && column.label !== letter
  const label = column.label || letter
  return <TableHead data-budget-column={column.key} scope="col" aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : undefined} aria-label={label} style={{ textAlign: column.type === "number" ? "right" : "left" }} data-selected={selected || undefined}
    className="relative h-8 border-r border-b border-border bg-muted px-1 text-xs font-semibold last:border-r-0 data-[selected=true]:bg-accent">
    <div className={`flex items-center gap-0.5 ${visibleName ? "" : "justify-center"}`}>
      {buttonProps ? <Button type="button" variant="ghost" size="sm" {...buttonProps}
        onDoubleClick={e => e.currentTarget.closest("th")?.querySelector("input")?.focus()}
        className="h-7 min-w-5 shrink-0 rounded-sm px-1 text-[10px] font-medium text-muted-foreground hover:text-foreground">
        {letter}
      </Button> : <span className="px-1 text-[10px] font-medium text-muted-foreground">{letter}</span>}
      {placeholder && onBlankHeader && <BudgetSheetBlankInput label={`Name column ${letter}`} header maxLength={80} busy={busy} commit={onBlankHeader} />}
      {!placeholder && onHeaderChange ? <input value={name ?? column.label} onChange={e => setName(e.target.value)} aria-label={`Rename ${column.label}`} maxLength={80}
        disabled={busy} style={{ textAlign: "inherit" }} className={visibleName
          ? "w-full min-w-0 truncate bg-transparent outline-none focus-visible:ring-1 focus-visible:ring-ring"
          : "absolute inset-y-0 right-1 w-[calc(50%-0.75rem)] min-w-0 bg-transparent text-transparent outline-none focus:z-10 focus:inset-x-0 focus:w-full focus:bg-muted focus:px-2 focus:text-foreground focus:ring-1 focus:ring-inset focus:ring-ring"}
        onBlur={e => {
          const text = e.currentTarget.value.trim()
          if (text && text !== column.label) onHeaderChange(column.key, text)
          setName(null)
        }} onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === "Escape") { e.currentTarget.value = column.label; e.currentTarget.blur() }
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur() }
        }} /> : visibleName && <span className="block flex-1 truncate">{column.label}</span>}
    </div>
    {resize && <span role="separator" tabIndex={busy ? -1 : 0} aria-label={`Resize ${label}`} aria-orientation="vertical"
      aria-disabled={busy} aria-valuemin={minBudgetColumnWidth} aria-valuemax={maxBudgetColumnWidth} aria-valuenow={width ?? minBudgetColumnWidth}
      title={`Resize ${label} · Left or Right arrow`} className="nodrag nopan absolute inset-y-0 right-0 w-1.5 touch-none cursor-col-resize select-none hover:bg-ring/30 focus-visible:bg-ring/40 focus-visible:outline-ring"
      onPointerDown={e => {
        if (busy || e.button !== 0) return
        e.preventDefault()
        const header = e.currentTarget.closest("th")!
        const width = header.offsetWidth
        if (!width) return
        drag.current = { id: e.pointerId, x: e.clientX, width, scale: header.getBoundingClientRect().width / width || 1 }
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={e => {
        const start = drag.current
        if (start?.id === e.pointerId) preview(clamp(start.width + (e.clientX - start.x) / start.scale))
      }} onPointerUp={e => {
        const start = drag.current
        if (start?.id !== e.pointerId) return
        if (!busy && e.clientX !== start.x) resize(clamp(start.width + (e.clientX - start.x) / start.scale))
        drag.current = null
        preview(null)
      }} onLostPointerCapture={() => { drag.current = null; preview(null) }}
      onKeyDown={e => {
        if (busy || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return
        e.preventDefault(); e.stopPropagation()
        let next = measure(e.currentTarget) + (e.key === "ArrowRight" ? 8 : -8)
        if (e.key === "Home") next = minBudgetColumnWidth
        if (e.key === "End") next = maxBudgetColumnWidth
        resize(clamp(next))
      }} />}
  </TableHead>
}
