"use client"

import type { ReactNode } from "react"
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export const budgetColumns = [{ key: "category", label: "Category" }, { key: "amount", label: "Amount (USD)" }] as const
type Column = typeof budgetColumns[number]["key"]
type Row = { id?: string; category: string; amount: string }
const definitions: ColumnDef<Row>[] = budgetColumns.map(({ key, label }) => ({ accessorKey: key, header: label }))
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export function budgetCellDisplay(value: string, numeric: boolean) {
  return numeric && value.trim() && Number.isFinite(Number(value)) ? dollars.format(Number(value)) : value
}

export const budgetFrame = "nodrag nopan min-w-0 overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
export const budgetTitle = "block border-b border-border px-3 py-2.5 text-sm font-semibold leading-snug break-words"

export function BudgetSheet({ title, rows, renderCell }: {
  title: string; rows: Row[]; renderCell?: (row: Row, column: Column, index: number) => ReactNode
}) {
  const table = useReactTable({ data: rows, columns: definitions, getCoreRowModel: getCoreRowModel(),
    getRowId: (row, i) => row.id ?? String(i), autoResetAll: false })
  return <table aria-label={title} className="w-full table-fixed border-collapse bg-card text-[13px] leading-5 text-card-foreground">
    <colgroup><col className="w-8" /><col /><col className="w-28" /></colgroup>
    <TableHeader className="bg-muted"><TableRow className="hover:bg-muted">
      <TableHead aria-label="Row number" className="h-8 border-r border-border px-0" />
      {table.getLeafHeaders().map(header => <TableHead key={header.id} scope="col"
        className={`h-8 border-border px-3 text-xs font-semibold ${header.column.id === "amount" ? "text-right" : "border-r"}`}>
        {String(header.column.columnDef.header)}
      </TableHead>)}
    </TableRow></TableHeader>
    <TableBody>{table.getRowModel().rows.map(row => <TableRow key={row.id} className="border-border hover:bg-muted/40">
      <th scope="row" className="border-r border-border bg-muted/60 px-1 text-center text-[11px] font-normal tabular-nums text-muted-foreground">{row.index + 1}</th>
      {row.getVisibleCells().map(cell => {
        const column = cell.column.id as Column
        const value = row.original[column]
        return <TableCell key={cell.id} className={`relative h-8 border-border px-3 py-1 align-middle focus-within:z-1 focus-within:bg-accent/40 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring ${column === "amount" ? "text-right tabular-nums" : "border-r whitespace-normal break-words"}`}>
          {renderCell ? renderCell(row.original, column, row.index) : budgetCellDisplay(value, column === "amount")}
        </TableCell>
      })}
    </TableRow>)}</TableBody>
  </table>
}
