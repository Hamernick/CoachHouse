import type { Rect } from "@xyflow/react"
import { overlaps } from "./canvas-chat-geometry"
import { GROUP_FRAME_INSET } from "./group-frame"
import { WIDGET_GAP, WIDGET_STEP, type GridAxis, workspaceWidgetExtent, workspaceWidgetSpan } from "./widget-grid"

export type GroupArrangementMember = { id: string; bounds: Rect; movable: boolean }
export type GroupArrangementAnchor = "grid" | "fixed"

type Placement = Pick<GroupArrangementMember, "id" | "bounds">
type GroupArrangement = { slot: Rect; placements: Placement[] }
type GroupGrid = { x: number; y: number; columns: number; rows: number }
type Direction = 1 | -1

export function overlapSlots(a: Rect, b: Rect) {
  return overlaps(a, b, WIDGET_GAP.x, WIDGET_GAP.y)
}

export function validBounds(bounds: Rect) {
  return [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
    && bounds.width > 0 && bounds.height > 0
}

function gridFor(frame: Rect): GroupGrid | null {
  if (!validBounds(frame)) return null
  const columns = Math.floor((frame.width - 2 * GROUP_FRAME_INSET + WIDGET_GAP.x) / WIDGET_STEP.x)
  const rows = Math.floor((frame.height - 2 * GROUP_FRAME_INSET + WIDGET_GAP.y) / WIDGET_STEP.y)
  if (columns < 1 || rows < 1 || !Number.isSafeInteger(columns * rows)) return null
  return { x: frame.x + GROUP_FRAME_INSET, y: frame.y + GROUP_FRAME_INSET, columns, rows }
}

export function wholeCellBounds(bounds: Rect): Rect {
  return {
    ...bounds,
    width: workspaceWidgetExtent(workspaceWidgetSpan(bounds.width, "x"), "x"),
    height: workspaceWidgetExtent(workspaceWidgetSpan(bounds.height, "y"), "y"),
  }
}

function slotFor(grid: GroupGrid, bounds: Rect, anchor: GroupArrangementAnchor): Rect | null {
  if (!validBounds(bounds)) return null
  const reserved = wholeCellBounds(bounds)
  const right = grid.x + workspaceWidgetExtent(grid.columns, "x") - reserved.width
  const bottom = grid.y + workspaceWidgetExtent(grid.rows, "y") - reserved.height
  if (right < grid.x || bottom < grid.y) return null
  if (anchor === "fixed") {
    return bounds.x >= grid.x && bounds.x <= right && bounds.y >= grid.y && bounds.y <= bottom
      ? bounds : null
  }
  const snap = (point: number, origin: number, maximum: number, axis: GridAxis) =>
    Math.min(maximum, Math.max(origin, origin + Math.round((point - origin) / WIDGET_STEP[axis]) * WIDGET_STEP[axis]))
  return { ...bounds, x: snap(bounds.x, grid.x, right, "x"), y: snap(bounds.y, grid.y, bottom, "y") }
}

/** Compare snapped destinations before resolving displacement on pointer movement. */
export function groupArrangementSlot(frame: Rect, bounds: Rect, anchor: GroupArrangementAnchor = "grid"): Rect | null {
  const grid = gridFor(frame)
  return grid ? slotFor(grid, bounds, anchor) : null
}

function slotRank(grid: GroupGrid, bounds: Rect) {
  const column = Math.min(grid.columns - 1, Math.max(0, Math.floor((bounds.x - grid.x) / WIDGET_STEP.x)))
  const row = Math.min(grid.rows - 1, Math.max(0, Math.floor((bounds.y - grid.y) / WIDGET_STEP.y)))
  return row * grid.columns + column
}

function order(a: GroupArrangementMember, b: GroupArrangementMember) {
  return a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1)
}

function clearedSlot(origin: number, start: number, obstacleSize: number, movingSize: number, direction: Direction, axis: GridAxis) {
  return direction === 1
    ? Math.ceil((start + obstacleSize + WIDGET_GAP[axis] - origin) / WIDGET_STEP[axis])
    : Math.floor((start - movingSize - WIDGET_GAP[axis] - origin) / WIDGET_STEP[axis])
}

