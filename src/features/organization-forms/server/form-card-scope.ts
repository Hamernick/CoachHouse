import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { createSupabaseServerClient } from "@/lib/supabase/server"
import type { FormCardScope } from "../lib/form-intake"
import { FormIntakeError } from "./intake-error"

export async function assertFormCardScope(session: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  actorId: string, { pageId, placementId }: FormCardScope, versionId: string) {
  const denied = () => new FormIntakeError(403, "Response access is no longer available.")
  // The signed-in page RLS and publisher-owned snapshot must identify the same card/version.
  const item = { id: placementId, content: { kind: "form", intakeVersionId: versionId } }
  for (const snapshot of ["published_snapshot", "guest_snapshot"] as const) {
    const page = await session.from("organization_workspace_pages").select("org_id,canvas_id").eq("id", pageId)
      .contains(snapshot, { items: [item] }).abortSignal(AbortSignal.timeout(10_000)).maybeSingle()
    if (page.error) throw denied()
    if (!page.data) continue
    const canvas = page.data.canvas_id ?? "default"
    const admin = createSupabaseAdminClient({ actorId, requestTimeoutMs: 10_000 })
    const allowed = await admin.rpc("filter_workspace_page_management_canvases", {
      p_org_id: page.data.org_id, p_actor_id: actorId, p_canvas_ids: [canvas],
    })
    if (allowed.error || !Array.isArray(allowed.data) || !allowed.data.includes(canvas)) throw denied()
    return
  }
  throw denied()
}
