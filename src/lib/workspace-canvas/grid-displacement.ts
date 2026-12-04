import type { Rect } from "@xyflow/react"
import { groupArrangementSlot, overlapSlots, wholeCellBounds, type GroupArrangementMember } from "./group-arrangement"
import { GROUP_FRAME_INSET } from "./group-frame"
import { WIDGET_GAP, WIDGET_STEP, type GridAxis } from "./widget-grid"

type Placement = Pick<GroupArrangementMember, "id" | "bounds">

export function pushAlongAxis(
  axis: GridAxis, slot: Rect, members: GroupArrangementMember[], fixed: Rect[],
  frame: Rect | undefined, touched: Set<string>,
): Placement[] | null {
  const extent = axis === "x" ? "width" : "height"
  const cross = axis === "x" ? "y" : "x"
  const origin = frame ? frame[axis] + GROUP_FRAME_INSET : slot[axis]
  let displaced = [wholeCellBounds(slot)]
  let occupied = [...fixed, ...displaced]
  let previousStart = -Infinity
  const placements: Placement[] = []
  members.sort((a, b) => a.bounds[axis] - b.bounds[axis] || a.bounds[cross] - b.bounds[cross] ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  for (const { id, bounds } of members) {
    const candidate = wholeCellBounds(bounds)
    // Members are sorted on this axis and can only move forward. Once a box is
    // behind the current row (or column) it cannot obstruct any later member.
    if (bounds[axis] > previousStart) {
      previousStart = bounds[axis]
      const minimumEnd = previousStart - WIDGET_GAP[axis]
      const stillAhead = (box: Rect) => box[axis] + box[extent] > minimumEnd
      displaced = displaced.filter(stillAhead)
      occupied = occupied.filter(stillAhead)
    }
    if (displaced.some(rect => overlapSlots(rect, candidate))) {
      touched.add(id)
      // Each pass jumps past at least one blocker, even for very large or off-grid obstacles.
      while (true) {
        let edge = -Infinity
        for (const box of occupied) {
          if (overlapSlots(box, candidate)) edge = Math.max(edge, box[axis] + box[extent])
        }
        if (edge === -Infinity) break
        const cell = Math.ceil((edge + WIDGET_GAP[axis] - origin) / WIDGET_STEP[axis])
        const next = origin + cell * WIDGET_STEP[axis]
        if (!Number.isFinite(next) || next <= candidate[axis]) return null
        candidate[axis] = next
      }
      const position = { ...bounds, [axis]: candidate[axis] }
      if (frame && !groupArrangementSlot(frame, position, "fixed")) return null
      placements.push({ id, bounds: position })
      displaced.push(candidate)
    }
    occupied.push(candidate)
  }
  return placements
}
