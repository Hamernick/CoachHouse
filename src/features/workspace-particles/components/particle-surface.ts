"use client"

import { createContext, useContext } from "react"
import { graphParticleKind } from "../lib/canvas-particle-kinds"
import type { Particle } from "../types"

export const ParticleSurfaceContext = createContext<Particle | null>(null)

export function particleInspectionProps(particle: Particle) {
  return {
    "data-particle-kind": graphParticleKind(particle),
    "data-particle-id": particle.id,
    "data-particle-title": particle.title,
    "data-particle-storage-type": particle.type,
  }
}

export function useParticleSurface() {
  const particle = useContext(ParticleSurfaceContext)
  return (): Partial<ReturnType<typeof particleInspectionProps>> => particle ? particleInspectionProps(particle) : {}
}
