import type { Particle } from "../types"
import { getParticleDocument } from "./particle-file"
import { getParticleImage } from "./particle-image"
import { type ParticleLibraryDocument } from "./particle-library-document"

function sourceKey(source: NonNullable<ParticleLibraryDocument["source"]>) {
  switch (source.kind) {
    case "upload": return ["upload", source.documentKind]
    case "drive": case "policy": case "workspace_note": return [source.kind, source.id]
    case "roadmap_drive": return [source.kind, source.sectionId, source.fileId]
    case "roadmap": return [source.kind, source.sectionId]
    case "module_note": return [source.kind, source.moduleId]
    case "organization_note": return [source.kind, source.organizationId, source.noteId]
  }
}

export function filesImageKey(reference: ParticleLibraryDocument) {
  return JSON.stringify(reference.source ? sourceKey(reference.source) : ["file", reference.fileId])
}

export function findFilesImage(particles: readonly Particle[], reference: ParticleLibraryDocument) {
  const key = filesImageKey(reference)
  const matches = particles.filter(particle => {
    const image = getParticleImage(particle)
    if (image) return image.fileId === reference.fileId
    const file = getParticleDocument(particle)
    if (file?.format !== "image") return false
    return file.source ? JSON.stringify(sourceKey(file.source)) === key : file.fileId === reference.fileId
  })
  return matches.find(particle => !particle.canvasHidden) ?? matches[0]
}

// A stable canvas/source ID makes simultaneous first clicks converge on one placement.
export async function filesImagePlacementId(org: string, canvas: string | null | undefined, source: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    JSON.stringify(["files-image", org, canvas ?? "default", source])
  )))
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("")
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-")
}
