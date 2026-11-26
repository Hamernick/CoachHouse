"use client"

import { useEffect, useRef, useState } from "react"
import type { BudgetSheetColumn } from "./budget-sheet"

export function useBudgetSheetWidths(columns: readonly BudgetSheetColumn[], usedColumns: number, widths: Record<string, number>) {
  const viewport = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  useEffect(() => {
    const target = viewport.current
    if (!target) return
    const update = () => setAvailable(target.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  const explicit = columns.map((col, i) => widths[col.key] ?? widths["slot_" + i])
  const base = columns.map((_, i) => explicit[i] ?? (i < usedColumns ? 78 : 28))
  const weights = columns.map((_, i) => explicit[i] ? 0 : i < usedColumns ? 2 : 1)
  const gutter = 32
  const remaining = Math.max(0, available - gutter - base.reduce((a, b) => a + b, 0))
  const totalWeight = weights.reduce((a: number, b) => a + b, 0)
  const sizes = base.map((min, i) => min + (totalWeight ? remaining * weights[i] / totalWeight : 0))
  return { viewport, sizes, total: gutter + sizes.reduce((a, b) => a + b, 0), gutter }
}
