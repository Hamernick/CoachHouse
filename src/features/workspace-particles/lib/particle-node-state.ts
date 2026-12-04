import { isCanvasGraphParticle } from "./canvas-particle-kinds"
import { withParticleAssignmentBounds, particleAssignmentHeight, PARTICLE_CAPTION_HEIGHT } from "./particle-assignment-geometry"
import { particleExpandedDimensions } from "./particle-expansion"
import { Position, type Node } from "@xyflow/react"
import type { ParticleNodeData } from "../components/particle-node"
import type { Particle, ParticleGraph } from "../types"
import { getParticleHandles, particleRegistry } from "./particle-registry"
import {
  particleSizeStyle,
} from "./particle-size"

export function reconcileParticleNode({
  old,
  particle,
  selectedId,
  movable,
  resizing,
  keepPosition,
  data,
}: {
  old?: Node<ParticleNodeData>
  particle: Particle
  selectedId: string | null
  movable: boolean
  resizing: boolean
  keepPosition: boolean
  data: ParticleNodeData
}): Node<ParticleNodeData> {
  const baseStyle: Node<ParticleNodeData>["style"] = resizing ? old?.style : particleSizeStyle(particle, particleRegistry[particle.type].width)
  const expanded = data.expanded && particleExpandedDimensions(particle, { width: Number(baseStyle?.width) || 0, height: Number(baseStyle?.height) || 0 })
  const cardStyle = expanded ? { ...baseStyle, ...expanded } : baseStyle
  const style = resizing ? cardStyle : withParticleAssignmentBounds(particle, cardStyle ?? {}, Boolean(data.memberships))
  const width = typeof style?.width === "number" ? style.width : undefined
  const height = typeof style?.height === "number" ? style.height : undefined
  const footer = particleAssignmentHeight(particle, Boolean(data.memberships)) + (isCanvasGraphParticle(particle) ? PARTICLE_CAPTION_HEIGHT : 0)
  const cardHeight = height ? Math.max(0, height - footer) : undefined
  const outputs = getParticleHandles(particle).outputs
  return {
    id: particle.id,
    // Fixed-size cards can be culled before their first DOM measurement.
    // Native handles replace these semantic endpoints when a card mounts.
    initialWidth: width,
    initialHeight: height,
    handles: width && height ? [
      { id: "in", type: "target", position: Position.Left, x: 0, y: cardHeight! / 2, width: 0, height: 0 },
      ...outputs.map((id, index) => ({ id, type: "source" as const, position: Position.Right, x: width, y: cardHeight! * (index + 1) / (outputs.length + 1), width: 0, height: 0 })),
    ] : undefined,
    type: "workspace-particle",
    ariaLabel: `${particleRegistry[particle.type].label}: ${particle.title}`,
    position: old && keepPosition ? old.position : particle.position,
    measured: old?.measured,
    dragging: old?.dragging,
    resizing: old?.resizing,
    width: resizing ? old?.width : undefined,
    height: resizing ? old?.height : undefined,
    selected: old?.selected ?? particle.id === selectedId,
    data,
    style,
    dragHandle: ".workspace-card-drag-handle",
    draggable: movable && !particle.locked,
    connectable: data.editable,
  }
}

export function visibleParticleIds(graph: ParticleGraph | null) {
  return new Set(
    graph?.particles
      .filter((particle) => !particle.canvasHidden && isCanvasGraphParticle(particle))
      .map((particle) => particle.id)
  )
}
