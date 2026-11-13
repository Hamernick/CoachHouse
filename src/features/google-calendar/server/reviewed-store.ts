import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { CalendarError } from "../types"
import type { CalendarActionResult, CalendarReviewedAction, CalendarReviewedPayload } from "../reviewed-types"

type Command = "authorize" | "prepare" | "read" | "list" | "claim" | "cancel" | "settle"
type AccessBinding = { googleSubject: string; connectionRevision: string; calendarId: string | null; requireRevision: boolean; requireWrite: boolean }
export async function calendarActionStore<T>(actorId: string, orgId: string, operationId: string | null, command: Command, options: { payload?: CalendarReviewedPayload | AccessBinding; hash?: string; result?: CalendarActionResult } = {}): Promise<T> {
  const admin = createSupabaseAdminClient()
  // P10 owns generated RPC declarations; keep this isolated typed transport until integration.
  const rpc = admin.rpc.bind(admin) as unknown as (name: "google_calendar_reviewed_action", args: {
    p_actor_id: string; p_org_id: string; p_operation_id: string | null; p_command: Command;
    p_payload: CalendarReviewedPayload | AccessBinding | null; p_expected_hash: string | null; p_result: CalendarActionResult | null;
  }) => PromiseLike<{ data: unknown; error: { code?: string } | null }>
  const result = await rpc("google_calendar_reviewed_action", { p_actor_id: actorId, p_org_id: orgId, p_operation_id: operationId, p_command: command, p_payload: options.payload ?? null, p_expected_hash: options.hash ?? null, p_result: options.result ?? null })
  if (result.error) {
    if (result.error.code === "42501") throw new CalendarError("forbidden", 403)
    if (["40001", "23505", "P0001"].includes(result.error.code ?? "")) throw new CalendarError("action_conflict", 409)
    throw new CalendarError("action_store_unavailable", 503)
  }
  if (!result.data) throw new CalendarError("action_unavailable", 404)
  return result.data as T
}
export type CalendarActionClaim = { claimed: boolean; action: CalendarReviewedAction }
