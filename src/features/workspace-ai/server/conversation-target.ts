import "server-only"
import { researchTargetSchema, type ResearchTarget } from "../research-types"
import type { ResearchContext } from "./research-context"
import { ResearchRecoveryError } from "./research-recovery"
import { z } from "zod"
import { formSourceSchema, parseFormSourceResult } from "@/features/organization-forms"
import { researchFormCreateTargetSchema, researchFormEditTargetSchema, researchFormProposalSchema, researchFormTargetSchema, type ResearchFormTarget } from "../research-types"
import { researchConversationLinkSchema } from "../lib/research-conversation"
import { researchFormCommand } from "../lib/research-contract"

/** Stored target envelope for P01 admission. Actor/conversation are server-owned;
 * the external target schema rejects them. Not admitted by the live run schema yet. */
const formRunIdentity = { kind: z.literal("particle_research"), userId: z.uuid(), conversation: researchConversationLinkSchema }
export const researchFormRunTargetSchema = z.discriminatedUnion("mode", [
  researchFormCreateTargetSchema.extend(formRunIdentity), researchFormEditTargetSchema.safeExtend(formRunIdentity),
])
type FormRunTarget = z.infer<typeof researchFormRunTargetSchema>

/** Call only with a canonical receipt and current source independently read under
 * current actor authority. Unconfirmed/denied writes never advance the target. */
export function appliedResearchFormTarget(input: unknown, receipt: unknown, currentSource: unknown): ResearchFormTarget {
  const proposal = researchFormProposalSchema.parse(input)
  const confirmed = parseFormSourceResult(researchFormCommand(proposal), receipt)
  const source = formSourceSchema.parse(currentSource)
  if (!("formId" in confirmed) || confirmed.formId !== source.formId) throw new ResearchRecoveryError("scope_mismatch")
  return researchFormEditTargetSchema.parse({ schemaVersion: 2, mode: "edit_form",
    organizationId: proposal.target.organizationId, canvasId: proposal.target.canvasId,
    source: { schemaVersion: 1, kind: "workspace_form", organizationId: proposal.target.organizationId, id: source.formId },
    sourceRevision: source.revision })
}

/** Mirrors the existing parent-lock/CAS rules; SQL must enforce them atomically.
 * Access and chat deletion are checked before reading parent/draft/receipt data.
 * Parent status is terminal before branching. Unknown attempted writes cannot
 * fork a new operation; recover the original receipt first. */
export function assertResearchFormConversation(runId: string, rawTarget: unknown, parent?: {
  runId: string; target: FormRunTarget; status: string; draftRevision: number; attempted: boolean;
  application?: { proposal: unknown; receipt: unknown; currentSource: unknown };
}) {
  z.uuid().parse(runId)
  const target = researchFormRunTargetSchema.parse(rawTarget), link = target.conversation
  if (!parent) {
    if (link.id !== runId || link.parentId !== null || link.turn !== 1 || link.draftRevision !== 0)
      throw new ResearchRecoveryError("conversation_changed")
    return target
  }
  const previous = researchFormRunTargetSchema.parse(parent.target)
  if (runId === parent.runId || link.parentId !== parent.runId || link.id !== previous.conversation.id ||
      link.turn !== previous.conversation.turn + 1 || link.draftRevision !== parent.draftRevision ||
      target.userId !== previous.userId || target.organizationId !== previous.organizationId || target.canvasId !== previous.canvasId ||
      !["succeeded", "failed", "canceled"].includes(parent.status) ||
      (parent.application && parent.status !== "succeeded") || (parent.attempted && !parent.application))
    throw new ResearchRecoveryError("conversation_changed")
  const { kind: _kind, userId: _userId, conversation: _conversation, ...previousTarget } = previous
  const { kind: _nextKind, userId: _nextUserId, conversation: _nextConversation, ...nextTarget } = target
  const previousBinding = researchFormTargetSchema.parse(previousTarget)
  if (parent.application) {
    const proposal = researchFormProposalSchema.parse(parent.application.proposal)
    if (proposal.runId !== parent.runId || JSON.stringify(proposal.target) !== JSON.stringify(previousBinding))
      throw new ResearchRecoveryError("scope_mismatch")
  }
  const expected = parent.application
    ? appliedResearchFormTarget(parent.application.proposal, parent.application.receipt, parent.application.currentSource)
    : previousBinding
  if (JSON.stringify(expected) !== JSON.stringify(researchFormTargetSchema.parse(nextTarget)))
    throw new ResearchRecoveryError("conversation_changed")
  return target
}

/** A chat may revise only the saved plan descended from its own applied run. */
export function savedConversationPlan(context: ResearchContext, runId: string) {
  for (const objective of context.graph.particles) {
    if (objective.type !== "objective") continue
    const planning = objective.data.planning
    const origin = planning?.proposals.find(proposal => proposal.researchRunId === runId)
    if (origin && origin.status !== "accepted") return { objective, plan: null }
    const plan = planning?.plans.find(plan => plan.researchRunId === runId || plan.id === origin?.planId)
    if (plan) return { objective, plan }
    if (origin) return { objective, plan: null }
  }
  return null
}

export function storedConversationTarget(context: ResearchContext, raw: {
  target: ResearchTarget & { userId?: string; canvasId?: string | null; conversation?: unknown }
}) {
  if (!raw.target.conversation || raw.target.organizationId !== context.target.organizationId ||
      raw.target.userId !== context.user.id || raw.target.canvasId !== context.canvasId)
    throw new ResearchRecoveryError("scope_mismatch")
  const { organizationId, revision, objectiveId, plan, proposalId } = raw.target
  return researchTargetSchema.parse(raw.target.mode === "new_objective"
    ? { mode: "new_objective", organizationId, canvasId: raw.target.canvasId, revision }
    : { organizationId, objectiveId, revision, ...(plan ? { plan } : {}), ...(proposalId ? { proposalId } : {}) })
}

export function nextConversationTarget(context: ResearchContext, runId: string, target: ResearchTarget): ResearchTarget {
  const saved = savedConversationPlan(context, runId)
  if (!saved) return target
  if (!saved.plan) {
    const proposal = saved.objective.data.planning?.proposals.find(value => value.researchRunId === runId)
    const base = saved.objective.data.planning?.plans.find(plan => plan.id === proposal?.planId)
    if (proposal?.status === "pending" && proposal.authorId === context.user.id && (base?.revision ?? null) === proposal.baseRevision)
      return { organizationId: context.target.organizationId, objectiveId: saved.objective.id, revision: saved.objective.revision,
        plan: { id: proposal.planId, revision: proposal.baseRevision ?? 0 }, proposalId: proposal.id }
    throw new ResearchRecoveryError("conversation_changed")
  }
  return { organizationId: context.target.organizationId, objectiveId: saved.objective.id,
    revision: saved.objective.revision, plan: { id: saved.plan.id, revision: saved.plan.revision } }
}
