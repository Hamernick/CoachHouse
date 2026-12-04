import "server-only"
import {withManagedGrantPlan} from "./managed-grant-plan"
import { z } from "zod"
import {
  publicGrantsEvidenceSchema,
  officialGrantUrl,
} from "@/lib/workspace/managed-public-grants"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import type { ResearchResult } from "../research-types"
import { ResearchRecoveryError } from "./research-recovery"

type Scope = {
  user: { id: string }
  target: { organizationId: string }
  canvasId: string | null
}
const receiptSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("absent"), runId: z.uuid() }),
  z.strictObject({
    state: z.literal("recorded"),
    runId: z.uuid(),
    evidence: publicGrantsEvidenceSchema,
  }),
])

/** Derived exclusively from the application tool's immutable terminal receipt.
 * These are dated observations. Reopening a conversation never starts a search. */
export async function withManagedPublicGrantSources(
  context: Scope,
  runId: string,
  result: ResearchResult
): Promise<ResearchResult> {
  const reply = parseManagedFundingReply(result.summary)
  if (
    !reply?.publicNotices ||
    reply.resourceId ||
    reply.references.length ||
    result.responseKind !== "answer"
  )
    return withManagedGrantPlan(context,runId,result)
  if (
    result.runId !== runId ||
    result.target.organizationId !== context.target.organizationId
  )
    throw new ResearchRecoveryError("scope_mismatch")
  const { data, error } = await createSupabaseAdminClient({
    actorId: context.user.id,
    requestTimeoutMs: 10000,
  }).rpc("manage_workspace_ai_grants_evidence", {
    p_action: "read",
    p_id: runId,
    p_org_id: context.target.organizationId,
    p_actor_id: context.user.id,
    p_payload: { canvasId: context.canvasId },
  })
  const receipt = receiptSchema.safeParse(data)
  if (error || !receipt.success || receipt.data.runId !== runId)
    throw new ResearchRecoveryError("verification_unavailable")
  if (receipt.data.state === "absent") return result
  const { notices, observedAt } = receipt.data.evidence
  return {
    ...result,
    sources: notices.map((n) => ({
      kind: "web" as const,
      id: `web:grants-gov:${n.externalId}`,
      href: officialGrantUrl(n.externalId),
      title: n.title.slice(0, 240),
      revision: n.sourceRevision,
      checkedAt: observedAt,
    })),
  }
}
