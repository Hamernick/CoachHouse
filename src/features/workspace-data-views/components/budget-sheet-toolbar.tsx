"use client"

import { useState } from "react"
import Columns3 from "lucide-react/dist/esm/icons/columns-3"
import Rows3 from "lucide-react/dist/esm/icons/rows-3"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { budgetColumnAddress, calculateBudgetFormula } from "../lib/budget-formula"
import type { BudgetSheetProps, BudgetSheetColumn } from "./budget-sheet"

const compact = "h-7 gap-1.5 rounded px-2 text-xs"
const selectClass = "h-7 rounded border border-input bg-background px-1.5 text-xs"

function AddColumn({ disabled, onAdd }: {
  disabled: boolean; onAdd: (label: string, type: BudgetSheetColumn["type"]) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [type, setType] = useState<BudgetSheetColumn["type"]>("text")
  return <Popover open={open} onOpenChange={next => { setOpen(next); if (next) { setName(""); setType("text") } }}>
    <PopoverTrigger asChild><Button type="button" variant="ghost" size="sm" className={compact} disabled={disabled} title="Add column" aria-label="Add column">
      <Columns3 aria-hidden className="size-3.5" />Column
    </Button></PopoverTrigger>
    <PopoverContent align="start" className="nodrag nopan w-56 space-y-2 p-3">
      <label className="block space-y-1 text-xs">Column name
        <Input value={name} maxLength={80} className="h-8" onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && name.trim() && !disabled) { e.preventDefault(); onAdd(name.trim(), type); setOpen(false) } }} />
      </label>
      <div className="flex items-center justify-between gap-2">
        <select aria-label="Column type" value={type} className={selectClass} onChange={e => setType(e.target.value === "number" ? "number" : "text")}>
          <option value="text">Text</option><option value="number">Number</option>
        </select>
        <Button type="button" size="sm" className={compact} disabled={!name.trim() || disabled}
          onClick={() => { onAdd(name.trim(), type); setOpen(false) }}>Add column</Button>
      </div>
    </PopoverContent>
  </Popover>
}

type ToolbarProps = BudgetSheetProps & { columns: readonly BudgetSheetColumn[]; row: number; col: number }

export function BudgetSheetToolbar({ rows, columns, row, col, layout, onLayoutChange, onAddColumn, onAddRow, canAddRow = true,
  canAddColumn = true, busy = false, onCellCommit }: ToolbarProps) {
  const column = columns[col]
  const value = rows[row]?.[column?.key] ?? ""
  return <>
    {(onAddRow || onAddColumn || onLayoutChange) && <div role="group" aria-label="Table tools" className="flex flex-wrap items-center gap-1 border-b border-border px-1.5 py-1">
      {onAddRow && <Button type="button" variant="ghost" size="sm" className={compact} disabled={busy || !canAddRow} title="Add row" aria-label="Add row" onClick={onAddRow}>
        <Rows3 aria-hidden className="size-3.5" />Row
      </Button>}
      {onAddColumn && <AddColumn disabled={busy || !canAddColumn} onAdd={onAddColumn} />}
      {onLayoutChange && layout && <select aria-label="Text display" disabled={busy} value={layout.overflow} className={selectClass + " ml-auto max-w-full"}
        onChange={e => onLayoutChange({ ...layout, overflow: e.target.value as typeof layout.overflow })}>
        <option value="wrap">Wrap text</option><option value="clip">Clip text</option><option value="overflow">Overflow text</option>
      </select>}
    </div>}
    {onCellCommit && <FormulaBar key={JSON.stringify([rows[row]?.id ?? row, column?.key])} value={value} disabled={busy || !rows[row] || !column}
      cellAddress={column && rows[row] ? budgetColumnAddress(col) + (row + 1) : "—"}
      evaluate={formula => calculateBudgetFormula(formula, columns, rows)} apply={next => onCellCommit(row, column.key, next)} />}
  </>
}

function FormulaBar({ cellAddress, value, disabled, evaluate, apply }: {
  cellAddress: string; value: string; disabled: boolean; evaluate: (formula: string) => string; apply: (value: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState("")
  const hint = "Enter a value or formula, such as =SUM(B1:B3). Enter writes the result once using the displayed cells."
  return <><div className="flex h-8 items-center border-b border-border text-xs">
    <span className="flex h-full min-w-12 items-center justify-center border-r border-border px-1 font-mono text-muted-foreground">{cellAddress}</span>
    <span aria-hidden className="px-2 font-serif text-sm italic text-muted-foreground" title={hint}>ƒx</span>
    <input aria-label={`Formula bar, ${cellAddress}`} title={hint} value={draft ?? value} disabled={disabled} aria-invalid={Boolean(error)}
      className="h-full min-w-0 flex-1 bg-transparent pr-2 font-mono outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      onChange={e => { setDraft(e.target.value); setError("") }}
      onKeyDown={e => {
        if (e.key === "Escape") { setDraft(null); setError(""); return }
        if (e.key !== "Enter" || draft === null || e.nativeEvent.isComposing) return
        e.preventDefault()
        try {
          const next = draft.startsWith("=") ? evaluate(draft) : draft
          apply(next)
          setDraft(null)
          setError("")
        } catch (reason) { setError(reason instanceof Error ? reason.message : "Check formula syntax.") }
      }} />
  </div>{error && <p role="alert" className="border-b border-border px-2 py-1 text-xs text-destructive">{error}</p>}</>
}
