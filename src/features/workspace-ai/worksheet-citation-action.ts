"use server"

import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { newObjectiveTargetSchema } from "./research-types"
import { openManagedWorksheetCitation } from "./server/managed-worksheet-access"
import { readManagedWorksheetEvidence } from "./server/managed-worksheet-history"
import { loadResearchContext } from "./server/research-context"

const citationAddress = z.strictObject({
  target: newObjectiveTargetSchema,
  runId: z.uuid(),
  rowId: z.uuid(),
  rowRevision: z.string().regex(/^[1-9][0-9]{0,9}$/),
})

// The caller can name a cited row. Its worksheet, projected fields and actor
// come from the signed-in session and the original run's evidence.
export async function openWorkspaceWorksheetCitation(input: unknown) {
  const address = citationAddress.safeParse(input)
  const unavailable = { ok: false as const, code: "unavailable" as const }
  if (!address.success) return unavailable
  const { target, runId, rowId, rowRevision } = address.data
  try {
    const context = await loadResearchContext(target, false, { includeDataViewSources: false })
    const evidence = await readManagedWorksheetEvidence(context, runId)
    if (!evidence || !evidence.rows.some(row => row.rowId === rowId && row.rowRevision === rowRevision)) return unavailable
    const row = await openManagedWorksheetCitation(context, {
      version: evidence.version, organizationId: evidence.organizationId, actorId: evidence.actorId,
      canvasId: evidence.canvasId, selection: evidence.selection, columns: evidence.query.columns, rowId, rowRevision,
    })
    if (!row.ok) return row
    // Worksheet lookup runs start their own chat. A removed chat cannot serve a saved link.
    const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 })
      .rpc("manage_workspace_research_conversation", {
        p_org_id: target.organizationId, p_actor_id: context.user.id, p_canvas_id: context.canvasId,
        p_root_id: runId, p_operation: "read",
      })
    return !error && data?.deleted === false ? row : unavailable
  } catch {
    return unavailable
  }
}
