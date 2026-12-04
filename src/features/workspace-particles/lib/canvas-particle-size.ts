import { canvasDefaultPreset, canvasSupportedPresets, PARTICLE_SIZES } from "@/lib/workspace-canvas/particle-presets"
import { canvasParticleBodiesForKind, type CanvasParticleKind, type ParticleBody } from "./canvas-particle-kinds"

export function canvasParticleSizePolicy(kind: CanvasParticleKind, body: ParticleBody) {
  if (!canvasParticleBodiesForKind(kind).includes(body)) throw new Error(`Invalid size binding for ${kind} (${body}).`)
  return { mode: "grid" as const, defaultSize: canvasDefaultPreset(kind), supportedSizes: canvasSupportedPresets(kind), dimensions: PARTICLE_SIZES }
}
