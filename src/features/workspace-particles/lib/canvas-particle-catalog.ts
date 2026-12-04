import { CANVAS_PARTICLE_KINDS, canvasParticleBodiesForKind, type CanvasParticleKind } from "./canvas-particle-kinds"
import { canvasParticleSizePolicy } from "./canvas-particle-size"
import { describeParticleContent } from "./particle-content-contract"
import { PARTICLE_PRESETS } from "./particle-presets"

/** Static definitions contain no workspace data. Access to an instance is checked by its writer. */
export function describeCanvasParticleKind(kind: CanvasParticleKind) {
  return {
    kind,
    presets: PARTICLE_PRESETS.filter(preset => preset.kind === kind).map(({ id, label }) => ({ id, label })),
    sources: canvasParticleBodiesForKind(kind).map(body => ({
      body,
      sizing: canvasParticleSizePolicy(kind, body),
      content: describeParticleContent(kind, body),
    })),
  }
}

export function getCanvasParticleCatalog() {
  return { version: 1 as const, kinds: CANVAS_PARTICLE_KINDS.map(describeCanvasParticleKind) }
}
