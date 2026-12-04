import type { Rect } from "@xyflow/react"
import {
  groupArrangementSlot, overlapSlots, resolveGroupArrangement, validBounds, wholeCellBounds,
  type GroupArrangementMember,
} from "./group-arrangement"
import type { CanvasResizeReturn } from "./resize-displacement"
import { pushAlongAxis } from "./grid-displacement"
import { overlaps } from "./canvas-chat-geometry"
import { workspaceGroupFrameBounds } from "./group-frame"
import { WIDGET_STEP } from "./widget-grid"

type ResizeScene = {
  members: readonly GroupArrangementMember[]
  obstacles?: readonly Rect[]
  incoming: GroupArrangementMember
  frame?: Rect
  returns?: readonly CanvasResizeReturn[]
}

function returnDisplaced(slot: Rect, movable: GroupArrangementMember[], fixed: Rect[],
  returns: readonly CanvasResizeReturn[], frame?: Rect) {
  const placements: Pick<GroupArrangementMember, "id" | "bounds">[] = []
  if (!returns.length) return placements
  const occupied = new Map(movable.map(peer => [peer.id, wholeCellBounds(peer.bounds)]))
  const original = new Map(movable.map(peer => [peer.id, peer.bounds]))
  const distance = (receipt: CanvasResizeReturn) => Math.abs(receipt.from.x - slot.x) + Math.abs(receipt.from.y - slot.y)
  let waiting = [...returns].sort((a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id))
  const reserved = [wholeCellBounds(slot), ...fixed]
  // Return the nearest neighbors first. A bounded-group layout can have pushed
  // sideways, so revisit a waiting peer if its destination has since opened.
  while (waiting.length) {
    const blocked: CanvasResizeReturn[] = []
    for (const receipt of waiting) {
      const current = original.get(receipt.id)
      if (!current || current.x !== receipt.to.x || current.y !== receipt.to.y) continue
      let moved = false
      for (const point of [receipt.from, ...receipt.via ?? []]) {
        const bounds = { ...current, ...point }
        if (!validBounds(bounds) || (frame && !groupArrangementSlot(frame, bounds, "fixed"))) continue
        const candidate = wholeCellBounds(bounds)
        if (reserved.some(other => overlapSlots(candidate, other))) continue
        let available = true
        for (const [id, other] of occupied) {
          if (id !== receipt.id && overlapSlots(candidate, other)) { available = false; break }
        }
        if (!available) continue
        occupied.set(receipt.id, candidate)
        placements.push({ id: receipt.id, bounds })
        moved = true
        break
      }
      if (!moved) blocked.push(receipt)
    }
    if (blocked.length === waiting.length) break
    waiting = blocked
  }
  return placements
}
/** One anchored preset resize. Open canvas and bounded groups share a grid and collision policy. */
export function resolveCanvasResizeArrangement({ members, obstacles = [], incoming, frame, returns = [] }: ResizeScene) {
  const source = members.find(member => member.id === incoming.id)
  if (!source?.movable || !incoming.movable || !validBounds(incoming.bounds)) return null
  const slot = { ...incoming.bounds, x: source.bounds.x, y: source.bounds.y }
  if (frame && !groupArrangementSlot(frame, slot, "fixed")) return null
  const target = wholeCellBounds(slot)
  const previous = wholeCellBounds(source.bounds)
  const growX = target.width - previous.width
  const growY = target.height - previous.height

  const fixed = [...obstacles]
  const movable: GroupArrangementMember[] = []
  const seen = new Set<string>()
  for (const member of members) {
    if (!validBounds(member.bounds) || seen.has(member.id)) return null
    seen.add(member.id)
    if (member.id === source.id) continue
    if (member.movable) movable.push(member)
    else fixed.push(wholeCellBounds(member.bounds))
  }
  if (growX === 0 && growY === 0) return { slot, placements: [] }
  if (growX <= 0 && growY <= 0) return { slot, placements: returnDisplaced(slot, movable, fixed, returns, frame) }
  if (fixed.some(rect => overlapSlots(rect, target))) return null
  if (!movable.some(member => overlapSlots(wholeCellBounds(member.bounds), target))) return { slot, placements: [] }

  const axis = growY / WIDGET_STEP.y >= growX / WIDGET_STEP.x ? "y" : "x"
  const touched = new Set<string>()
  const placements = pushAlongAxis(axis, slot, movable, fixed, frame, touched)
  if (placements || !frame) return placements ? { slot, placements } : null
  const across = pushAlongAxis(axis === "x" ? "y" : "x", slot, movable, fixed, frame, touched)
  if (across) return { slot, placements: across }

  // Within a finite group, look for openings on either side of the affected chain.
  // A previous attempt can reach the frame edge before visiting every directly displaced peer.
  const affected = movable.filter(member => touched.has(member.id) || overlapSlots(wholeCellBounds(member.bounds), target))
  const affectedIds = new Set(affected.map(member => member.id))
  const stationary = movable.filter(member => !affectedIds.has(member.id)).map(member => wholeCellBounds(member.bounds))
  return resolveGroupArrangement({
    frame, anchor: "fixed", incoming: { ...incoming, bounds: slot },
    members: [source, ...affected], obstacles: [...fixed, ...stationary],
  })
}

/** An automatically sized group can extend into empty space; an explicitly sized group has fixed edges. */
export function resolveContainerResize(scene: ResizeScene, autoFrame: boolean) {
  const plan = resolveCanvasResizeArrangement(scene)
  if (plan || !autoFrame || !scene.frame) return plan
  const expanded = resolveCanvasResizeArrangement({ ...scene, frame: undefined })
  if (!expanded) return null
  const displaced = new Map(expanded.placements.map(item => [item.id, item.bounds]))
  const bounds = scene.members.map(item => item.id === scene.incoming.id ? expanded.slot : displaced.get(item.id) ?? item.bounds)
  const left = Math.min(...bounds.map(rect => rect.x))
  const top = Math.min(...bounds.map(rect => rect.y))
  const group = workspaceGroupFrameBounds({ x: left, y: top,
    width: Math.max(...bounds.map(rect => rect.x + rect.width)) - left,
    height: Math.max(...bounds.map(rect => rect.y + rect.height)) - top })
  return scene.obstacles?.some(box => overlaps(group, box) && !overlaps(scene.frame!, box)) ? null : expanded
}
