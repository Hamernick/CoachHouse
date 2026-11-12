import type { ParticleGraph, ParticleOperation } from "../types"
import type { ParticlePlanProposal } from "./particle-plan-schema"
import { formDefinitionSchema } from "@/features/organization-forms"

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

/** Canonical board operations preserve title, identity and every non-definition field. */
export function proposalFormEditOperations(graph: ParticleGraph, proposal: Pick<ParticlePlanProposal, "formEdits">): ParticleOperation[] {
  return (proposal.formEdits ?? []).map(edit => {
    const particle = graph.particles.find(item => item.id === edit.particleId)
    if (particle?.type !== "activity" || particle.data.source || particle.data.widget?.kind !== "form" ||
        particle.revision !== edit.expectedRevision || !same(formDefinitionSchema.parse(particle.data.widget.definition), formDefinitionSchema.parse(edit.before)))
      throw new Error("This form changed or is unavailable. Reopen its current editor.")
    const definition = formDefinitionSchema.parse(edit.definition)
    if (definition.questions.some(question => {
      const original = edit.before.questions.find(value => value.id === question.id)
      return original && original.type !== question.type
    })) throw new Error("Keep existing question types. Use the form editor for type conversions.")
    return { kind: "put_particle", expectedRevision: edit.expectedRevision,
      particle: { ...particle, data: { ...particle.data, widget: { ...particle.data.widget, definition } } } }
  })
}

export function proposalFormStagingError(before: ParticleGraph, after: ParticleGraph, proposal: ParticlePlanProposal, members: readonly string[] | undefined, validateSource = true): string | null {
  if (!proposal.formEdits?.length) return null
  if (validateSource && proposal.formEdits.some(edit => !members?.includes(edit.particleId)))
    return "Form revisions require existing plan members."
  try { if (validateSource) proposalFormEditOperations(before, proposal) }
  catch (error) { return error instanceof Error ? error.message : "Form source unavailable." }
  for (const edit of proposal.formEdits) {
    if (!same(before.particles.find(item => item.id === edit.particleId), after.particles.find(item => item.id === edit.particleId)))
      return "Proposing or rejecting form edits must leave the saved form unchanged."
  }
  return null
}

export function proposalFormAcceptanceError(before: ParticleGraph, after: ParticleGraph, proposal: ParticlePlanProposal, now: string): string | null {
  try {
    for (const operation of proposalFormEditOperations(before, proposal)) {
      if (operation.kind !== "put_particle") continue
      const expected = { ...operation.particle, revision: after.revision, updatedAt: now }
      if (!same(after.particles.find(item => item.id === expected.id), expected))
        return "Accept the exact reviewed form and plan together. Other form fields must stay unchanged."
    }
  } catch (error) { return error instanceof Error ? error.message : "Form source unavailable." }
  return null
}

/** Form-specific staging/review checks keep the shared planning authority bounded. */
export function particleFormPlanningPermissionError(before: ParticleGraph, after: ParticleGraph, now: string): string | null {
  for (const objective of after.particles) {
    if (objective.type !== "objective") continue
    const prior = before.particles.find(item => item.id === objective.id)
    const previous = prior?.type === "objective" ? prior.data.planning : undefined
    for (const proposal of objective.data.planning?.proposals ?? []) {
      const old = previous?.proposals.find(item => item.id === proposal.id)
      if (same(old, proposal) || proposal.status === "superseded") continue
      const base = previous?.plans.find(item => item.id === proposal.planId)
      const superseded = previous?.proposals.find(item => item.id === proposal.supersedesProposalId)
      const members = [...(base?.particleIds ?? []), ...(superseded?.particleIds ?? [])]
      if (proposal.status === "pending") {
        const error = proposalFormStagingError(before, after, proposal, members)
        if (error) return error
        continue
      }
      if (!same(proposal.formEdits, old?.formEdits)) return "Review the saved form changes before accepting or rejecting them."
      if (proposal.status === "rejected") {
        const error = proposalFormStagingError(before, after, proposal, undefined, false)
        if (error) return error
        continue
      }
      if (proposal.formEdits?.some(edit => !members.includes(edit.particleId))) return "Form revisions require existing plan members."
      const error = proposalFormAcceptanceError(before, after, proposal, now)
      if (error) return error
    }
  }
  return null
}
