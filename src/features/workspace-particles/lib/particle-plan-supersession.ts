import type { ParticleGraph } from "../types"
import type { ParticlePlanning, ParticlePlanProposal } from "./particle-plan-schema"
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

/** An author replaces one pending proposal; acceptance and source edits are separate. */
export function proposalSupersessionError(before: ParticleGraph, after: ParticleGraph, id: string,
  proposal: ParticlePlanProposal, updated: ParticlePlanProposal, old: ParticlePlanning, value: ParticlePlanning,
  actorId: string, now: string): string | null {
  const replacement = value?.proposals.find(item => item.id === updated.supersededBy)
  if (proposal.authorId !== actorId || updated.supersededAt !== now ||
      !same(updated, { ...proposal, status: "superseded", supersededBy: replacement?.id, supersededAt: now }) ||
      !replacement || old?.proposals.some(item => item.id === replacement.id) || replacement.supersedesProposalId !== proposal.id ||
      replacement.status !== "pending" || replacement.authorId !== proposal.authorId || replacement.planId !== proposal.planId ||
      replacement.baseRevision !== proposal.baseRevision || !same(old?.plans ?? [], value?.plans ?? []) ||
      value?.proposals.filter(item => item.supersedesProposalId === proposal.id).length !== 1)
    return "Replace the exact author's pending proposal and preserve its history together."
  if (before.particles.some(item => item.id !== id && !same(item, after.particles.find(next => next.id === item.id))))
    return "Replacing a proposal must preserve existing workspace records."
  return null
}
