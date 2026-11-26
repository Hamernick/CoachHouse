"use client"

import { useMemo, useState, type ReactNode } from "react"
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { budgetColumnAddress } from "../lib/budget-formula"
import { BudgetSheetHeader } from "./budget-sheet-header"
import { BudgetSheetToolbar } from "./budget-sheet-toolbar"

export type BudgetSheetColumn = { key: string; label: string; type: "text" | "number" }
export type BudgetSheetRow = { id?: string; [key: string]: string | undefined }
export type BudgetSheetLayout = { widths: Record<string, number>; overflow: "wrap" | "clip" | "overflow" }
export type BudgetSheetProps = {
  title: string; rows: BudgetSheetRow[]; columns?: readonly BudgetSheetColumn[]
  renderCell?: (row: BudgetSheetRow, key: string, index: number) => ReactNode
  onHeaderChange?: (key: string, label: string) => void
  onAddColumn?: (label: string, type: BudgetSheetColumn["type"]) => void
  onAddRow?: () => void; onCellCommit?: (index: number, key: string, value: string) => void
  busy?: boolean; canAddRow?: boolean; canAddColumn?: boolean
  layout?: BudgetSheetLayout; onLayoutChange?: (layout: BudgetSheetLayout) => void
}

export const budgetColumns = [{ key: "category", label: "Category", type: "text" }, { key: "amount", label: "Amount (USD)", type: "number" }] as const
export const defaultBudgetSheetLayout: BudgetSheetLayout = { widths: {}, overflow: "wrap" }
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export function budgetCellDisplay(value: string, numeric: boolean) {
  return numeric && value.trim() && Number.isFinite(Number(value)) ? dollars.format(Number(value)) : value
}

export const budgetFrame = "nodrag nopan min-w-0 overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
export const budgetTitle = "block border-b border-border px-3 py-2.5 text-sm font-semibold leading-snug break-words"

export function BudgetSheet(props: BudgetSheetProps) {
  const { title, rows, columns = budgetColumns, renderCell, layout = defaultBudgetSheetLayout, onLayoutChange } = props
  const [transient, setTransient] = useState<Record<string, number> | null>(null)
  const [selected, setSelected] = useState({ rowId: "", rowIndex: 0, columnKey: "" })
  const activeRow = selected.rowId ? Math.max(0, rows.findIndex(row => row.id === selected.rowId)) : Math.min(selected.rowIndex, Math.max(0, rows.length - 1))
  const activeCol = Math.max(0, columns.findIndex(col => col.key === selected.columnKey))
  const definitions = useMemo<ColumnDef<BudgetSheetRow>[]>(() => columns.map(({ key, label }) => ({ accessorKey: key, header: label })), [columns])
  const table = useReactTable({ data: rows, columns: definitions, getCoreRowModel: getCoreRowModel(),
    getRowId: (row, i) => row.id ?? String(i), autoResetAll: false })
  const widths = transient ?? layout.widths
  const pixelWidths = columns.map(col => widths[col.key] ?? (col.type === "number" ? 112 : 160))
  const fluid = columns.length <= 2 && !columns.some(col => widths[col.key])
  const width = fluid ? "100%" : 32 + pixelWidths.reduce((a, b) => a + b, 0)
  const select = (row: BudgetSheetRow, rowIndex: number, columnKey: string) => {
    if (props.onCellCommit) setSelected({ rowId: row.id ?? "", rowIndex, columnKey })
  }

  return <>
    <BudgetSheetToolbar {...props} columns={columns} layout={layout} row={activeRow} col={activeCol} />
    <div className="nowheel max-w-full overflow-x-auto">
      <table aria-label={title} style={{ width }} className="table-fixed border-collapse bg-card text-[13px] leading-5 text-card-foreground">
        <colgroup><col className="w-8" />{columns.map((col, i) => <col key={col.key} style={{ width: fluid && i === 0 ? undefined : pixelWidths[i] }} />)}</colgroup>
        <TableHeader className="bg-muted"><TableRow className="hover:bg-muted">
          <TableHead aria-label="Row number" className="h-8 border-r border-border px-0" />
          {columns.map((column, i) => <BudgetSheetHeader key={column.key} column={column} width={pixelWidths[i]} letter={props.onCellCommit ? budgetColumnAddress(i) : undefined}
            busy={props.busy} onHeaderChange={props.onHeaderChange} preview={setTransient}
            resize={onLayoutChange && (next => onLayoutChange({ ...layout, widths: next }))} />)}
        </TableRow></TableHeader>
        <TableBody>{table.getRowModel().rows.map(row => <TableRow key={row.id} className="border-border hover:bg-muted/40">
          <th scope="row" className="border-r border-border bg-muted/60 px-1 text-center text-[11px] font-normal tabular-nums text-muted-foreground">{row.index + 1}</th>
          {row.getVisibleCells().map((cell, index) => {
            const column = columns[index]
            const value = row.original[column.key] ?? ""
            let spill = 0
            if (layout.overflow === "overflow" && value && column.type === "text") {
              for (let i = index + 1; i < columns.length && !row.original[columns[i].key]; i++) spill += pixelWidths[i]
            }
            const isSelected = Boolean(props.onCellCommit && row.index === activeRow && index === activeCol)
            const textStyle = layout.overflow === "wrap" ? "whitespace-normal break-words" : "overflow-hidden whitespace-nowrap"
            return <TableCell key={cell.id}
              onClick={() => select(row.original, row.index, column.key)} onFocusCapture={() => select(row.original, row.index, column.key)}
              className={`relative h-8 border-r border-border px-3 py-1 align-middle last:border-r-0 ${isSelected ? "outline-1 -outline-offset-1 outline-ring" : ""} focus-within:z-1 focus-within:bg-accent/40 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring ${spill ? "group/spill whitespace-nowrap" : textStyle} ${column.type === "number" ? "text-right tabular-nums" : ""}`}>
              {spill > 0 && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 z-1 content-center overflow-hidden whitespace-nowrap group-focus-within/spill:hidden"
                style={{ right: 12 - spill }}>{value}</span>}
              <span className={spill > 0 ? "block overflow-hidden text-transparent focus-within:text-foreground" : "contents"}>
                {renderCell ? renderCell(row.original, column.key, row.index) : budgetCellDisplay(value, column.key === "amount" && column.type === "number")}
              </span>
            </TableCell>
          })}
        </TableRow>)}</TableBody>
      </table>
    </div>
  </>
}
