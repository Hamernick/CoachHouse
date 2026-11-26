"use client"

import {
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react"
import { tableClipboardText } from "../lib/table-clipboard"
import { budgetColumnAddress } from "../lib/budget-formula"

type Point = { row: number; col: number }
type Target = Point & { kind: "cell" | "row" | "column" | "all" }
type Selection = { anchor: Target; end: Target; base: Set<string>; subtract: boolean }
const origin: Target = { row: 0, col: 0, kind: "cell" }
const key = (r: number, c: number) => r + ":" + c
const initial = (at: Target): Selection => ({ anchor: at, end: at, base: new Set(), subtract: false })

function contains({ anchor, end }: Selection, row: number, col: number) {
  const between = (x: number, a: number, b: number) => x >= Math.min(a, b) && x <= Math.max(a, b)
  if (end.kind === "all") return true
  return (
    (end.kind === "column" || between(row, anchor.row, end.row)) &&
    (end.kind === "row" || between(col, anchor.col, end.col))
  )
}

export function useSheetSelection(
  rowCount: number,
  colCount: number,
  valueAt?: (r: number, c: number) => string
) {
  const [state, setState] = useState<Selection>(() => initial(origin))
  const pointing = useRef(false)
  const editing = useRef(false)
  const row = Math.max(0, Math.min(rowCount - 1, state.end.row))
  const col = Math.max(0, Math.min(colCount - 1, state.end.col))
  const isCellSelected = (r: number, c: number) =>
    contains(state, r, c) ? !state.subtract : state.base.has(key(r, c))
  function isRowSelected(r: number) {
    for (let c = 0; c < colCount; c++) if (!isCellSelected(r, c)) return false
    return colCount > 0
  }
  function isColumnSelected(c: number) {
    for (let r = 0; r < rowCount; r++) if (!isCellSelected(r, c)) return false
    return rowCount > 0
  }
  function choose(target: Target, extend = false, additive = false) {
    if (extend && state.anchor.kind === target.kind) {
      setState({ ...state, end: target })
    } else if (additive) {
      const base = new Set<string>()
      for (let r = 0; r < rowCount; r++)
        for (let c = 0; c < colCount; c++) {
          if (isCellSelected(r, c)) base.add(key(r, c))
        }
      const subtract =
        target.kind === "row"
          ? isRowSelected(target.row)
          : target.kind === "column"
            ? isColumnSelected(target.col)
            : isCellSelected(target.row, target.col)
      setState({ anchor: target, end: target, base, subtract })
    } else {
      setState(initial(target))
    }
    editing.current = false
  }
  function keyDown(event: KeyboardEvent<HTMLElement>, at: Target) {
    if (event.nativeEvent.isComposing) return
    const mod = event.ctrlKey || event.metaKey
    if (mod && event.key.toLowerCase() === "a" && !editing.current) {
      event.preventDefault()
      choose({ ...at, kind: "all" })
      return
    }
    if (event.key === " " && (event.shiftKey || mod) && !editing.current) {
      event.preventDefault()
      choose({ ...at, kind: mod ? "column" : "row" })
      return
    }
    const offsets: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }
    const delta = offsets[event.key]
    if (!delta || mod || editing.current) return
    event.preventDefault()
    event.stopPropagation()
    const r = Math.max(0, Math.min(rowCount - 1, row + delta[0]))
    const c = Math.max(0, Math.min(colCount - 1, col + delta[1]))
    const kind =
      at.kind === "row" && !delta[1] ? "row" : at.kind === "column" && !delta[0] ? "column" : "cell"
    const selector =
      kind === "row"
        ? '[data-select-row="' + r + '"]'
        : kind === "column"
          ? '[data-select-column="' + c + '"]'
          : '[data-sheet-cell="' + key(r, c) + '"] input'
    const table = event.currentTarget.closest("table")
    const next = table?.querySelector<HTMLElement>(selector) ??
      (kind === "cell" ? table?.querySelector<HTMLElement>('[data-sheet-cell="' + key(r, c) + '"]') : undefined)
    if (!next) return
    pointing.current = true
    next.focus()
    pointing.current = false
    choose({ row: r, col: c, kind }, event.shiftKey)
  }
  function copy(event: ClipboardEvent<HTMLElement>) {
    if (!valueAt) return
    const input = event.target
    if (input instanceof HTMLInputElement && input.selectionStart !== input.selectionEnd) return
    const selectedRows: number[] = [],
      selectedCols = new Set<number>()
    for (let r = 0; r < rowCount; r++) {
      let used = false
      for (let c = 0; c < colCount; c++)
        if (isCellSelected(r, c)) {
          used = true
          selectedCols.add(c)
        }
      if (used) selectedRows.push(r)
    }
    if (!selectedRows.length) return
    const cols = [...selectedCols].sort((a, b) => a - b)
    const cells = selectedRows.map(r => cols.map(c => isCellSelected(r, c) ? valueAt(r, c) : ""))
    event.clipboardData.setData("text/plain", tableClipboardText(cells))
    event.preventDefault()
  }
  function handlers(at: Target) {
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0) return
        pointing.current = true
        if (event.shiftKey || event.ctrlKey || event.metaKey) event.preventDefault()
        choose(at, event.shiftKey, event.ctrlKey || event.metaKey)
      },
      onPointerUp() {
        pointing.current = false
      },
      onPointerCancel() {
        pointing.current = false
      },
      onClick(event: MouseEvent<HTMLElement>) {
        pointing.current = false
        if (event.detail === 0) choose(at, event.shiftKey, event.ctrlKey || event.metaKey)
      },
      onFocusCapture() {
        if (!pointing.current) choose(at)
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => keyDown(event, at),
      onCopy: copy,
    }
  }
  return {
    row,
    col,
    isCellSelected,
    isColumnSelected,
    isRowSelected,
    selectCell: (r: number, c: number) => choose({ row: r, col: c, kind: "cell" }),
    cellProps: (r: number, c: number) => ({
      ...handlers({ row: r, col: c, kind: "cell" }),
      "data-sheet-cell": key(r, c),
      "data-selected": isCellSelected(r, c),
      "aria-description": isCellSelected(r, c) ? "Selected" : undefined,
      onInputCapture() {
        editing.current = true
      },
      onPointerEnter(event: PointerEvent<HTMLElement>) {
        if (
          pointing.current &&
          event.buttons === 1 &&
          event.pointerType === "mouse" &&
          state.anchor.kind === "cell"
        ) {
          setState((current) => ({ ...current, end: { row: r, col: c, kind: "cell" } }))
        }
      },
    }),
    rowProps: (r: number) => ({
      ...handlers({ row: r, col, kind: "row" }),
      "data-select-row": r,
      "aria-label": "Select row " + (r + 1),
      "aria-pressed": isRowSelected(r),
    }),
    columnProps: (c: number) => ({
      ...handlers({ row, col: c, kind: "column" }),
      "data-select-column": c,
      "aria-label": "Select column " + budgetColumnAddress(c),
      "aria-pressed": isColumnSelected(c),
    }),
    allProps: {
      ...handlers({ row, col, kind: "all" }),
      "aria-label": "Select all cells",
      "aria-pressed": state.end.kind === "all" && !state.subtract,
    },
  }
}
