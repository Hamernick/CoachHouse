"use client"

import CheckIcon from "lucide-react/dist/esm/icons/check"
import { NativeBudgetSheet, budgetViewColumns, budgetFrame, budgetTitle, useWorkspaceDataViewsController } from "@/features/workspace-data-views/client"
import { ReplyAction, ReplyActions } from "./reply-actions"

export function SavedBudgetReply({ organizationId, viewId, canvasId, editable }: { canvasId: string; organizationId: string; viewId: string; editable: boolean }) {
  const controller = useWorkspaceDataViewsController(organizationId, viewId)
  const { data, error } = controller
  if (!data?.view || data.view.source !== "table") return <p role="status">{error ?? (data ? "Saved table unavailable." : "Loading saved table…")}</p>
  const title = data.view.name
  const columns = budgetViewColumns(data)
  const copy = [title, columns.map(c => c.label).join("\t"), ...data.rows.map(row => columns.map(c => row.values[c.key] ?? "").join("\t"))].join("\n")
  return <><section aria-label={title} className={budgetFrame}>
    <strong className={budgetTitle}>{title}</strong>
    <NativeBudgetSheet {...{ organizationId, viewId, canvasId, editable, controller }} />
    {error && <p role="alert">{error}</p>}
  </section><ReplyActions text={copy}><ReplyAction label="Added to canvas" disabled><CheckIcon aria-hidden /></ReplyAction></ReplyActions></>
}
