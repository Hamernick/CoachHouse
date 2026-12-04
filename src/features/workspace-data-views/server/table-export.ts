import "server-only"
import { z } from "zod"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { tableAnalysisSnapshotSchema } from "../lib/table-analysis"
import { serializeTableViewCsv, TableCsvLimitError, TABLE_CSV_MAX_BYTES } from "../lib/table-csv"

const exportSelectionSchema = z.strictObject({
  canvasId: z.union([z.literal("default"), z.uuid()]).optional(),
  organizationId: z.uuid(), viewId: z.uuid(), tableId: z.uuid(), viewRevision: z.int().positive().max(2_147_483_647),
})
type ExportResult = { ok: true; csv: string; filename: string; rowCount: number; viewId: string; tableId: string; viewRevision: number }
  | { ok: false; code: "invalid" | "denied" | "conflict" | "too_large" | "unavailable"; error: string }

/** This named export command has narrower authority than the analysis reader.
 * Never use canEdit, browser rows, or the analysis reader's Sheets fallback. */
export async function readNativeExportSnapshot(input: unknown, expectedActor?: string, workbookId?:string): Promise<{ok:true;snapshot:ReturnType<typeof tableAnalysisSnapshotSchema.parse>} | Extract<ExportResult,{ok:false}>> {
  const parsed = exportSelectionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: "Refresh the saved view before exporting." }
  try {
    const client = await createSupabaseServerClient()
    const { data: auth, error: authError } = await client.auth.getUser()
    if (authError || !auth.user || (expectedActor !== undefined && auth.user.id !== expectedActor)) return { ok: false, code: "denied", error: "Sign in to export this saved view." }
    const target = parsed.data
    // RPC derives auth.uid and locks/rechecks current owner/admin, closure and
    // exact native source/view authority. An application role label is no grant.
    const args = { p_org: target.organizationId, p_view: target.viewId, p_table: target.tableId, p_view_revision: target.viewRevision }
    if(workbookId && !target.canvasId) throw Error("Worksheet canvas required")
    const read = workbookId ? client.rpc("export_native_worksheet_selection",{...args,p_canvas:target.canvasId!,p_book:workbookId}) : target.canvasId === undefined
      ? client.rpc("export_workspace_table_snapshot", args)
      : client.rpc("export_workspace_table_snapshot_in_context", { ...args, p_canvas: target.canvasId })
    const { data, error } = await read.abortSignal(AbortSignal.timeout(10_000))
    if (error) {
      if (error.code === "42501") return { ok: false, code: "denied", error: "Only current organization owners and admins can export an available native table." }
      if (["40001", "PT409", "55P03"].includes(error.code)) return { ok: false, code: "conflict", error: "The saved view or access changed. Refresh before exporting again." }
      if (["22023", "54000"].includes(error.code)) return { ok: false, code: "too_large", error: "Export requires a complete saved view within 500 rows and 1 MB. Narrow the saved filter and try again." }
      throw new Error("Export unavailable")
    }
    if (Buffer.byteLength(JSON.stringify(data)) > TABLE_CSV_MAX_BYTES) throw new TableCsvLimitError("Export too large")
    const snapshot = tableAnalysisSnapshotSchema.parse(data)
    if (snapshot.view.id !== target.viewId || snapshot.view.tableId !== target.tableId || snapshot.view.revision !== target.viewRevision)
      throw new Error("Unconfirmed export selection")
    return { ok:true,snapshot }
  } catch (error) {
    if (error instanceof TableCsvLimitError) return { ok: false, code: "too_large", error: "This complete export exceeds 1 MB. Narrow the saved filter and try again." }
    // No source values, provider text or cached data on failure; no automatic retry.
    return { ok: false, code: "unavailable", error: "Unable to export the complete saved view. Refresh and try again." }
  }
}

export async function exportNativeTableCsv(input: unknown): Promise<ExportResult> {
  const result = await readNativeExportSnapshot(input)
  if (!result.ok) return result
  const snapshot = result.snapshot
  try {
    const csv = serializeTableViewCsv(snapshot)
    return { ok:true,csv,rowCount:snapshot.total,viewId:snapshot.view.id,tableId:snapshot.view.tableId!,viewRevision:snapshot.view.revision,
      filename:`table-${snapshot.view.tableId}-view-${snapshot.view.id}.csv` }
  } catch (error) {
    if (error instanceof TableCsvLimitError) return { ok:false,code:"too_large",error:"This complete export exceeds 1 MB. Narrow the saved filter and try again." }
    return { ok:false,code:"unavailable",error:"Unable to export the complete saved view. Refresh and try again." }
  }
}
