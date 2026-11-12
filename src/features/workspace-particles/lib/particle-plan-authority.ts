import { particleFormPlanningPermissionError } from "./particle-plan-form-edits"
import { proposalSupersessionError } from "./particle-plan-supersession"
import type { ParticleGraph } from "../types"
import { proposalNoteAcceptanceError, proposalNoteStagingError } from "./particle-plan-note-edits"

export type PlanningActor = { userId: string; isOrganizationOwner: boolean }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Runs inside the authenticated board writer on every CAS retry, never only in UI.
export function particlePlanningPermissionError(before: ParticleGraph, after: ParticleGraph, actor: PlanningActor | undefined, now: string): string | null {
  const formError = particleFormPlanningPermissionError(before, after, now)
  if (formError) return formError
  const objectives = new Set([...before.particles, ...after.particles].filter(item => item.type === "objective").map(item => item.id))
  for (const id of objectives) {
    const previous = before.particles.find(item => item.id === id)
    const next = after.particles.find(item => item.id === id)
    if (previous?.type === "objective" && !next && ((previous.data.planning?.plans.length ?? 0) > 0 || (previous.data.planning?.proposals.length ?? 0) > 0)) {
      if (!actor?.isOrganizationOwner) return "Only the organization owner can delete objectives."
      continue
    }
    if (next?.type === "objective") {
      const prior = previous?.type === "objective" ? previous : undefined
      if (prior?.status === next.status && !same(prior?.data.outcomeConfirmation, next.data.outcomeConfirmation)) return "Outcome confirmation is server-owned. Reopen and confirm the outcome."
      if ((prior ? prior.status !== next.status : next.status !== "backlog") || !same(prior?.data.progress, next.data.progress)) {
        if (!actor?.isOrganizationOwner) return "Only the organization owner can change objective progress or confirm its outcome."
        if (prior?.data.source || next.data.source) return "Edit objective progress at its source."
      }
    }
    const old = previous?.type === "objective" ? previous.data.planning : undefined
    const value = next?.type === "objective" ? next.data.planning : undefined
    if (same(old, value)) continue
    if (!actor) return "Planning changes require an authenticated organization member."
    if (!actor.isOrganizationOwner && !same(old?.plans ?? [], value?.plans ?? []))
      return "Only the organization owner can change the accepted plan. Submit a proposal."
    for (const plan of old?.plans ?? []) {
      const updated = value?.plans.find(item => item.id === plan.id)
      if (updated && updated.researchRunId !== plan.researchRunId) {
        const acceptedRevision = Boolean(updated.researchRunId) && old?.proposals.some(proposal => proposal.planId === plan.id && proposal.status === "pending" &&
          proposal.baseRevision === plan.revision && proposal.researchRunId === updated.researchRunId &&
          value?.proposals.some(review => review.id === proposal.id && review.status === "accepted"))
        if (!acceptedRevision) return "An accepted plan's research origin cannot be changed."
      }
    }
    for (const proposal of old?.proposals ?? []) {
      const updated = value?.proposals.find(item => item.id === proposal.id)
      if (!updated) return "Proposal history cannot be removed."
      if (same(updated, proposal)) continue
      if (proposal.status !== "pending") return "Reviewed proposals cannot be changed."
      if (updated.authorId !== proposal.authorId || updated.createdAt !== proposal.createdAt || updated.planId !== proposal.planId || updated.baseRevision !== proposal.baseRevision || updated.researchRunId !== proposal.researchRunId || updated.supersedesProposalId !== proposal.supersedesProposalId)
        return "Proposal authorship, research origin, and base revision cannot be changed."
      if (!actor.isOrganizationOwner && proposal.authorId !== actor.userId)
        return "Only the author or organization owner can edit this proposal."
      if (updated.status === "superseded") {
        const error = proposalSupersessionError(before, after, id, proposal, updated, old!, value!, actor.userId, now)
        if (error) return error
        continue
      }
      if (updated.status === "pending") {
        const error = proposalNoteStagingError(before, after, updated, [...(old?.plans.find(item => item.id === proposal.planId)?.particleIds ?? []), ...(old?.proposals.find(item => item.id === proposal.supersedesProposalId && item.status === "superseded")?.particleIds ?? [])])
        if (error) return error
        continue
      }
      if (!actor.isOrganizationOwner || updated.reviewedBy !== actor.userId || updated.reviewedAt !== now)
        return "Only the organization owner can review proposals."
      if (!same(updated.noteEdits, proposal.noteEdits)) return "Review the saved note changes before accepting or rejecting them."
      if (updated.status === "rejected") {
        const error = proposalNoteStagingError(before, after, proposal, undefined, false)
        if (error) return error
        continue
      }
      const base = old?.plans.find(item => item.id === proposal.planId)
      if ((base?.revision ?? null) !== proposal.baseRevision)
        return "The accepted plan changed. Create a fresh proposal before accepting."
      const accepted = value?.plans.find(item => item.id === proposal.planId)
      if (!accepted || accepted.title !== updated.title || !same(accepted.particleIds, updated.particleIds) || !same(accepted.optionalParticleIds, updated.optionalParticleIds) || !same(accepted.assignments, updated.assignments) || !same(accepted.links, updated.links) || !same(accepted.sources, updated.sources) || accepted.researchRunId !== updated.researchRunId || accepted.summary !== updated.summary)
        return "Accept the proposal and its plan changes together."
      if (proposal.noteEdits?.some(edit => !base?.particleIds.includes(edit.particleId) && !old?.proposals.find(item => item.id === proposal.supersedesProposalId && item.status === "superseded")?.particleIds.includes(edit.particleId)))
        return "Note revisions require existing members of the accepted plan."
      const noteError = proposalNoteAcceptanceError(before, after, proposal, now)
      if (noteError) return noteError
    }
    for (const proposal of value?.proposals ?? []) {
      if (old?.proposals.some(item => item.id === proposal.id)) continue
      if (proposal.status !== "pending" || proposal.authorId !== actor.userId)
        return "New proposals must be pending and belong to their author."
      const base = old?.plans.find(item => item.id === proposal.planId)
      if ((base?.revision ?? null) !== proposal.baseRevision)
        return "The plan changed. Refresh before submitting your proposal."
      const prior = proposal.supersedesProposalId ? old?.proposals.find(item => item.id === proposal.supersedesProposalId) : undefined
      if (proposal.supersedesProposalId && (!prior || prior.status !== "pending" || prior.authorId !== actor.userId ||
          prior.planId !== proposal.planId || prior.baseRevision !== proposal.baseRevision ||
          value?.proposals.find(item => item.id === prior.id)?.supersededBy !== proposal.id ||
          value?.proposals.find(item => item.id === prior.id)?.status !== "superseded"))
        return "The pending proposal changed. Reopen it before replacing it."
      const noteError = proposalNoteStagingError(before, after, proposal, [...(base?.particleIds ?? []), ...(prior?.particleIds ?? [])])
      if (noteError) return noteError
    }
  }
  return null
}
