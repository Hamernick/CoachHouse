import type { Node } from "@xyflow/react"
import type { Particle } from "@/features/workspace-particles/client"

export type WorkParticleView = {
  open: string | null
  hover: { id: string; position: { x: number; y: number } } | null
}
export const closedWorkView: WorkParticleView = { open: null, hover: null }

export function projectWorkParticles<N extends Node>(nodes: N[], particles: readonly Particle[], view: WorkParticleView) {
  const managed = new Set<string>()
  const visible = new Set<string>()
  const preview = new Set<string>()
  for (const item of particles) {
    if (item.type !== "objective" || item.status === "done") continue
    const members = [item.id, ...(item.data.planning?.plans ?? []).flatMap(plan => plan.particleIds)]
    for (const id of members) {
      managed.add(id)
      if (item.id === view.open) visible.add(id)
      if (item.id === view.hover?.id) preview.add(id)
    }
  }
  const root = view.hover && nodes.find(node => node.id === view.hover?.id)
  return nodes.map(node => {
    if (!managed.has(node.id) || node.hidden) return node
    if (visible.has(node.id)) return { ...node, className: [node.className, "work-particle-open"].filter(Boolean).join(" ") }
    if (root && view.hover && preview.has(node.id)) {
      return { ...node, draggable: false, selectable: false, connectable: false, focusable: false,
        style: { ...node.style, pointerEvents: "none" as const },
        position: { x: view.hover.position.x + node.position.x - root.position.x, y: view.hover.position.y + node.position.y - root.position.y } }
    }
    return { ...node, hidden: true }
  })
}
