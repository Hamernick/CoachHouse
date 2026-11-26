"use client"

import { useState } from "react"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import { ParticleInput } from "@/components/ui/particle-ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useWorkspaceDataViewsController } from "@/features/workspace-data-views/client"
import { managedBudgetTableSchema } from "../lib/managed-budget-table"
import { ReplyAction, ReplyActions } from "./reply-actions"

type Column = "category" | "amount"
const labels = { category: "Category", amount: "Amount (USD)" }
const columns = ["category", "amount"] as const

function SavedCell({ column, label, value, revision, pending, save }: {
  column: Column; label: string; value: string; revision: string; pending: boolean
  save: (value: string | number, revision: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<{ value: string; revision: string } | null>(null)
  const [error, setError] = useState("")
  const parsed = managedBudgetTableSchema.shape.rows.element.shape[column].safeParse(draft?.value ?? value)
  async function commit() {
    if (!draft || pending) return
    if (draft.value === value) { setDraft(null); return }
    if (!parsed.success) {
      setError(column === "amount" ? "Enter a USD amount with up to two decimal places." : "Enter a category.")
      return
    }
    try {
      if (await save(column === "amount" ? Number(parsed.data) : parsed.data, draft.revision)) setDraft(null)
    } catch { setError("Could not confirm this edit.") }
  }
  return <><ParticleInput aria-label={label} value={draft?.value ?? value} readOnly={pending}
    aria-invalid={Boolean(draft && !parsed.success)} maxLength={column === "amount" ? 11 : 48}
    inputMode={column === "amount" ? "decimal" : "text"}
    className={column === "amount" ? "w-full text-right tabular-nums" : "w-full"}
    onChange={event => {
      setError("")
      setDraft({ value: event.target.value, revision: draft?.revision ?? revision })
    }}
    onBlur={() => void commit()} onKeyDown={event => {
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === "Escape") { event.preventDefault(); setDraft(null); setError("") }
    }} />
    {error && <span role="alert">{error}</span>}
    {draft && draft.revision !== revision && <span role="status">This row changed. Press Escape to use its saved value.</span>}
  </>
}

export function SavedBudgetReply({ organizationId, viewId, editable }: { organizationId: string; viewId: string; editable: boolean }) {
  const { data, error, pending, mutate } = useWorkspaceDataViewsController(organizationId, viewId)
  if (!data?.view || data.view.source !== "table") return <p role="status">{error ?? (data ? "Saved table unavailable." : "Loading saved table…")}</p>
  const title = data.view.name
  const copy = [title, columns.map(column => labels[column]).join("\t"), ...data.rows.map(row => columns.map(column => row.values[column] ?? "").join("\t"))].join("\n")
  return <><section aria-label={title} className="nodrag nopan min-w-0 space-y-2 rounded-xl border bg-background p-3 text-sm">
    <strong className="block break-words">{title}</strong>
    <Table aria-label={title} className="table-fixed">
      <TableHeader><TableRow>{columns.map(column => <TableHead key={column} scope="col" className={column === "amount" ? "text-right" : undefined}>{labels[column]}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{data.rows.map((row, index) => <TableRow key={row.id}>{columns.map(column => {
        const writable = editable && data.canEdit && data.columns.some(item => item.key === column && item.writable)
        const value = String(row.values[column] ?? "")
        return <TableCell key={column}>{writable ? <SavedCell column={column} label={labels[column] + ", row " + (index + 1)} value={value}
          revision={row.revision} pending={pending} save={(next, revision) => mutate({ action: "edit_cell", organizationId, viewId,
            rowId: row.id, column, value: next, revision, requestId: crypto.randomUUID() })} /> : value}</TableCell>
      })}</TableRow>)}</TableBody>
    </Table>
    {error && <p role="alert">{error}</p>}
  </section><ReplyActions text={copy}><ReplyAction label="Added to canvas" disabled><CheckIcon aria-hidden /></ReplyAction></ReplyActions></>
}
