import "server-only"
import { formDefinitionSchema } from "@/features/organization-forms"
import { planFromProposal } from "@/features/workspace-particles"
import type { ResearchTarget } from "../research-types"
import type { ResearchContext } from "./research-context"

/** Pending work is selected explicitly; it never becomes an accepted graph plan. */
export function researchSelectedPlan(context: ResearchContext, target: ResearchTarget = context.target, allowReviewed = false) {
  if (target.mode === "new_objective" || !target.plan) {
    if (target.proposalId) throw new Error("Select the pending proposal's plan.")
    return undefined
  }
  const planning = context.objective?.data.planning
  const accepted = planning?.plans.find(plan => plan.id === target.plan!.id)
  if (!target.proposalId) return accepted
  const proposal = planning?.proposals.find(value => value.id === target.proposalId)
  if (!proposal || proposal.authorId !== context.user.id || proposal.planId !== target.plan.id ||
      (!allowReviewed && (proposal.status !== "pending" || (accepted?.revision ?? null) !== proposal.baseRevision)))
    throw new Error("This pending proposal changed. Reopen the current proposal.")
  if (!allowReviewed && proposal.noteEdits?.some(edit => {
    const note = context.graph.particles.find(item => item.id === edit.particleId)
    return context.inaccessibleParticleIds?.has(`particle:${edit.particleId}`) || note?.revision !== edit.expectedRevision ||
      note.type !== "activity" || note.data.widget?.kind !== "notes" || note.data.widget.source.kind !== "workspace" || note.data.widget.source.html !== undefined
  })) throw new Error("A pending note changed or is unavailable. Reopen the current note before refining.")
  if (!allowReviewed && proposal.formEdits?.some(edit => {
    const form = context.graph.particles.find(item => item.id === edit.particleId)
    return context.inaccessibleParticleIds?.has(`particle:${edit.particleId}`) || form?.revision !== edit.expectedRevision ||
      form.type !== "activity" || form.data.source || form.data.widget?.kind !== "form" || JSON.stringify(formDefinitionSchema.parse(form.data.widget.definition)) !== JSON.stringify(edit.before)
  })) throw new Error("A pending form changed or is unavailable. Reopen its current editor.")
  return planFromProposal(proposal)
}
