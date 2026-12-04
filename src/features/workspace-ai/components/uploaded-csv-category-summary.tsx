"use client"

import { lazy, Suspense } from "react"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { calculateCsvCategorySummary } from "@/features/workspace-data-views/lib/table-analysis"

const QueryResultChart = lazy(() => import("@/components/sql-editor-chart").then(module => ({ default: module.QueryResultChart })))
export const attachmentRowId = (run: string, row: number) => `chat-attachment-${run}-row-${row}`

export function SourceRowLink({ runId, row }: { runId: string; row: number }) {
  const id = attachmentRowId(runId, row)
  return <a href={`#${id}`}
    className="inline-flex min-h-6 items-center rounded-sm text-sm text-primary underline underline-offset-2 focus-visible:outline [@media(pointer:coarse)]:min-h-11"
    onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const target = document.getElementById(id)
      const details = target?.closest("details")
      if (!target || !details) return
      event.preventDefault()
      details.open = true
      target.focus()
    }}>Row {row}</a>
}

type Summary = ReturnType<typeof calculateCsvCategorySummary>

export function UploadedCsvCategorySummary({ runId, organizationId, canvasId, summary, chart }: {
  runId: string; organizationId: string; canvasId: string | null; summary: Summary; chart: boolean
}) {
  const query = new URLSearchParams({ runId, organizationId })
  if (canvasId) query.set("canvasId", canvasId)
  const longestAmount = Math.max(...summary.groups.map(group => group.amount.length))
  return <section aria-label="Spending by category" className="min-w-0 space-y-2 text-sm">
    {chart && <figure aria-label="USD by category">
      <Suspense fallback={null}><QueryResultChart xAxis="Category" yAxis="USD" yAxisWidth={Math.max(48, longestAmount * 8)}
        data={summary.groups.map(group => ({ Category: group.category, USD: Number(group.amount) }))} /></Suspense>
    </figure>}
    <Table aria-label="USD totals by category">
      <TableHeader><TableRow><TableHead scope="col">Category</TableHead><TableHead scope="col">USD</TableHead><TableHead scope="col">Source rows</TableHead></TableRow></TableHeader>
      <TableBody>{summary.groups.map(group => <TableRow key={group.category}>
        <TableHead scope="row">{group.category}</TableHead>
        <TableCell className="tabular-nums">{group.amount}</TableCell>
        <TableCell><div className="flex flex-wrap gap-x-2">{group.rowNumbers.map(row => <SourceRowLink key={row} runId={runId} row={row} />)}</div></TableCell>
      </TableRow>)}</TableBody>
      <TableFooter><TableRow><TableHead scope="row">Total</TableHead><TableCell className="tabular-nums">{summary.total}</TableCell><TableCell /></TableRow></TableFooter>
    </Table>
    <Button asChild variant="outline" size="sm"><a href={`/api/workspace-ai/attachments?${query}`}>Download CSV</a></Button>
  </section>
}
