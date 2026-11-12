import type { Particle, ParticleGraph, ParticleOperation } from "../types"
import type { ParticlePlanProposal } from "./particle-plan-schema"
import { getParticleNotes } from "./particle-notes"

/** Build source mutations from the captured proposal, never from fresh model output. */
export function proposalNoteEditOperations(graph: ParticleGraph, proposal: ParticlePlanProposal): ParticleOperation[] {
  return (proposal.noteEdits ?? []).map(edit => {
    const particle = graph.particles.find(item => item.id === edit.particleId)
    const note = particle && getParticleNotes(particle)
    if (!particle || particle.type !== "activity" || note?.kind !== "workspace" || note.html !== undefined)
      throw new Error("This note can no longer be revised here. Open its current editor.")
    if (particle.revision !== edit.expectedRevision)
      throw new Error("A proposed note changed. Review a fresh proposal before accepting.")
    return { kind: "put_particle", expectedRevision: edit.expectedRevision, particle: {
      ...particle, data: { ...particle.data, widget: { kind: "notes", source: { ...note, content: edit.content } } },
    } }
  })
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

/** Compare the whole canonical record; only the reviewed body and writer stamps may change. */
export function proposalNoteAcceptanceError(before: ParticleGraph, after: ParticleGraph, proposal: ParticlePlanProposal, now: string): string | null {
  let operations: ParticleOperation[]
  try { operations = proposalNoteEditOperations(before, proposal) }
  catch (error) { return error instanceof Error ? error.message : "Proposed notes could not be verified." }
  for (const operation of operations) {
    if (operation.kind !== "put_particle") continue
    const prior = before.particles.find(item => item.id === operation.particle.id)!
    const next = after.particles.find(item => item.id === operation.particle.id)
    const expected = operation.particle
    const note = getParticleNotes(expected), previousNote = getParticleNotes(prior)
    if (expected.type !== "activity" || note?.kind !== "workspace" || previousNote?.kind !== "workspace")
      return "Proposed note source changed."
    const committed: Particle = { ...expected, revision: after.revision, createdAt: prior.createdAt, updatedAt: now,
      data: { ...expected.data, widget: { kind: "notes", source: { ...note,
        contentEditedAt: note.content !== previousNote.content ? now : previousNote.contentEditedAt ?? prior.updatedAt,
      } } },
    }
    if (!same(next, committed)) return "Accept the exact reviewed note bodies and plan together. Other note fields must stay unchanged."
  }
  return null
}

export function proposalNoteStagingError(before: ParticleGraph, after: ParticleGraph, proposal: ParticlePlanProposal, baseMembers: readonly string[] | undefined, validateSource = true): string | null {
  if (!(proposal.noteEdits?.length)) return null
  if (validateSource && (!baseMembers || proposal.noteEdits.some(edit => !baseMembers.includes(edit.particleId))))
    return "Note revisions require existing members of the accepted plan."
  try { if (validateSource) proposalNoteEditOperations(before, proposal) }
  catch (error) { return error instanceof Error ? error.message : "Proposed notes could not be verified." }
  for (const edit of proposal.noteEdits) {
    const prior = before.particles.find(item => item.id === edit.particleId)
    const next = after.particles.find(item => item.id === edit.particleId)
    if (!same(prior && getParticleNotes(prior), next && getParticleNotes(next)))
      return "Proposing or rejecting note changes must leave the current bodies unchanged."
  }
  return null
}
