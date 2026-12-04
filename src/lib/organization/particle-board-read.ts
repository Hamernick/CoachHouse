import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database, Json } from "@/lib/supabase"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"

/** One actor-bound projection path for mixed and migrated boards. The RPC keeps
 * legacy kinds while hydrating independent forms from canonical sources. Raw
 * board JSON is not a form reader after cutover and is never a success fallback.
 * Callers must still apply source audiences; never persist this read projection. */
export async function readWorkspaceBoardForProjection(
  _supabase: SupabaseClient<Database>,
  orgId: string,
  actorId: string,
  signal?: AbortSignal,
  requestTimeoutMs = 10_000,
) {
  const unavailable = { code: "PGRST000", message: "Unable to load the authorized workspace projection.", details: "", hint: "" }
  try {
    const admin = createSupabaseAdminClient({ actorId, requestTimeoutMs })
    const query = admin.rpc("read_workspace_canvas_projection", { p_org_id: orgId, p_actor_id: actorId })
    const result = await (signal ? query.abortSignal(signal) : query)
    if (result.error) return { data: null, error: result.error }
    if (result.data === null) return { data: null, error: null }
    if (typeof result.data !== "object" || Array.isArray(result.data) ||
      !("state" in result.data) || typeof result.data.state !== "object" ||
      !result.data.state || Array.isArray(result.data.state)) return { data: null, error: unavailable }
    return { data: { state: result.data.state as Json }, error: null }
  } catch { return { data: null, error: unavailable } }
}
