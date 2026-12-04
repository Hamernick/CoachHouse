"use client"

import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react"
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { budgetColumnAddress, calculateBudgetFormula } from "../lib/budget-formula"
import { BudgetSheetBlankInput } from "./budget-sheet-blank-input"
import { BudgetSheetHeader } from "./budget-sheet-header"
import { BudgetSheetToolbar } from "./budget-sheet-toolbar"
import { useBudgetSheetWidths } from "./use-budget-sheet-widths"
import { useSheetSelection } from "./use-sheet-selection"

import { useBudgetCellFormat } from "./use-budget-cell-format"
import { formattedBudgetValue, type BudgetSheetLayout } from "../lib/budget-cell-format"
import type { BudgetSheetHistory } from "../hooks/use-budget-sheet-history"

export type { BudgetSheetLayout } from "../lib/budget-cell-format"
export type BudgetSheetColumn = { key: string; label: string; type: "text" | "number" }
export type BudgetSheetRow = { id?: string; [key: string]: string | undefined }
export type BudgetSheetProps = {
  title: string; rows: BudgetSheetRow[]; rowIds?: readonly (string | undefined)[]; columns?: readonly BudgetSheetColumn[]
  renderCell?: (row: BudgetSheetRow, key: string, index: number, display: string) => ReactNode
  onHeaderChange?: (key: string, label: string) => void
  onCellCommit?: (index: number, key: string, value: string) => void | boolean | Promise<boolean | void>
  onBlankCommit?: (rowIndex: number, colIndex: number, value: string) => Promise<boolean> | boolean
  onBlankHeaderCommit?: (colIndex: number, label: string) => Promise<boolean> | boolean
  isBlankRow?: (index: number) => boolean; rowOffset?: number
  history?: BudgetSheetHistory
  fitContent?: boolean
  sort?: { column: string; direction: "asc" | "desc" }; fillWindow?: boolean; busy?: boolean; maxRows?: number; maxColumns?: number
  layout?: BudgetSheetLayout; onLayoutChange?: (layout: BudgetSheetLayout) => void
}

export const budgetColumns = [{ key: "category", label: "Category", type: "text" }, { key: "amount", label: "Amount (USD)", type: "number" }] as const
export const defaultBudgetSheetLayout: BudgetSheetLayout = { widths: {}, overflow: "wrap" }

export function budgetCellDisplay(value: string, numeric: boolean) {
  return formattedBudgetValue(value, numeric ? "currency" : "plain")
}

export const budgetFrame = "nodrag nopan min-w-0 overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
export const budgetTitle = "block border-b border-border px-3 py-2.5 text-sm font-semibold leading-snug break-words"

