"use client"

import { useMemo, type ReactNode } from "react"
import { flexRender, functionalUpdate, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table"
import ArrowDown from "lucide-react/dist/esm/icons/arrow-down"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import ChevronLeft from "lucide-react/dist/esm/icons/chevron-left"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import type { DataColumn, DataViewPage } from "../lib/schema"

type ViewRow = DataViewPage["rows"][number]
const pageSize = 25

export function DataViewTable({ data, view, loading, blocked, onPageChange, renderCell }: {
  data: DataViewPage
  view: NonNullable<DataViewPage["view"]>
  loading: boolean
  blocked: boolean
  onPageChange: (page: number) => void
  renderCell: (row: ViewRow, column: DataColumn) => ReactNode
}) {
  const columns = useMemo<ColumnDef<ViewRow>[]>(() => data.columns.map(column => ({
    id: column.key,
    header: column.label,
    accessorFn: row => row.values[column.key],
    meta: { align: column.type === "number" ? "right" : "left" },
  })), [data.columns])
  const pagination = { pageIndex: data.page, pageSize }
  const table = useReactTable({
    data: data.rows,
    columns,
    getRowId: row => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    pageCount: Math.min(401, Math.ceil(data.total / pageSize)),
    state: {
      pagination,
      sorting: [{ id: view.config.sort.column, desc: view.config.sort.direction === "desc" }],
      columnFilters: view.config.filter ? [{ id: view.config.filter.column, value: view.config.filter.value }] : [],
      columnVisibility: Object.fromEntries(data.columns.map(column => [column.key, view.config.columns.includes(column.key)])),
      columnOrder: view.config.columns,
    },
    onPaginationChange: update => onPageChange(functionalUpdate(update, pagination).pageIndex),
  })
  const rows = table.getRowModel().rows
  const visibleColumns = table.getVisibleLeafColumns().length
  const tableColumns = new Map(data.columns.map(column => [column.key, column]))

  return (
    <>
      <div className="min-w-0 overflow-hidden rounded-lg border">
        <Table aria-label={view.name} aria-busy={loading}>
          <TableHeader className="bg-muted/50">
            {table.getHeaderGroups().map(group => <TableRow key={group.id}>
              {group.headers.map(header => {
                const sorted = header.column.getIsSorted()
                const SortIcon = sorted === "asc" ? ArrowUp : ArrowDown
                const right = header.column.columnDef.meta?.align === "right"
                return <TableHead key={header.id} scope="col" className={cn("h-9 px-3", right && "text-right")}
                  aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}>
                  <span className={cn("inline-flex items-center gap-1.5", right && "justify-end")}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    {sorted && <SortIcon className="size-3.5 text-muted-foreground" aria-hidden />}
                  </span>
                </TableHead>
              })}
            </TableRow>)}
          </TableHeader>
          <TableBody>
            {rows.map(row => <TableRow key={row.id}>{row.getVisibleCells().map(cell => {
              const column = tableColumns.get(cell.column.id)
              return <TableCell key={cell.id} className={cn("h-9 max-w-80 px-3 py-0.5", column?.type === "number" && "text-right tabular-nums")}>
                {column && renderCell(row.original, column)}
              </TableCell>
            })}</TableRow>)}
            {!rows.length && <TableRow><TableCell colSpan={Math.max(1, visibleColumns)} className="h-20 text-center text-muted-foreground">
              {data.total === 0 ? "No matching records." : "No records on this page."}
            </TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      {(data.page > 0 || table.getCanNextPage()) && <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-muted-foreground text-sm tabular-nums">
          Page {data.page + 1} of {Math.max(data.page + 1, table.getPageCount())}
        </span>
        <Button type="button" size="md" color="secondary" variant="outline" uniform aria-label="Previous page"
          className="size-9 [@media(pointer:coarse)]:size-11" disabled={blocked || !table.getCanPreviousPage()} onClick={() => table.previousPage()}><ChevronLeft aria-hidden /></Button>
        <Button type="button" size="md" color="secondary" variant="outline" uniform aria-label="Next page"
          className="size-9 [@media(pointer:coarse)]:size-11" disabled={blocked || !table.getCanNextPage()} onClick={() => table.nextPage()}><ChevronRight aria-hidden /></Button>
      </div>}
    </>
  )
}
