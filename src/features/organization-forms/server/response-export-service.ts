import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { formResponseExportSnapshotSchema, FormResponseExportSizeError } from "../lib/form-response-export"
import { FormIntakeError } from "./intake-error"

export async function readAllFormResponses(actorId: string, versionId: string) {
  const admin = createSupabaseAdminClient({ actorId, requestTimeoutMs: 10_000 })
  const { data, error } = await admin.rpc("organization_form_response_export", { p_actor_id: actorId, p_version_id: versionId })
  if (error) {
    if (error.code === "54000") throw new FormResponseExportSizeError("Export too large")
    throw new FormIntakeError(error.code === "42501" ? 403 : 503, "Unable to export responses.")
  }
  const snapshot = formResponseExportSnapshotSchema.parse(data)
  if (snapshot.version.id !== versionId) throw new FormIntakeError(503, "Unable to export responses.")
  return snapshot
}