export function BudgetSheet(props: BudgetSheetProps) {
  const { title, rows, columns = budgetColumns, renderCell, layout = defaultBudgetSheetLayout, onLayoutChange,
    onBlankCommit, onBlankHeaderCommit, onCellCommit, isBlankRow, rowOffset = 0, maxRows = 500, maxColumns = 12 } = props
  const [resizing, setResizing] = useState<{ key: string; width: number } | null>(null)
  const rowCount = Math.max(rows.length, Math.min(maxRows, 500, Math.max(props.fillWindow ? 25 : 12, rows.length + 2)))
  const colCount = Math.max(columns.length, Math.min(maxColumns, Math.max(8, columns.length + 2)))
  const sheetColumns = useMemo<readonly BudgetSheetColumn[]>(() => Array.from({ length: colCount }, (_, i) =>
    columns[i] ?? { key: "__blank_" + i, label: "", type: "text" }), [colCount, columns])
  const sheetRows = useMemo(() => Array.from({ length: rowCount }, (_, i) => rows[i] ?? {}), [rowCount, rows])
  const definitions = useMemo<ColumnDef<BudgetSheetRow>[]>(() => sheetColumns.map(({ key, label }) => ({ accessorKey: key, header: label })), [sheetColumns])
  const table = useReactTable({ data: sheetRows, columns: definitions, getCoreRowModel: getCoreRowModel(),
    getRowId: (row, i) => props.rowIds ? props.rowIds[i] ?? String(i) : row.id ?? String(i), autoResetAll: false })
  const { viewport, sizes, total, gutter } = useBudgetSheetWidths(sheetColumns, columns.length,
    resizing ? { ...layout.widths, [resizing.key]: resizing.width } : layout.widths)
  const interactive = Boolean(onCellCommit || onBlankCommit || props.onHeaderChange || onLayoutChange)
  const valueAt = (r: number, c: number) => rows[r]?.[sheetColumns[c]?.key] ?? ""
  const selection = useSheetSelection(rowCount, colCount, valueAt)
  const formatting = useBudgetCellFormat({ rowCount, rowOffset, columns: sheetColumns, selection, layout, save: onLayoutChange, history: props.history })
  const { row, col } = selection
  const virtual = (r: number, c: number) => r >= rows.length || c >= columns.length || Boolean(isBlankRow?.(r))
  const blank = virtual(row, col)
  const apply = blank && onBlankCommit ? (text: string) => !text.trim() || onBlankCommit(row, col, text)
    : !blank && onCellCommit ? (text: string) => onCellCommit(row, columns[col].key, text) : undefined

  type Direction = "down" | "up" | "next" | "previous"
  function destination(r: number, c: number, direction: Direction) {
    if (direction === "next" || direction === "previous") {
      const n = r * colCount + c + (direction === "next" ? 1 : -1)
      return n >= 0 && n < rowCount * colCount ? [Math.floor(n / colCount), n % colCount] : undefined
    }
    const next = r + (direction === "down" ? 1 : -1)
    return next >= 0 && next < rowCount ? [next, c] : undefined
  }
  function move(r: number, c: number, direction: Direction) {
    const next = destination(r, c, direction) ?? (direction === "down" && r + 1 < maxRows ? [r + 1, c] : undefined)
    if (!next) return
    const target = viewport.current?.querySelector<HTMLElement>(`[data-sheet-cell="${next[0]}:${next[1]}"]`)
    if (!target) return
    const focusable = target.querySelector<HTMLElement>("input:not(:disabled)") ?? target
    focusable?.focus()
    selection.selectCell(next[0], next[1])
  }
  function navigate(e: KeyboardEvent<HTMLTableElement>) {
    if (!interactive || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing || !["Enter", "Tab"].includes(e.key)) return
    const cell = e.target.closest<HTMLTableCellElement>("[data-sheet-cell]")
    if (!cell || cell.dataset.blank) return
    const [r, c] = cell.dataset.sheetCell!.split(":").map(Number)
    const direction = e.key === "Enter" ? (e.shiftKey ? "up" : "down") : (e.shiftKey ? "previous" : "next")
    if (!destination(r,c,direction)) return
    e.preventDefault()
    move(r,c,direction)
  }
  return <>
    <BudgetSheetToolbar address={budgetColumnAddress(col) + (rowOffset + row + 1)} value={valueAt(row,col)} busy={props.busy}
      layout={{ ...layout, overflow: formatting.overflow }} tools={formatting.tools}
      onLayoutChange={onLayoutChange && (next => formatting.setOverflow(next.overflow))} evaluate={text => calculateBudgetFormula(text, sheetColumns, sheetRows, rowOffset)} apply={apply} />
    <div ref={viewport} data-budget-viewport="" className={props.fitContent ? "min-w-0" : cn("nowheel min-h-0 max-w-full overflow-auto overscroll-contain", props.fillWindow ? "flex-1" : "max-h-80")}>
      <table aria-label={title} aria-busy={props.busy} style={{ width: props.fitContent ? "100%" : total }} onKeyDown={navigate} className={cn("table-fixed border-separate border-spacing-0 bg-card text-xs leading-4 text-card-foreground", props.fillWindow && onBlankCommit && "h-full")}>
        <colgroup><col style={{ width: gutter }} />{sheetColumns.map((column, i) => <col key={column.key} style={{ width: props.fitContent ? undefined : sizes[i] }} />)}</colgroup>
        <TableHeader className="sticky top-0 z-20 bg-muted"><TableRow className="hover:bg-muted">
          <TableHead aria-label="Row number" className="sticky left-0 z-10 h-8 border-r border-b border-border bg-muted p-0 text-center">
            {interactive && <Button type="button" variant="ghost" size="sm" {...selection.allProps} className="size-7 p-0">
              <span aria-hidden className="border-b-8 border-l-8 border-b-muted-foreground/60 border-l-transparent" />
            </Button>}
          </TableHead>
          {sheetColumns.map((column, i) => {
            const placeholder = i >= columns.length
            const key = placeholder ? "slot_" + i : column.key
            return <BudgetSheetHeader key={column.key} column={column} width={Math.round(sizes[i])} letter={budgetColumnAddress(i)}
              sort={props.sort?.column === column.key ? props.sort.direction : undefined}
              placeholder={placeholder} selected={interactive && selection.isColumnSelected(i)} buttonProps={interactive ? selection.columnProps(i) : undefined}
              onBlankHeader={onBlankHeaderCommit && (name => onBlankHeaderCommit(i, name))} busy={props.busy} onHeaderChange={props.onHeaderChange}
              preview={width => setResizing(width === null ? null : { key, width })}
              resize={onLayoutChange && (width => formatting.resize(key, width))} />
          })}
        </TableRow></TableHeader>
        <TableBody>{table.getRowModel().rows.map(item => <TableRow key={item.id} className="hover:bg-transparent">
          <th scope="row" data-selected={interactive && selection.isRowSelected(item.index)}
            className="sticky left-0 z-10 h-7 border-r border-b border-border bg-muted p-0 text-center text-[10px] font-normal tabular-nums text-muted-foreground data-[selected=true]:bg-accent">
            {interactive ? <Button type="button" variant="ghost" size="sm" {...selection.rowProps(item.index)} aria-label={`Select row ${rowOffset + item.index + 1}`}
              className="h-6 w-full rounded-none p-0 text-[10px] font-normal">{rowOffset + item.index + 1}</Button> : rowOffset + item.index + 1}
          </th>
          {item.getVisibleCells().map((cell, i) => {
            const column = sheetColumns[i]
            const value = valueAt(item.index, i)
            const isBlank = virtual(item.index, i)
            const format = formatting.formatAt(item.index, i)
            const display = formattedBudgetValue(value, format.number)
            let left = 0, right = 0
            if (format.overflow === "overflow" && value && column.type === "text") {
              if (format.align !== "right") {
                for (let c = i + 1; c < colCount && !valueAt(item.index, c); c++) right += sizes[c]
              }
              if (format.align !== "left") {
                for (let c = i - 1; c >= 0 && !valueAt(item.index, c); c--) left += sizes[c]
              }
            }
            const spill = Boolean(left || right)
            const textStyle = format.overflow === "wrap" ? "whitespace-normal break-words" : "overflow-hidden whitespace-nowrap"
            return <TableCell key={cell.id} {...(interactive ? selection.cellProps(item.index, i) : {})} data-blank={isBlank || undefined} tabIndex={interactive ? -1 : undefined}
              style={{ textAlign: format.align, fontWeight: format.bold ? 700 : undefined }}
              className={`relative h-7 border-r border-b border-border px-2 py-0.5 align-middle data-[selected=true]:bg-accent/60 focus-within:z-1 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring ${spill ? "group/spill whitespace-nowrap" : textStyle} ${column.type === "number" ? "text-right tabular-nums" : ""}`}>
              {spill && <span aria-hidden className="pointer-events-none absolute inset-y-0 z-1 overflow-hidden whitespace-nowrap group-focus-within/spill:hidden"
                style={{ left: 8 - left, right: 8 - right }}>
                <span className="absolute top-1/2 w-max -translate-y-1/2" style={format.align === "center"
                  ? { left: left + sizes[i] / 2 - 8, transform: "translateX(-50%)" }
                  : format.align === "right" ? { right } : { left }}>{display}</span>
              </span>}
              {isBlank ? onBlankCommit && <BudgetSheetBlankInput label={`Cell ${budgetColumnAddress(i)}${rowOffset + item.index + 1}`} busy={props.busy} maxLength={4000}
                commit={next => onBlankCommit(item.index, i, next)} move={direction => move(item.index,i,direction)}
                canMove={direction => Boolean(destination(item.index,i,direction))} />
                : <span className={spill ? "block overflow-hidden text-transparent focus-within:text-foreground" : "contents"}>
                  {renderCell ? renderCell(item.original, column.key, item.index, display) : display}
                </span>}
            </TableCell>
          })}
        </TableRow>)}</TableBody>
      </table>
    </div>
  </>
}
