import type { Rect } from "@xyflow/react"
import { groupArrangementSlot, overlapSlots, resolveGroupArrangement, validBounds, wholeCellBounds, type GroupArrangementMember } from "./group-arrangement"
import { pushAlongAxis } from "./grid-displacement"
import { WIDGET_GAP, WIDGET_STEP, type GridAxis } from "./widget-grid"

export function canvasMoveSlot(bounds: Rect, frame?: Rect): Rect | null {
  if (frame) return groupArrangementSlot(frame, bounds)
  if (!validBounds(bounds)) return null
  return {
    ...bounds,
    x: Math.round(bounds.x / WIDGET_STEP.x) * WIDGET_STEP.x || 0,
    y: Math.round(bounds.y / WIDGET_STEP.y) * WIDGET_STEP.y || 0,
  }
}

/** Mirror the occupied cells so the same forward sweep can fill a vacancy on either side. */
function mirror(bounds: Rect, axis: GridAxis): Rect {
  const extent = axis === "x" ? "width" : "height"
  return { ...bounds, [axis]: -bounds[axis] - wholeCellBounds(bounds)[extent] - WIDGET_GAP[axis] }
}

export function resolveCanvasMoveArrangement({
  members, obstacles = [], incoming, frame,
}: {
  members: readonly GroupArrangementMember[]
  obstacles?: readonly Rect[]
  incoming: GroupArrangementMember
  frame?: Rect
}) {
  if (frame) return resolveGroupArrangement({ frame, members, obstacles, incoming })
  const source = members.find(member => member.id === incoming.id)
  const slot = canvasMoveSlot(incoming.bounds)
  if (!source?.movable || !incoming.movable || !slot) return null
  const target = wholeCellBounds(slot)
  const movable: GroupArrangementMember[] = []
  const fixed = [...obstacles]
  const seen = new Set<string>()
  for (const member of members) {
    if (!validBounds(member.bounds) || seen.has(member.id)) return null
    seen.add(member.id)
    if (member.id !== incoming.id) {
      if (member.movable) movable.push(member)
      else fixed.push(wholeCellBounds(member.bounds))
    }
  }
  if (fixed.some(box => !validBounds(box) || overlapSlots(box, target))) return null
  if (!movable.some(member => overlapSlots(wholeCellBounds(member.bounds), target))) return { slot, placements: [] }

  const dx = (slot.x - source.bounds.x) / WIDGET_STEP.x
  const dy = (slot.y - source.bounds.y) / WIDGET_STEP.y
  const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
  // Push the intersecting chain toward the opening left by the picked-up particle.
  const reverse = (axis === "x" ? dx : dy) > 0
  // Fixed frames have exact edges, unlike particle bodies which occupy whole cells.
  const mirrorFixed = (box: Rect) => ({
    ...box, [axis]: -box[axis] - box[axis === "x" ? "width" : "height"] - WIDGET_GAP[axis],
  })
  const placements = pushAlongAxis(axis, reverse ? mirror(slot, axis) : slot,
    reverse ? movable.map(member => ({ ...member, bounds: mirror(member.bounds, axis) })) : movable,
    reverse ? fixed.map(mirrorFixed) : fixed, undefined, new Set())
  if (!placements) return null
  return { slot, placements: reverse ? placements.map(peer => ({ ...peer, bounds: mirror(peer.bounds, axis) })) : placements }
}
