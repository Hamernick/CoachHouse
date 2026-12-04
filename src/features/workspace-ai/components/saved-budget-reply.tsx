"use client"

import { useState } from "react"
import Maximize2 from "lucide-react/dist/esm/icons/maximize-2"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import { SavedSheetDialog, NativeBudgetSheet, budgetGridPageRows, budgetViewColumns, tableClipboardText, budgetFrame, budgetTitle, useWorkspaceDataViewsController } from "@/features/workspace-data-views/client"
import type { BudgetVersion } from "../lib/managed-budget-thread"
import { SavedBudgetRevision } from "./saved-budget-revision"
import { ReplyAction, ReplyActions } from "./reply-actions"

export function SavedBudgetReply({ organizationId, viewId, canvasId, editable, versions }: { versions: BudgetVersion[]; canvasId: string; organizationId: string; viewId: string; editable: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const controller = useWorkspaceDataViewsController(organizationId, viewId, false, { canvasId })
  const { data, error } = controller
  if (!data?.view || data.view.source !== "table") return <p role="status">{error ?? (data ? "Saved table unavailable." : "Loading saved table…")}</p>
  const title = data.view.name
  const columns = budgetViewColumns(data)
  const copy = tableClipboardText([[title], columns.map(c => c.label),
    ...budgetGridPageRows(data).map(row => columns.map(c => String(row?.values[c.key] ?? "")))])
  return <><section aria-label={title} className={budgetFrame}>
    <strong className={budgetTitle}>{title}</strong>
    <NativeBudgetSheet {...{ organizationId, viewId, canvasId, editable, controller }} />
    {error && <p role="alert">{error}</p>}
  </section>{expanded && <SavedSheetDialog {...{ organizationId, viewId, canvasId, editable, title }} onClose={() => setExpanded(false)} />}
    <ReplyActions text={copy}><ReplyAction label="Open sheet" onClick={() => setExpanded(true)}><Maximize2 aria-hidden /></ReplyAction>{editable && <SavedBudgetRevision {...{ versions, data, organizationId, viewId, canvasId }} refresh={controller.load} />}<ReplyAction label="Added to canvas" disabled><CheckIcon aria-hidden /></ReplyAction></ReplyActions></>
}
