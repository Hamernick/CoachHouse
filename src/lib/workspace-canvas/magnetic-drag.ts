import { canvasMoveSlot } from "./canvas-move-arrangement"
import { overlapSlots, wholeCellBounds } from "./group-arrangement"
import { GROUP_FRAME_INSET } from "./group-frame"
import { estimatedBoardParticleHeight } from "./board-particle-size"
import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import type { Node, ReactFlowInstance, Rect } from "@xyflow/react"
import { overlaps } from "./canvas-chat-geometry"
import { magneticPlacement } from "./magnetic-placement"

export type MagneticGroup = { id: string; frame: (members: Rect) => Rect }

export function measuredMagneticNodes(api: ReactFlowInstance): Node[] {
  return api.getNodes().map(node => ({
    ...node, measured: api.getInternalNode(node.id)?.measured ?? node.measured,
  }))
}

function numericExtent(value: unknown) {
  return typeof value === "number" && value > 0 ? value : undefined
}

export function magneticNodeRect(node: Node): Rect | null {
  if (node.hidden || node.parentId) return null
  const width = node.measured?.width ?? node.width ?? node.initialWidth ?? numericExtent(node.style?.width)
  const height = node.measured?.height ?? node.height ?? node.initialHeight ?? numericExtent(node.style?.height) ?? numericExtent(node.style?.minHeight) ??
    (particleBodyOf(node) === "workspace" ? estimatedBoardParticleHeight(node.data.cardId, node.data.size) : undefined)
  if (!width || !height) return null
  const [ox, oy] = node.origin ?? [0, 0]
  return { x: node.position.x - ox * width, y: node.position.y - oy * height, width, height }
}

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y }
}

export function magneticDragObstacles(
  nodes: readonly Node[], moved: readonly Node[], groupForNode?: (id: string) => MagneticGroup | undefined,
) {
  const movedIds = new Set(moved.map(node => node.id))
  const movingGroups = new Set(moved.map(node => groupForNode?.(node.id)?.id))
  const obstacles: Rect[] = []
  const groups = new Map<MagneticGroup["id"], { group: MagneticGroup; members: Rect }>()
  for (const node of nodes) {
    if (movedIds.has(node.id)) continue
    const rect = magneticNodeRect(node)
    if (!rect) continue
    const group = groupForNode?.(node.id)
    if (!group || movingGroups.has(group.id)) {
      obstacles.push(rect)
    } else {
      const existing = groups.get(group.id)
      groups.set(group.id, { group, members: existing ? union(existing.members, rect) : rect })
    }
  }
  for (const { group, members } of groups.values()) obstacles.push(group.frame(members))
  return obstacles
}

export function snapMagneticDrag(
  moved: readonly Node[], zoom: number, obstacles: readonly Rect[], movingBounds?: Rect,
) {
  if (!moved.length) return null
  let bounds = movingBounds
  if (!bounds) {
    for (const node of moved) {
      const rect = magneticNodeRect(node)
      if (!rect) return null
      bounds = bounds ? union(bounds, rect) : rect
    }
  }
  if (!bounds) return null
  const point = magneticPlacement(bounds, obstacles, zoom)
  if (!point) return null
  let dx = point.x - bounds.x
  let dy = point.y - bounds.y
  // Legacy board cards persist whole canvas units. Apply their rounding once
  // to the entire translation so the outline and member offsets survive reload.
  const legacy = moved.find(node => particleBodyOf(node) === "workspace" || particleBodyOf(node) === "workspace-person")
  if (legacy) {
    dx = Math.round(legacy.position.x + dx) - legacy.position.x
    dy = Math.round(legacy.position.y + dy) - legacy.position.y
  }
  const target = { ...bounds, x: bounds.x + dx, y: bounds.y + dy }
  if (legacy && obstacles.some(obstacle => overlaps(target, obstacle))) return null
  return { dx, dy, bounds: target }
}

/** Rigid translation for selections, independent viewers and whole group frames. */
export function snapCanvasDrag(moved: readonly Node[], obstacles: readonly Rect[], groupBounds?: Rect, frame?: Rect) {
  const boxes: Rect[] = []
  for (const node of moved) {
    const box = magneticNodeRect(node)
    if (!box) return null
    boxes.push(box)
  }
  if (!boxes.length) return null
  const bounds = groupBounds ?? boxes.reduce(union)
  const gridOrigin = groupBounds ? { ...bounds, x: bounds.x + GROUP_FRAME_INSET, y: bounds.y + GROUP_FRAME_INSET } : bounds
  const slot = canvasMoveSlot(gridOrigin, frame)
  if (!slot) return null
  const dx = slot.x - gridOrigin.x
  const dy = slot.y - gridOrigin.y
  const footprints = groupBounds ? [groupBounds] : boxes.map(wholeCellBounds)
  const blocked = footprints.some(box => obstacles.some(obstacle => overlapSlots({ ...box, x: box.x + dx, y: box.y + dy }, obstacle)))
  return { dx, dy, blocked, bounds: { ...bounds, x: bounds.x + dx, y: bounds.y + dy } }
}

export function resolveMagneticDrag(
  nodes: readonly Node[], moved: readonly Node[], zoom: number, movingBounds?: Rect,
  groupForNode?: (id: string) => MagneticGroup | undefined
) {
  return snapMagneticDrag(moved, zoom, magneticDragObstacles(nodes, moved, groupForNode), movingBounds)
}

export const MAGNETIC_PREVIEW_EVENT = "workspace-magnetic-preview"

export type MagneticPreviewBounds = Rect & { blocked?: boolean }

export function showMagneticPreview(canvas: Element | null, bounds: Rect | null, blocked = false) {
  canvas?.closest(".react-flow")?.dispatchEvent(new CustomEvent(MAGNETIC_PREVIEW_EVENT, { detail: blocked && bounds ? { ...bounds, blocked } : bounds }))
}
