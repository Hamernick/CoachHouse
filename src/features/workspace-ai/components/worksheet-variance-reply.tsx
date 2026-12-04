"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import type { WorksheetVarianceReport } from "@/lib/workspace/worksheet-variance-report"
import type { NewObjectiveTarget } from "../research-types"
import { openWorkspaceWorksheetCitation } from "../worksheet-citation-action"
import {
  exportChatWorksheetVariance,
  readChatWorksheetVariance,
} from "../worksheet-variance-actions"

type Props = {
  target: NewObjectiveTarget
  runId: string
  report: WorksheetVarianceReport
}
type Source = {
  group: string
  rowId: string
  rowRevision: string
  values: Record<string, unknown>
}
const unavailable =
  "The report changed or access is unavailable. Reopen the chat to check."

export function WorksheetVarianceReply({ target, runId, report }: Props) {
  const [current, setCurrent] = useState<WorksheetVarianceReport | null>(report)
  const [source, setSource] = useState<Source | null>(null)
  const [message, setMessage] = useState("")
  const generation = useRef(0)
  const nextRequest = useCallback(() => ++generation.current, [])
  const invalidate = useCallback(() => {
    setCurrent(null)
    setSource(null)
    setMessage("")
    return nextRequest()
  }, [nextRequest])
  useEffect(() => {
    const refresh = () => {
      const token = invalidate()
      if (document.hidden) return
      void readChatWorksheetVariance(target, runId)
        .then((next) => {
          if (token !== generation.current) return
          setCurrent(next)
          if (!next) setMessage(unavailable)
        })
        .catch(() => {
          if (token === generation.current) setMessage(unavailable)
        })
    }
    const unsubscribe = subscribeWorkspaceAccessChanged(
      target.organizationId,
      refresh
    )
    document.addEventListener("visibilitychange", refresh)
    return () => {
      nextRequest()
      unsubscribe()
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [target, runId, invalidate, nextRequest])

  async function open(group: WorksheetVarianceReport["groups"][number]) {
    const token = ++generation.current
    setSource(null)
    setMessage("")
    try {
      const { rowId, rowRevision } = group.citation
      const row = await openWorkspaceWorksheetCitation({
        target,
        runId,
        rowId,
        rowRevision,
      })
      if (token !== generation.current) return
      if (row.ok) {
        setSource({
          group: group.label,
          rowId,
          rowRevision,
          values: row.values,
        })
        return
      }
    } catch {
      if (token !== generation.current) return
    }
    setCurrent(null)
    setMessage(unavailable)
  }

  async function download() {
    const token = ++generation.current
    setMessage("")
    try {
      const file = await exportChatWorksheetVariance(target, runId)
      if (token !== generation.current) return
      if (!file.ok) {
        setSource(null)
        setCurrent(null)
        const visible = await readChatWorksheetVariance(target, runId)
        if (token === generation.current) {
          setCurrent(visible)
          setMessage(file.error)
        }
        return
      }
      const url = URL.createObjectURL(
        new Blob([file.csv], { type: "text/csv;charset=utf-8" })
      )
      const link = document.createElement("a")
      link.href = url
      link.download = file.filename
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch {
      if (token === generation.current) {
        invalidate()
        setMessage(unavailable)
      }
    }
  }

  if (!current)
    return <p role="status">{message || "Checking report access…"}</p>
  return (
    <section aria-label="Budget versus actual" className="space-y-3 text-sm">
      <h3 className="font-semibold">
        Budget versus actual · {current.period} · {current.currency}
      </h3>
      <p>
        {current.matchedRows} of {current.selectedRows} rows in the saved
        worksheet view. Published{" "}
        <time dateTime={current.publishedAt}>
          {new Date(current.publishedAt).toLocaleString()}
        </time>
        .
      </p>
      {current.filter && (
        <p>
          Saved filter · {current.filter.column} contains “
          {current.filter.value}”
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Group",
              "Budget",
              "Actual",
              "Actual minus budget",
              "Rows",
              "Source",
            ].map((label) => (
              <TableHead key={label}>{label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {current.groups.map((group) => (
            <TableRow key={group.label}>
              <TableCell>{group.label}</TableCell>
              <TableCell>{group.budget}</TableCell>
              <TableCell>{group.actual}</TableCell>
              <TableCell>{group.delta}</TableCell>
              <TableCell>{group.matchedRows}</TableCell>
              <TableCell>
                <Button
                  variant="link"
                  size="sm"
                  aria-label={"Open source row for " + group.label}
                  onClick={() => void open(group)}
                >
                  Source row
                </Button>
              </TableCell>
            </TableRow>
          ))}
          <TableRow className="font-medium">
            <TableCell>Total</TableCell>
            <TableCell>{current.budget}</TableCell>
            <TableCell>{current.actual}</TableCell>
            <TableCell>{current.delta}</TableCell>
            <TableCell>{current.matchedRows}</TableCell>
            <TableCell />
          </TableRow>
        </TableBody>
      </Table>
      {source && (
        <section aria-label={"Source row for " + source.group}>
          <h4 className="font-medium">{source.group} source row</h4>
          <p className="text-muted-foreground break-all">
            Row {source.rowId} · Revision {source.rowRevision}
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            {Object.entries(source.values).map(([field, value]) => (
              <div key={field} className="contents">
                <dt>{field}</dt>
                <dd>{value == null ? "—" : String(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <Button variant="outline" size="sm" onClick={() => void download()}>
        Download CSV
      </Button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
