import "server-only"
import { z } from "zod"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { dataViewCommandSchema, dataViewCreateReceiptSchema } from "@/features/workspace-data-views"
import { runDataViewCommand } from "@/features/workspace-data-views/server"
import type { DataViewCommand } from "@/features/workspace-data-views"
import type { Json } from "@/lib/supabase"

/** No write on open/reload. Reauthorize the exact receipt, then the current view. */
export async function readPlanBudgetCreation(input: Extract<DataViewCommand, { action: "create_view" }>, canvasId?: string | null) {
  const command = dataViewCommandSchema.parse(input)
  if (command.action !== "create_view" || command.source.kind !== "new_table") throw Error("Plan budget unavailable")
  const client = await createSupabaseServerClient()
  const { data: auth, error: sessionError } = await client.auth.getUser()
  if (sessionError || !auth.user) return { ok: false as const, code: "denied" }
  const { data, error } = await client.rpc("read_canvas_plan_budget_receipt", { p_command: command as Json }).abortSignal(AbortSignal.timeout(10000))
  if (error) return { ok: false as const, code: error.code === "40001" ? "conflict" : error.code === "42501" ? "denied" : "unavailable" }
  if (data === null) return { ok: true as const, data: { receipt: null, view: null } }
  const receipt = dataViewCreateReceiptSchema.parse(data)
  if (receipt.viewId !== command.viewId) throw Error("Plan budget receipt changed")
  const view = await runDataViewCommand({ action: "read", organizationId: command.organizationId, viewId: command.viewId,
    canvasId: canvasId ?? "default", budgetGrid: true })
  if (!view.ok) return { ok: false as const, code: view.code }
  const current = z.object({ view: z.object({ id: z.literal(command.viewId), name: z.string() }) }).parse(view.data)
  return { ok: true as const, data: { receipt, view: current.view } }
}
