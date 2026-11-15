"use server"

import type { PostgrestSingleResponse } from "@supabase/supabase-js"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { runResponseDataView } from "./response-source"
import { runSheetDataView } from "./sheet-source"
import type { Json } from "@/lib/supabase"
import { dataViewCommandSchema, nativeTableViewDirectorySchema, type DataViewResult } from "../lib/schema"

export async function runDataViewCommand(input: unknown): Promise<DataViewResult> {
  const parsed = dataViewCommandSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: parsed.error.issues[0]?.message ?? "Check the view settings." }
  try {
  const client = await createSupabaseServerClient()
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) return { ok: false, code: "denied", error: "Sign in to access this dataset." }
  if (parsed.data.action === "native_table_views") {
    const command = parsed.data
    const { data, error } = await client.rpc("list_native_table_views", {
      p_org: command.organizationId, p_after: command.cursor,
    }).abortSignal(AbortSignal.timeout(10_000))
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
  // New RPC has a local typed boundary until generated Supabase types are refreshed.
  const rpc = client.rpc.bind(client) as unknown as (name: "workspace_data_view_command", args: { p_command: Json }) => { abortSignal: (signal: AbortSignal) => PromiseLike<PostgrestSingleResponse<Json>> }
    if (parsed.data.action === "create_view" && parsed.data.source.kind === "sheets") return await runSheetDataView(auth.user.id, parsed.data) ?? { ok: false, code: "denied", error: "Sheet source unavailable." }
    if (parsed.data.action === "response_views" || parsed.data.action === "edit_response_cell" || (parsed.data.action === "create_view" && parsed.data.source.kind === "responses")) {
      return await runResponseDataView(auth.user.id, parsed.data) ?? { ok: false, code: "denied", error: "Response source unavailable." }
    }
    const { data, error } = await rpc("workspace_data_view_command", { p_command: parsed.data as Json }).abortSignal(AbortSignal.timeout(10_000))
    if (!error) return { ok: true, data }
    if (error.code === "42501" && ["read", "save_view"].includes(parsed.data.action)) {
      const sheet = await runSheetDataView(auth.user.id, parsed.data)
      if (sheet) return sheet
      const native = await runResponseDataView(auth.user.id, parsed.data)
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
