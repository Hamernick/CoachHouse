import { canvasDefaultPreset, canvasPresetDimensions, canvasSupportedPresets, PARTICLE_SIZES, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
export { PARTICLE_SIZES, PARTICLE_SIZE_NAMES, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { resolvePresetDrag } from "@/lib/workspace-canvas/resolve-preset-drag"
import { graphParticleKind, isCanvasGraphParticle, isCanvasParticleKind, type CanvasParticleKind } from "./canvas-particle-kinds"
import type { Particle } from "../types"

// Kept independent of registry/schema to avoid circular runtime imports.
export const PARTICLE_SIZE_SUPPORT = {
  objective: {
    supportedSizes: ["small", "medium", "large"],
    defaultSize: "medium",
  },
  activity: {
    supportedSizes: ["small", "medium", "large", "extra_large"],
    defaultSize: "medium",
  },
  calendar: {
    supportedSizes: ["medium", "large", "extra_large"],
    defaultSize: "large",
  },
  people: {
    supportedSizes: ["small", "medium", "large"],
    defaultSize: "medium",
  },
  decision: { supportedSizes: ["medium", "large"], defaultSize: "medium" },
  metric: {
    supportedSizes: ["small", "medium", "large"],
    defaultSize: "small",
  },
  workflow: {
    supportedSizes: ["medium", "large", "extra_large"],
    defaultSize: "large",
  },
  finance: {
    supportedSizes: ["small", "medium", "large"],
    defaultSize: "medium",
  },
} satisfies Record<
  string,
  { supportedSizes: readonly ParticleSize[]; defaultSize: ParticleSize }
>
export function graphKindSizeSupport(kind: CanvasParticleKind | ReturnType<typeof graphParticleKind>): {
  supportedSizes: readonly ParticleSize[]
  defaultSize: ParticleSize
} {
  if (isCanvasParticleKind(kind)) return { supportedSizes: canvasSupportedPresets(kind), defaultSize: canvasDefaultPreset(kind) }
  if (Object.hasOwn(PARTICLE_SIZE_SUPPORT, kind))
    return PARTICLE_SIZE_SUPPORT[kind as keyof typeof PARTICLE_SIZE_SUPPORT]
  return {
    supportedSizes: PARTICLE_SIZE_SUPPORT.activity.supportedSizes,
    defaultSize: ["image", "document", "data_view", "notes", "form", "event"].includes(kind) ? "large" : "medium",
  }
}

export function supportedParticleSizes(particle: Particle): readonly ParticleSize[] {
  return graphKindSizeSupport(graphParticleKind(particle)).supportedSizes
}
export function resolvedParticleSize(particle: Particle) {
  return particle.size ?? graphKindSizeSupport(graphParticleKind(particle)).defaultSize
}

export function particleFamilyDimensions(_particle: Particle, size: ParticleSize) {
  return canvasPresetDimensions(size)
}
export function nearestParticleSize(
  dimensions: { width: number; height: number },
  supported: readonly ParticleSize[]
): ParticleSize {
  if (!supported.length)
    throw new Error("A Particle must support at least one size.")
  return supported.reduce((best, size) => {
    const distance = (family: ParticleSize) => {
      const target = PARTICLE_SIZES[family]
      return Math.hypot(
        (dimensions.width - target.width) / target.width,
        (dimensions.height - target.height) / target.height
      )
    }
    return distance(size) < distance(best) ? size : best
  })
}
export function resolveParticleResize(
  start: { width: number; height: number },
  end: { width: number; height: number },
  supported: readonly ParticleSize[],
  directional = true
): ParticleSize | null {
  const dx = end.width - start.width
  const dy = end.height - start.height
  if (Math.hypot(dx, dy) < 24) return null
  if (directional) {
    const choices = supported.map(value => ({ value, ...PARTICLE_SIZES[value] }))
    const origin = choices.find(choice => Math.abs(choice.width - start.width) <= 1 && Math.abs(choice.height - start.height) <= 1)
    if (origin) return resolvePresetDrag(choices, origin, dx, dy).value
  }
  return nearestParticleSize(end, supported)
}
export function particleSizeStyle(particle: Particle, legacyWidth: number) {
  if (particle.size || isCanvasGraphParticle(particle)) return particleFamilyDimensions(particle, resolvedParticleSize(particle))
  return { width: particle.width ?? legacyWidth }
}

export const PARTICLE_SIZE_LAYOUTS = {
  small: { variant: "essential", previewLimit: 0 },
  medium: { variant: "summary", previewLimit: 2 },
  large: { variant: "details", previewLimit: 6 },
  extra_large: { variant: "overview", previewLimit: 12 },
} as const
