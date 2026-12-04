import "server-only"
import { readManagedVarianceReport, varianceSummary } from "./managed-worksheet-variance"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { managedWorksheetEvidenceSchema } from "@/lib/workspace/managed-worksheet-evidence"
import type { ResearchResult } from "../research-types"
import { ResearchRecoveryError } from "./research-recovery"

export const worksheetLookupPlaceholder = "Worksheet lookup completed."
type Scope = {
  user: { id: string }
  target: { organizationId: string }
  canvasId: string | null
}
const persisted = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("absent"), runId: z.uuid() }),
  z.strictObject({
    state: z.literal("recorded"),
    runId: z.uuid(),
    evidence: managedWorksheetEvidenceSchema,
  }),
])

export async function readManagedWorksheetEvidence(context: Scope, runId: string) {
  const { data, error } = await createSupabaseAdminClient({
    actorId: context.user.id,
    requestTimeoutMs: 10000,
  }).rpc("read_workspace_ai_worksheet_evidence", {
    p_id: runId,
    p_org_id: context.target.organizationId,
    p_actor_id: context.user.id,
    p_canvas: context.canvasId,
  })
  const receipt = persisted.safeParse(data)
  if (error || !receipt.success || receipt.data.runId !== runId)
    throw new ResearchRecoveryError("verification_unavailable")
  return receipt.data.state === "recorded" ? receipt.data.evidence : null
}

// Stored proposals and SDK history carry only this fixed acknowledgement. A
// legacy answer with the same text and no evidence remains an ordinary answer.
export async function withManagedWorksheetResult(
  context: Scope,
  runId: string,
  result: ResearchResult,
  prompt?: string,
  exportReport = false
): Promise<ResearchResult> {
  if (
    result.summary !== worksheetLookupPlaceholder ||
    result.responseKind !== "answer" || !prompt
  )
    return result
  if (
    result.runId !== runId ||
    result.target.organizationId !== context.target.organizationId
  )
    throw new ResearchRecoveryError("scope_mismatch")
  const evidence = await readManagedWorksheetEvidence(context, runId)
  if (!evidence) return result
  const varianceReport = await readManagedVarianceReport(context, runId, prompt, evidence, exportReport)
  return varianceReport ? { ...result, summary: varianceSummary(varianceReport), varianceReport } : result
}