/** A blocked run can only reopen at an obstacle edge or on the next row. */
function findSlot(grid: GroupGrid, bounds: Rect, startRank: number, direction: Direction, occupied: Rect[]) {
  const reserved = wholeCellBounds(bounds)
  const startRow = Math.floor(startRank / grid.columns)
  const startColumn = startRank % grid.columns
  const lastRow = grid.rows - workspaceWidgetSpan(bounds.height, "y")
  const lastColumn = grid.columns - workspaceWidgetSpan(bounds.width, "x")
  const firstRow = direction === 1 ? startRow : Math.min(startRow, lastRow)
  const candidateRows = new Set([firstRow, firstRow + direction])
  for (const rect of occupied) {
    candidateRows.add(clearedSlot(grid.y, rect.y, rect.height, reserved.height, direction, "y"))
  }
  const rows = [...candidateRows].sort((a, b) => direction * (a - b))
  for (const row of rows) {
    if (row < 0 || row > lastRow || direction * (row - firstRow) < 0) continue
    const y = grid.y + row * WIDGET_STEP.y
    const firstColumn = row === startRow
      ? direction === 1 ? startColumn : Math.min(startColumn, lastColumn)
      : direction === 1 ? 0 : lastColumn
    const rowObstacles = occupied.filter(rect => rect.y < y + reserved.height + WIDGET_GAP.y && rect.y + rect.height > y - WIDGET_GAP.y)
    const columns = new Set([firstColumn])
    for (const rect of rowObstacles) {
      columns.add(clearedSlot(grid.x, rect.x, rect.width, reserved.width, direction, "x"))
    }
    for (const column of [...columns].sort((a, b) => direction * (a - b))) {
      if (column < 0 || column > lastColumn || direction * (column - firstColumn) < 0) continue
      const x = grid.x + column * WIDGET_STEP.x
      if (!rowObstacles.some(rect => rect.x < x + reserved.width + WIDGET_GAP.x && rect.x + rect.width > x - WIDGET_GAP.x)) {
        return { ...bounds, x, y }
      }
    }
  }
  return null
}

function displaceInOrder(grid: GroupGrid, members: GroupArrangementMember[], fixed: Rect[], target: Rect, direction: Direction) {
  const displaced: Rect[] = [target]
  const occupied = [...fixed, target]
  const placements: Placement[] = []
  let lastRank = direction === 1 ? 0 : grid.columns * grid.rows - 1

  // Work toward the opening. Existing nearby rectangles remain in place until the displacement reaches them.
  const ordered = direction === 1 ? members : [...members].reverse()
  for (const { id, bounds } of ordered) {
    const rank = slotRank(grid, bounds)
    const occupiedBounds = wholeCellBounds(bounds)
    if (direction * (rank - lastRank) >= 0 && !displaced.some(rect => overlapSlots(rect, occupiedBounds))) {
      occupied.push(occupiedBounds)
      continue
    }
    const start = direction === 1 ? Math.max(rank, lastRank) : Math.min(rank, lastRank)
    const next = findSlot(grid, bounds, start, direction, occupied)
    if (!next) return null
    lastRank = slotRank(grid, next)
    const movedBounds = wholeCellBounds(next)
    occupied.push(movedBounds)
    displaced.push(movedBounds)
    placements.push({ id, bounds: next })
  }
  return placements
}

function fillOpenSlots(grid: GroupGrid, members: GroupArrangementMember[], fixed: Rect[], target: Rect) {
  const occupied = [...fixed, target]
  const moving: GroupArrangementMember[] = []
  for (const member of members) {
    const reserved = wholeCellBounds(member.bounds)
    if (overlapSlots(reserved, target)) moving.push(member)
    else occupied.push(reserved)
  }

  // When the openings straddle the destination, fill them without disturbing further members.
  const placements: Placement[] = []
  let nextRank = 0
  for (const { id, bounds } of moving) {
    const next = findSlot(grid, bounds, nextRank, 1, occupied)
    if (!next) return null
    nextRank = slotRank(grid, next)
    occupied.push(wholeCellBounds(next))
    placements.push({ id, bounds: next })
  }
  return placements
}

/** Resolve one fully contained group preview without moving unrelated or locked group members. */
export function resolveGroupArrangement({
  frame, members, incoming, obstacles = [], anchor = "grid",
}: {
  frame: Rect
  members: readonly GroupArrangementMember[]
  incoming: GroupArrangementMember
  obstacles?: readonly Rect[]
  anchor?: GroupArrangementAnchor
}): GroupArrangement | null {
  const grid = gridFor(frame)
  if (!grid || !incoming.movable) return null
  const slot = slotFor(grid, incoming.bounds, anchor)
  if (!slot) return null

  const fixed = [...obstacles]
  const membersToPlace: GroupArrangementMember[] = []
  const seen = new Set<string>()
  let previous: Rect | undefined
  for (const member of members) {
    if (seen.has(member.id) || !validBounds(member.bounds)) return null
    seen.add(member.id)
    if (member.id === incoming.id) {
      if (!member.movable) return null
      previous = member.bounds
    } else if (member.movable) membersToPlace.push(member)
    else fixed.push(wholeCellBounds(member.bounds))
  }

  const target = wholeCellBounds(slot)
  if (fixed.some(rect => overlapSlots(rect, target))) return null
  if (!membersToPlace.some(member => overlapSlots(wholeCellBounds(member.bounds), target))) {
    return { slot, placements: [] }
  }

  membersToPlace.sort(order)
  const direction = anchor === "grid" && previous && slotRank(grid, slot) > slotRank(grid, previous) ? -1 : 1
  const placements = displaceInOrder(grid, membersToPlace, fixed, target, direction)
    ?? displaceInOrder(grid, membersToPlace, fixed, target, direction === 1 ? -1 : 1)
    ?? fillOpenSlots(grid, membersToPlace, fixed, target)
  return placements ? { slot, placements } : null
}
