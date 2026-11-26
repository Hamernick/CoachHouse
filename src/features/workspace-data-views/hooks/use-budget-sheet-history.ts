"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"

type HistoryStep = () => boolean | void | Promise<boolean | void>
type Entry = { undo: HistoryStep; redo: HistoryStep }

export type BudgetSheetHistory = {
  canUndo: boolean
  canRedo: boolean
  undo: () => Promise<boolean>
  redo: () => Promise<boolean>
  record: (entry: Entry) => void
}

export function useBudgetSheetHistory(blocked = false): BudgetSheetHistory & { clear: () => void } {
  const stacks = useRef<{ undo: Entry[]; redo: Entry[] }>({ undo: [], redo: [] })
  const running = useRef(false)
  const available = useRef(!blocked)
  const mounted = useRef(false)
  const [buttons, setButtons] = useState({ canUndo: false, canRedo: false })
  const refresh = useCallback(() => {
    if (mounted.current) setButtons({
      canUndo: !running.current && stacks.current.undo.length > 0,
      canRedo: !running.current && stacks.current.redo.length > 0,
    })
  }, [])
  useLayoutEffect(() => { available.current = !blocked }, [blocked])
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const record = useCallback((entry: Entry) => {
    if (!mounted.current) return
    stacks.current.undo.push(entry)
    if (stacks.current.undo.length > 100) stacks.current.undo.shift()
    stacks.current.redo.length = 0
    refresh()
  }, [refresh])
  const clear = useCallback(() => {
    stacks.current.undo.length = 0
    stacks.current.redo.length = 0
    refresh()
  }, [refresh])
  const move = useCallback(async (direction: "undo" | "redo") => {
    const source = stacks.current[direction], entry = source.at(-1)
    if (!entry || running.current || !available.current || !mounted.current) return false
    running.current = true
    refresh()
    try {
      if (await entry[direction]() === false || !mounted.current) return false
      const position = source.lastIndexOf(entry)
      if (position !== -1) {
        const latest = position === source.length - 1
        source.splice(position, 1)
        if (latest) stacks.current[direction === "undo" ? "redo" : "undo"].push(entry)
      }
      return true
    } catch {
      return false
    } finally {
      running.current = false
      refresh()
    }
  }, [refresh])
  return { canUndo: !blocked && buttons.canUndo, canRedo: !blocked && buttons.canRedo, record, clear,
    undo: useCallback(() => move("undo"), [move]), redo: useCallback(() => move("redo"), [move]) }
}
