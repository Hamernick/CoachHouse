import type { Particle, ParticleBatch } from "../types"
import { workspaceNoteContentDiffers } from "./particle-notes"

/** Keep unknown creation receipts immutable when a local draft changes. */
export function particleCreationContentDiffers(left: Particle, right: Particle) {
  if (workspaceNoteContentDiffers(left, right)) return true
  if (left.type !== "activity" || right.type !== "activity") return false
  const a = left.data.widget, b = right.data.widget
  if ((a?.kind === "document" && a.particleKind === "email") || (b?.kind === "document" && b.particleKind === "email")) {
    return a?.kind !== "document" || b?.kind !== "document" || a.particleKind !== b.particleKind ||
      a.source?.kind !== "roadmap" || b.source?.kind !== "roadmap" || a.source.sectionId !== b.source.sectionId
  }
  if (a?.kind === "form" || b?.kind === "form") {
    if (a?.kind !== "form" || b?.kind !== "form") return true
    return left.title !== right.title || (left.description ?? "") !== (right.description ?? "") ||
      JSON.stringify(a.definition) !== JSON.stringify(b.definition)
  }
  if (a?.kind !== "event" || b?.kind !== "event") return false
  return left.title !== right.title || a.startsAt !== b.startsAt ||
    (a.location ?? "") !== (b.location ?? "") || JSON.stringify(a.attendees ?? []) !== JSON.stringify(b.attendees ?? [])
}

export function particleCreationConflict(prepared: Particle | undefined, existing: Particle | undefined, retry: ParticleBatch | null) {
  if (!prepared) return null
  if (existing && particleCreationContentDiffers(prepared, existing))
    return "This Particle was already added with different content. Your edited draft remains in the library."
  const previous = retry?.operations.find(operation => operation.kind === "put_particle" && operation.particle.id === prepared.id)
  if (previous?.kind === "put_particle" && particleCreationContentDiffers(prepared, previous.particle))
    return "An earlier placement is unconfirmed. Use Retry to confirm it first; your edited draft remains in the library."
  return null
}
