"use client"

import { useRef } from "react"
import { WorkspacePresetResizeControl } from "@/components/workspace/workspace-preset-resize-control"
import { withParticleAssignmentBounds } from "../lib/particle-assignment-geometry"
import { PARTICLE_SIZES, particleFamilyDimensions, resolvedParticleSize, supportedParticleSizes } from "../lib/particle-size"
import type { ParticleNodeData } from "./particle-node"

export function ParticleResizeControl({ id, data, selected }: { selected: boolean; id: string; data: ParticleNodeData }) {
  const { particle, resize } = data
  const current = resolvedParticleSize(particle)
  const choices = supportedParticleSizes(particle).map(value => ({
    value, label: PARTICLE_SIZES[value].label,
    ...withParticleAssignmentBounds(particle, particleFamilyDimensions(particle, value), Boolean(data.memberships)),
  }))
  const start = choices.find(choice => choice.value === current)
  const gesture = useRef<{ controls: NonNullable<typeof resize>; start: NonNullable<typeof start> } | null>(null)
  if (!data.editable || particle.locked || !resize || !start) return null
  return <WorkspacePresetResizeControl title={particle.title} value={current} choices={choices} selected={selected}
    onBegin={() => {
      if (!resize.begin(id, start)) return false
      gesture.current = { controls: resize, start }
      return true
    }}
    onPreview={value => {
      const active = gesture.current
      if (!active) return
      const target = choices.find(choice => choice.value === value) ?? active.start
      const result = active.controls.preview(id, target)
      return value === null || result === value
    }}
    onCancel={() => {
      const active = gesture.current
      gesture.current = null
      if (active) void active.controls.finish(id, active.start, true)
    }}
    onChange={value => {
      const active = gesture.current
      gesture.current = null
      const target = choices.find(choice => choice.value === value)
      if (active) void active.controls.finish(id, target ?? active.start, !target)
    }}
  />
}
