import "server-only"

import { z } from "zod"
import type { Json } from "@/lib/supabase"
import { fundingDecisionChoiceSchema, resourceMatchTargetSchema, type FundingDecision } from "../matching-types"
import { matchOpportunity } from "../lib/opportunity-matching"
import { canRecordFundingDecision, fundingDecisionBasis } from "./match-review"
import { resourceMatchContext, resourceMatchRpc } from "./resource-matches"

const decisionInput = z.strictObject({
  target: resourceMatchTargetSchema,
  canvasId: z.uuid().nullable(),
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }),
  choice: fundingDecisionChoiceSchema,
})

export async function decideChatFundingMatch(input: unknown) {
  const request = decisionInput.parse(input)
  const ctx = await resourceMatchContext(request.target, true)
  if (ctx.canvasId !== request.canvasId) throw new Error("Workspace changed. Reopen the comparison.")

  const { matches } = await resourceMatchRpc(ctx, "list")
  const match = matches.find(item => item.id === request.id)
  if (!match || match.status !== "saved" || match.stale) throw new Error("This saved opportunity changed. Reopen the comparison.")
  if (!canRecordFundingDecision(match.assessment, request.choice)) throw new Error("Refresh the official notice before recording a decision.")

  const previous = match.need.decision
  const sameDecision = previous?.actorId === ctx.user.id && previous.choice === request.choice && match.decisionNeedsReview === false
  if (match.updatedAt !== request.updatedAt && !(sameDecision && previous.basedOnUpdatedAt === request.updatedAt))
    throw new Error("This opportunity changed. Reopen the comparison before retrying.")
  if (sameDecision) return { matches: matches.filter(item => item.status === "saved") }

  const decision: FundingDecision = {
    ...fundingDecisionBasis(match.notice, match.need, ctx.resource.revision),
    choice: request.choice,
    actorId: ctx.user.id,
    decidedAt: new Date().toISOString(),
    basedOnUpdatedAt: request.updatedAt,
  }
  const need = { ...match.need, decision }
  const assessment = matchOpportunity(match.notice, need, decision.decidedAt)
  if (!canRecordFundingDecision(assessment, request.choice)) throw new Error("Refresh the official notice before recording a decision.")

  // The existing writer binds this update to the exact source snapshot and
  // takes the same authority locks as other research-review writes.
  const updated = await resourceMatchRpc(ctx, "put", [{ notice: match.notice, need, assessment,
    expectedUpdatedAt: request.updatedAt }] as unknown as Json)
  const confirmed = updated.matches.find(item => item.id === match.id)
  const receipt = confirmed?.need.decision
  if (confirmed?.decisionNeedsReview !== false || !receipt || receipt.basedOnUpdatedAt !== decision.basedOnUpdatedAt || receipt.actorId !== decision.actorId
    || receipt.decidedAt !== decision.decidedAt || receipt.choice !== decision.choice)
    throw new Error("The decision could not be confirmed. Reopen the comparison and retry.")
  return { matches: updated.matches.filter(item => item.status === "saved") }
}
