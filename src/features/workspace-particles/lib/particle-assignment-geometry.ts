import { isCanvasGraphParticle } from "./canvas-particle-kinds"
import type { Particle } from "../types"
import { supportsParticleResponsibility } from "./particle-responsibility"

/** Canvas presets reserve their footer inside the footprint. Legacy records extend the original 36px caption. */
export const PARTICLE_CAPTION_HEIGHT = 36
export const PARTICLE_ASSIGNMENT_HEIGHT = 16
export function particleAssignmentHeight(particle: Particle, membership = false) {
  return (supportsParticleResponsibility(particle) || membership) ? PARTICLE_ASSIGNMENT_HEIGHT : 0
}
export function withParticleAssignmentBounds<T extends { width?: number | string; height?: number | string }>(particle: Particle, size: T, membership = false) {
  return typeof size.height === "number" && !isCanvasGraphParticle(particle) ? { ...size, height: size.height + particleAssignmentHeight(particle, membership) } : size
}
export function particleAssignmentCardSize(particle: Particle, size: { width: number; height: number }, membership = false) {
  if (isCanvasGraphParticle(particle)) return size
  return { ...size, height: Math.max(1, size.height - particleAssignmentHeight(particle, membership)) }
}
