"use client"

import { useLayoutEffect, useRef } from "react"
import { budgetColumnAddress } from "../lib/budget-formula"
import type { BudgetSheetLayout, CellFormat } from "../lib/budget-cell-format"
import type { BudgetSheetHistory } from "../hooks/use-budget-sheet-history"
import type { BudgetSheetColumn } from "./budget-sheet"

type Props = {
  rowCount: number; rowOffset: number; columns: readonly BudgetSheetColumn[]
  selection: { row: number; col: number; isCellSelected: (row: number, col: number) => boolean }
  layout: BudgetSheetLayout; save?: (next: BudgetSheetLayout) => void; history?: BudgetSheetHistory
}

const alignments = { left: "center", center: "right", right: "left" } as const

export function useBudgetCellFormat({ rowCount, rowOffset, columns, selection, layout, save, history }: Props) {
  const latest = useRef(layout)
  useLayoutEffect(() => { latest.current = layout }, [layout])
  const address = (r: number, c: number) => budgetColumnAddress(c) + (rowOffset + r + 1)
  function formatAt(r: number, c: number): CellFormat {
    const column = columns[c]
    return {
      bold: false, align: column.type === "number" ? "right" : "left",
      number: column.key === "amount" ? "currency" : "plain", overflow: layout.overflow,
      ...layout.cells?.[address(r, c)],
    }
  }
  function change<K extends keyof CellFormat>(field: K, value: CellFormat[K]) {
    const saveLayout = save
    if (!saveLayout) return
    const before = new Map<string, CellFormat[K] | undefined>()
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < columns.length; c++) {
        if (selection.isCellSelected(r,c) && formatAt(r,c)[field] !== value) {
          const key = address(r,c)
          before.set(key, latest.current.cells?.[key]?.[field])
        }
      }
    }
    if (!before.size) return
    function apply(forward: boolean, check: boolean) {
      const current = latest.current
      const cells = { ...current.cells }
      for (const [key, previous] of before) {
        if (check && cells[key]?.[field] !== (forward ? previous : value)) return false
        const style = { ...cells[key] }
        const next = forward ? value : previous
        if (next === undefined) delete style[field]
        else style[field] = next
        if (Object.keys(style).length) cells[key] = style
        else delete cells[key]
      }
      const next = { ...current, cells }
      latest.current = next
      saveLayout?.(next)
      return true
    }
    apply(true, false)
    history?.record({ undo: () => apply(false, true), redo: () => apply(true, true) })
  }
  function resize(columnKey: string, width: number) {
    const previous = latest.current.widths[columnKey]
    if (!save || previous === width) return
    function write(expected: number | undefined, next: number | undefined) {
      const current = latest.current
      if (current.widths[columnKey] !== expected) return false
      const widths = { ...current.widths }
      if (next === undefined) delete widths[columnKey]
      else widths[columnKey] = next
      latest.current = { ...current, widths }
      save?.(latest.current)
      return true
    }
    if (write(previous, width)) {
      history?.record({ undo: () => write(width, previous), redo: () => write(previous, width) })
    }
  }
  const active = formatAt(selection.row, selection.col)
  return {
    formatAt, resize,
    overflow: active.overflow,
    setOverflow: (mode: CellFormat["overflow"]) => change("overflow", mode),
    tools: save && {
      ...active, canUndo: history?.canUndo ?? false, canRedo: history?.canRedo ?? false,
      onUndo: () => { void history?.undo() }, onRedo: () => { void history?.redo() },
      onBold: () => change("bold", !active.bold), onAlign: () => change("align", alignments[active.align]),
      onCurrency: () => change("number", active.number === "currency" ? "plain" : "currency"),
      onPercent: () => change("number", active.number === "percent" ? "plain" : "percent"),
    },
  }
}
