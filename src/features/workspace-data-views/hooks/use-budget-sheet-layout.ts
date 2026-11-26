"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import { defaultBudgetSheetLayout, type BudgetSheetLayout } from "../components/budget-sheet"

import { parseCellFormats } from "../lib/budget-cell-format"

const eventName = "coach-house:budget-sheet-layout"
const fallback = new Map<string, string>()
const serverSnapshot = () => ""

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(eventName, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(eventName, notify)
  }
}

function parseLayout(value: string): BudgetSheetLayout {
  try {
    const parsed = JSON.parse(value)
    if (!["wrap", "clip", "overflow"].includes(parsed.overflow)) return defaultBudgetSheetLayout
    const widths: Record<string, number> = {}
    for (const [key, width] of Object.entries(parsed.widths)) {
      if (/^[a-z][a-z0-9_]{0,39}$/.test(key) && typeof width === "number" && Number.isFinite(width)) {
        widths[key] = Math.max(72, Math.min(640, Math.round(width)))
      }
    }
    return { widths, overflow: parsed.overflow, cells: parseCellFormats(parsed.cells) }
  } catch { return defaultBudgetSheetLayout }
}

export function useBudgetSheetLayout(organizationId: string, viewId: string | null) {
  const key = viewId ? "ch:budget-sheet-layout:" + organizationId + ":" + viewId : ""
  const snapshot = useCallback(() => {
    if (!key) return ""
    try { return fallback.get(key) ?? localStorage.getItem(key) ?? "" }
    catch { return fallback.get(key) ?? "" }
  }, [key])
  const stored = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  const layout = useMemo(() => parseLayout(stored), [stored])
  const setLayout = useCallback((next: BudgetSheetLayout) => {
    if (!key) return
    const value = JSON.stringify(next)
    try { localStorage.setItem(key, value); fallback.delete(key) }
    catch { fallback.set(key, value) }
    window.dispatchEvent(new Event(eventName))
  }, [key])
  return [layout, setLayout] as const
}
