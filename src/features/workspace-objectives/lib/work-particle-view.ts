import type { Node, Rect, XYPosition } from "@xyflow/react"
import type { Particle } from "@/features/workspace-particles/client"
import { isWorkItem } from "./particle-objective-order"

export type WorkAnchor = { id: string; position: XYPosition; frame?: Rect; obstacles?: Rect[] }
export type WorkParticleView = { open: WorkAnchor[]; hover: WorkAnchor | null }
export const closedWorkView: WorkParticleView = { open: [], hover: null }

export function toggleWork(view: WorkParticleView, anchor: WorkAnchor): WorkParticleView {
  return { open: view.open.some(item => item.id === anchor.id)
    ? view.open.filter(item => item.id !== anchor.id)
    : [...view.open, view.hover?.id === anchor.id ? view.hover : anchor], hover: null }
}

const gap = 36
function bounds(node: Node): Rect {
  return { ...node.position, width: node.measured?.width ?? node.width ?? node.initialWidth ?? (typeof node.style?.width === "number" ? node.style.width : 280),
    height: node.measured?.height ?? node.height ?? node.initialHeight ?? (typeof node.style?.height === "number" ? node.style.height : 200) }
}
function collides(a: Rect, b: Rect) {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap && a.y + a.height + gap > b.y
}
function place(box: Rect, occupied: Rect[], frame?: Rect) {
  const hits = occupied.filter(other => collides(box, other))
  if (!hits.length) return box
  const candidates = [
    { ...box, y: Math.max(...hits.map(b => b.y + b.height)) + gap },
    { ...box, y: Math.min(...hits.map(b => b.y)) - box.height - gap },
    { ...box, x: Math.max(...hits.map(b => b.x + b.width)) + gap },
    { ...box, x: Math.min(...hits.map(b => b.x)) - box.width - gap },
  ]
  const score = (r: Rect) => Math.hypot(r.x - box.x, r.y - box.y) + (frame ? 3 * (
    Math.max(0, frame.y - r.y, r.y + r.height - frame.y - frame.height) +
    Math.max(0, frame.x - r.x, r.x + r.width - frame.x - frame.width)) : 0)
  for (const candidate of candidates.sort((a,b) => score(a) - score(b))) {
    if (!occupied.some(other => collides(candidate, other))) return candidate
  }
  let next = box
  for (;;) {
    const blockers = occupied.filter(other => collides(next, other))
    if (!blockers.length) return next
    next = { ...next, y: Math.max(...blockers.map(b => b.y + b.height)) + gap }
  }
}

export function projectWorkParticles<N extends Node>(nodes: N[], particles: readonly Particle[], view: WorkParticleView,
  extra: readonly Node[] = [], dragged: ReadonlySet<string> = new Set()) {
  const work = particles.filter(isWorkItem).filter(particle => !particle.canvasPinned).filter(particle => particle.type === "activity" || particle.status !== "done")
  const managed = new Set(work.flatMap(p => [p.id, ...(p.type === "objective" ? p.data.planning?.plans ?? [] : []).flatMap(plan => plan.particleIds)]))
  const byId = new Map(nodes.filter(n => !n.hidden).map(n => [n.id,n]))
  const positioned = new Map<string, Rect>()
  const pinned = new Set<string>()
  const occupied = [...nodes.filter(n => !managed.has(n.id) || dragged.has(n.id)), ...extra].filter(n => !n.hidden).map(bounds)
  for (const anchor of [...view.open, ...(view.hover ? [view.hover] : [])]) {
    const root = work.find(p => p.id === anchor.id && p.status !== "done")
    if (!root || !byId.has(root.id)) continue
    const plans = root.type === "objective" ? root.data.planning?.plans ?? [] : []
    const ids = new Set([root.id, ...plans.flatMap(plan => plan.particleIds)].filter(id => byId.has(id)))
    const links = plans.flatMap(plan => plan.links ?? [])
    const blockers = [...occupied, ...(anchor.obstacles ?? [])]
    while (ids.size) {
      const id = [...ids].find(key => !links.some(edge => edge.target === key && ids.has(edge.source))) ?? ids.values().next().value!
      ids.delete(id)
      if (anchor !== view.hover) pinned.add(id)
      if (positioned.has(id)) continue
      const parents = links.filter(edge => edge.target === id).flatMap(edge => positioned.get(edge.source) ?? [])
      if (!parents.length && id !== root.id && positioned.has(root.id)) parents.push(positioned.get(root.id)!)
      const origin = parents.length ? { x: Math.max(...parents.map(b => b.x + b.width)) + gap * 2,
        y: parents.reduce((sum,b) => sum + b.y, 0) / parents.length } : anchor.position
      const node = byId.get(id)!
      const box = dragged.has(id) || node.dragging ? bounds(node) : place({ ...bounds(node), ...origin }, blockers, anchor.frame)
      positioned.set(id, box); occupied.push(box); blockers.push(box)
    }
  }
  return nodes.map(node => {
    if (!managed.has(node.id) || node.hidden) return node
    const box = positioned.get(node.id)
    if (!box) return { ...node, hidden: true, className: [node.className, "work-particle-closed"].filter(Boolean).join(" ") }
    return { ...node, position: { x: box.x, y: box.y }, className: [node.className, "work-particle-open", pinned.has(node.id) && "work-particle-pinned"].filter(Boolean).join(" "),
      ...(!pinned.has(node.id) && { draggable: false, selectable: false, connectable: false, focusable: false,
        style: { ...node.style, pointerEvents: "none" as const } }) }
  })
}
