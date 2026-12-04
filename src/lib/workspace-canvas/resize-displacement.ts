import { z } from "zod"
import type { GroupArrangementMember } from "./group-arrangement"

const point = z.strictObject({ x: z.number().finite(), y: z.number().finite() })
const key = z.string().min(1).max(180)
export const canvasResizeDisplacementSchema = z.strictObject({
  sourceId: key, groupId: key.nullable(), anchor: point,
  from: point, to: point, via: z.array(point).max(4).optional(),
})
export type CanvasResizeDisplacement = z.infer<typeof canvasResizeDisplacementSchema>
type Point = z.infer<typeof point>
export type CanvasResizeReturn = { id: string; from: Point; to: Point; via?: Point[] }

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y
const coords = ({ x, y }: Point) => ({ x, y })

function matches(receipt: CanvasResizeDisplacement, sourceId: string, groupId: string | null, anchor: Point, position: Point) {
  return receipt.sourceId === sourceId && receipt.groupId === groupId &&
    same(receipt.anchor, anchor) && same(receipt.to, position)
}

/** Keep only slots visited while this anchored particle was pushing the peer. */
export function canvasResizeDisplacement(sourceId: string, groupId: string | null, anchor: Point, from: Point,
  to: Point, previous?: CanvasResizeDisplacement): CanvasResizeDisplacement | undefined {
  if (!previous || !matches(previous, sourceId, groupId, anchor, from)) {
    return { sourceId, groupId, anchor: coords(anchor), from: coords(from), to: coords(to) }
  }
  if (same(previous.from, to)) return undefined
  const history = [...previous.via ?? [], previous.to]
  const returning = history.findIndex(slot => same(slot, to))
  const via = returning < 0 ? history.slice(-4) : history.slice(0, returning)
  return { sourceId, groupId, anchor: coords(anchor), from: previous.from, to: coords(to), ...(via.length ? { via } : {}) }
}

export function canvasResizeReturns({ members, sourceId, groupId, anchor, placements }: {
  members: readonly GroupArrangementMember[]; sourceId: string; groupId: string | null; anchor: Point
  placements: ReadonlyMap<string, { position: Point; resizeReturn?: CanvasResizeDisplacement }>
}): CanvasResizeReturn[] {
  return members.flatMap(({ id, bounds, movable }) => {
    const placement = placements.get(id)
    const receipt = placement?.resizeReturn
    if (!movable || !placement || !receipt || !matches(receipt, sourceId, groupId, anchor, placement.position)) return []
    // The solver uses top-left bounds, while a node can persist a different origin.
    const boundsAt = (position: Point) => ({ x: bounds.x + (position.x - placement.position.x),
      y: bounds.y + (position.y - placement.position.y) })
    return [{ id, from: boundsAt(receipt.from), to: coords(bounds), ...(receipt.via && { via: receipt.via.map(boundsAt) }) }]
  })
}
