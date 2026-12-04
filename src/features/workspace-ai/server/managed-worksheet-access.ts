import "server-only"
import { readWorksheetCitation } from "@/features/workspace-data-views/server/worksheet-row-lookup"
import { managedWorksheetCitationSchema } from "@/lib/workspace/managed-worksheet-evidence"

export type ManagedWorksheetAccessContext = {
  user: { id: string }
  target: { organizationId: string }
  canvasId: string | null
}

export async function openManagedWorksheetCitation(context: ManagedWorksheetAccessContext, input: unknown) {
  const citation = managedWorksheetCitationSchema.safeParse(input)
  if (!citation.success) return { ok: false as const, code: "invalid" as const }
  const saved = citation.data
  if (context.user.id !== saved.actorId || context.target.organizationId !== saved.organizationId ||
      (context.canvasId ?? "default") !== saved.canvasId) return { ok: false as const, code: "unavailable" as const }
  return readWorksheetCitation({
    organizationId: saved.organizationId, canvasId: saved.canvasId, workbookId: saved.selection.workbookId,
    viewId: saved.selection.viewId, viewRevision: saved.selection.viewRevision, tableId: saved.selection.tableId, columns: saved.columns,
    rowId: saved.rowId, rowRevision: saved.rowRevision,
  }, context.user.id)
}
