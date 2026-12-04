"use server"

import { createSupabaseServerClient } from "@/lib/supabase/server"
import { runResponseDataView } from "./response-source"
import { runSheetDataView } from "./sheet-source"
import type { Json } from "@/lib/supabase"
import { mapWorksheetCsv } from "../lib/worksheet-csv-mapping"
import { parseDataTableCsv } from "../lib/import"
import { withinDataViewSizeLimit } from "@/lib/data-view-size-limit"
import { nativeTableAccessCommand, nativeTableAccessSchema } from "../lib/native-table-access"
import { dataViewCommandSchema, nativeTableViewDirectorySchema, type DataViewResult } from "../lib/schema"

export async function runDataViewCommand(input: unknown): Promise<DataViewResult> {
  const accessCommand = input !== null && typeof input === "object" && "action" in input && input.action === "native_table_access"
  const parsed = accessCommand ? nativeTableAccessCommand.safeParse(input) : dataViewCommandSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: parsed.error.issues[0]?.message ?? "Check the view settings." }
  try {
  const client = await createSupabaseServerClient()
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) return { ok: false, code: "denied", error: "Sign in to access this dataset." }
  if (parsed.data.action === "native_table_access") {
    const command = parsed.data
    const { data, error } = await client.rpc("native_table_access", {
      p_org: command.organizationId, p_table: command.tableId,
      ...("changes" in command ? { p_expected_revision: command.revision, p_changes: command.changes } : {}),
    }).abortSignal(AbortSignal.timeout(10000))
    if (error?.code === "42501") return { ok: false, code: "denied", error: "changes" in command ? "Permission denied. Table access was not changed." : "Table access is unavailable." }
    if (error?.code === "40001" || error?.code === "55P03") return { ok: false, code: "conflict", error: "Table access changed. Reload before saving." }
    if (error?.code === "22023") return { ok: false, code: "invalid", error: "Choose an available field and folder." }
    const result = nativeTableAccessSchema.safeParse(data)
    if (error || !result.success) return { ok: false, code: "unavailable", error: "Unable to confirm table access. Reload to check." }
    if ("changes" in command && (!result.data.canManage || result.data.revision !== command.revision + 1 || command.changes.some(change => {
      const saved = result.data.bindings.find(row => row.columnKey === change.columnKey)
      return change.folderId === null ? Boolean(saved) : saved?.folderId !== change.folderId || saved.projectId !== change.projectId
    }))) return { ok: false, code: "unavailable", error: "Unable to confirm the saved permissions. Reload to check." }
    return { ok: true, data: result.data }
  }
  if (parsed.data.action === "native_table_views") {
    const command = parsed.data
    const args = { p_org: command.organizationId, p_after: command.cursor }
    const directoryQuery = command.canvasId === undefined
      ? client.rpc("list_native_table_views", args)
      : client.rpc("list_native_table_views_in_context", { ...args, p_canvas: command.canvasId })
    const { data, error } = await directoryQuery.abortSignal(AbortSignal.timeout(10_000))
    if (error) {
      const code = error.code === "42501" ? "denied"
        : ["40001", "55P03"].includes(error.code) ? "conflict" : "unavailable"
      return { ok: false, code, error: "Saved table views are unavailable. Reload after access or source changes." }
    }
    const directory = nativeTableViewDirectorySchema.safeParse(data)
    if (!directory.success || directory.data.organizationId !== command.organizationId
      || directory.data.actorId !== auth.user.id.toLowerCase()
      || directory.data.views.some(view => command.cursor !== null && view.viewId <= command.cursor)) {
      return { ok: false, code: "unavailable", error: "Unable to verify the saved table directory. Reload to try again." }
    }
    return { ok: true, data: directory.data }
  }
    if (parsed.data.action === "create_view" && parsed.data.source.kind === "sheets") return await runSheetDataView(auth.user.id, parsed.data) ?? { ok: false, code: "denied", error: "Sheet source unavailable." }
    if (parsed.data.action === "response_views" || parsed.data.action === "edit_response_cell" || (parsed.data.action === "create_view" && parsed.data.source.kind === "responses")) {
      return await runResponseDataView(auth.user.id, parsed.data) ?? { ok: false, code: "denied", error: "Response source unavailable." }
    }
    let rpcCommand: Json = parsed.data
    if (parsed.data.action === "workbook_new_sheet" || parsed.data.action === "workbook_append_rows"
      || parsed.data.action === "workbook_merge_preview" || parsed.data.action === "workbook_merge_rows") {
      const { csv, ...destination } = parsed.data
      try {
        rpcCommand = destination.action === "workbook_new_sheet"
          ? { ...destination, ...parseDataTableCsv(csv) }
          : { ...destination, rows: mapWorksheetCsv(csv, destination.mapping) }
      } catch (error) {
        return { ok: false, code: "invalid", error: error instanceof Error ? error.message : "Check the CSV file." }
      }
      if (!withinDataViewSizeLimit(rpcCommand)) return { ok: false, code: "invalid", error: "This request exceeds 1 MB. Split the import into a smaller file." }
    }
    const createBudget = parsed.data.action === "create_view" && parsed.data.source.kind === "new_table"
      && parsed.data.source.columns.some(c => c.key === "category" && c.type === "text")
      && parsed.data.source.columns.some(c => c.key === "amount" && c.type === "number")
    const name = parsed.data.action === "workbook_merge_preview" || parsed.data.action === "workbook_merge_rows" ? "workspace_worksheet_merge"
      : parsed.data.action === "workbook_append_rows" ? "workspace_worksheet_append"
      : parsed.data.action === "workbook_new_sheet" ? "workspace_workbook_new_sheet" : parsed.data.action === "import_workbook" || parsed.data.action === "workbook_tabs" ? "workspace_workbook" : createBudget ? "workspace_create_budget_grid" : parsed.data.action === "write_budget_grid" || (parsed.data.action === "edit_cell" && parsed.data.canvasId) || (parsed.data.action === "read" && parsed.data.budgetGrid)
      ? "workspace_budget_grid" : parsed.data.action === "edit_table_column" ? "workspace_edit_table_column" : "workspace_data_view_command"
    const { data, error } = await client.rpc(name, { p_command: rpcCommand }).abortSignal(AbortSignal.timeout(10_000))
    if (!error) return { ok: true, data }
    if (error.code === "CH001" && parsed.data.action === "workbook_new_sheet") {
      return { ok: false, code: "conflict", reason: "field_audience_mapping_required", error: "Choose how the destination’s protected fields apply to the new sheet." }
    }
    if (error.code === "42501" && ["read", "save_view"].includes(parsed.data.action)) {
      const fallback = parsed.data.action === "read"
        ? { action: parsed.data.action, viewId: parsed.data.viewId, organizationId: parsed.data.organizationId, page: parsed.data.page,
          ...(parsed.data.sourceRevision ? { sourceRevision: parsed.data.sourceRevision } : {}) } : parsed.data
      const sheet = await runSheetDataView(auth.user.id, fallback)
      if (sheet) return sheet
      const native = await runResponseDataView(auth.user.id, fallback)
      if (native) return native
    }
    if (error.message.includes("Project source access required")) return { ok: false, code: "denied", error: "Projects access is required for this source. Choose a workspace table or manage your plan." }
    if (error.code === "42501") return { ok: false, code: "denied", error: "This dataset is unavailable or your access changed. Reopen the source after access is restored." }
    if (["PT409", "40001", "23505", "55P03"].includes(error.code)) return { ok: false, code: "conflict", error: "The saved source or view changed. Review the latest values before saving again." }
    if (["22023", "22007", "22008", "23514"].includes(error.code)) return { ok: false, code: "invalid", error: "Check the columns, values and view settings. Nothing was changed." }
    return { ok: false, code: "unavailable", error: "Unable to confirm this request. Retry the same request to reconcile its result." }
  } catch {
    return { ok: false, code: "unavailable", error: "Unable to confirm this request. Retry the same request to reconcile its result." }
  }
}
