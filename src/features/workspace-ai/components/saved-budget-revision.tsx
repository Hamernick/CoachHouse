"use client"

import { useRef, useState } from "react"
import FileCheckIcon from "lucide-react/dist/esm/icons/file-check"
import { notifyDataViewChanged, readBudgetGridPage, writeBudgetGridCell } from "@/features/workspace-data-views/client"
import type { DataViewPage } from "@/features/workspace-data-views"
import { budgetChanges, sameBudgetCell, type BudgetVersion } from "../lib/managed-budget-thread"
import { ReplyAction } from "./reply-actions"

export function SavedBudgetRevision({ versions, data, organizationId, viewId, canvasId, refresh }: {
  versions: BudgetVersion[]; data: DataViewPage; organizationId: string; viewId: string; canvasId: string
  refresh: () => Promise<boolean>
}) {
  const busy = useRef(false)
  const [applying, setApplying] = useState(false)
  const [message, setMessage] = useState("")
  const changes = budgetChanges(versions)
  const scope = { organizationId, viewId, canvasId }
  function pending(page: DataViewPage) {
    return changes.flatMap(change => {
      const row = page.rows.find(row => row.gridPosition === change.row + 1)
      const value = String(row?.values[change.key] ?? "")
      if (sameBudgetCell(change.key, value, change.after)) return []
      return [{ change, row, eligible: change.before.some(old => sameBudgetCell(change.key, old, value)) }]
    })
  }
  async function apply() {
    if (busy.current) return
    busy.current = true
    setApplying(true)
    setMessage("")
    try {
      // Work on the same view and re-read its row revision between dependent writes.
      // After a lost acknowledgement a retry skips every cell already at the new value.
      for (let i = 0; i <= changes.length; i++) {
        const page = await readBudgetGridPage(scope)
        if (!page?.canEdit || !page.view || page.gridExtent === undefined || page.columns[0]?.key !== "category" || page.columns[1]?.key !== "amount") throw new Error("This worksheet is unavailable.")
        const remaining = pending(page)
        const next = remaining.find(cell => cell.eligible)
        if (!next) {
          if (remaining.length) setMessage("Kept cells edited in the worksheet.")
          break
        }
        if (i === changes.length) throw new Error("The worksheet changed during this revision.")
        const { change, row } = next
        await writeBudgetGridCell(scope, page.view.revision, row, change.row + 1, change.key, change.after)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not confirm the worksheet revision.")
    } finally {
      notifyDataViewChanged(organizationId, viewId)
      try { await refresh() } finally { busy.current = false; setApplying(false) }
    }
  }
  if (!changes.length || data.gridExtent === undefined || !data.canEdit) return null
  const needed = data.page !== 0 || pending(data).some(cell => cell.eligible)
  if (!needed && !message && !applying) return null
  return <><ReplyAction label="Apply revision" disabled={!needed || applying} onClick={() => void apply()}>
    <FileCheckIcon aria-hidden />
  </ReplyAction>{message && <span role="status" className="text-xs text-muted-foreground">{message}</span>}</>
}
