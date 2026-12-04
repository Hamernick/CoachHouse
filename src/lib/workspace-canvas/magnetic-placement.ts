import { overlaps, type Point, type Rect } from "./canvas-chat-geometry"

import { WIDGET_GAP } from "./widget-grid"

const SNAP_DISTANCE_PX = 8
const NEIGHBOR_DISTANCE_PX = 48

function nearestGuide(
  current: number,
  movingSize: number,
  anchor: number,
  anchorSize: number,
  gap: number,
  tolerance: number,
  best: number | undefined
) {
  const guides = [
    anchor,
    anchor + anchorSize - movingSize,
    anchor - gap - movingSize,
    anchor + anchorSize + gap,
  ]
  for (const guide of guides) {
    const distance = Math.abs(guide - current)
    if (distance > tolerance) continue
    if (best === undefined) {
      best = guide
      continue
    }
    const previous = Math.abs(best - current)
    if (distance < previous || (distance === previous && guide < best)) best = guide
  }
  return best
}

/** Geometry is in canvas units; the attraction radius is measured on screen. */
export function magneticPlacement(
  moving: Rect,
  obstacles: readonly Rect[],
  zoom: number
): Point | null {
  if (!Number.isFinite(zoom) || zoom <= 0) return null
  const tolerance = SNAP_DISTANCE_PX / zoom
  const reach = NEIGHBOR_DISTANCE_PX / zoom
  let x: number | undefined
  let y: number | undefined
  for (const anchor of obstacles) {
    // Edges from distant rows and columns should never pull on the dragged item.
    if (!overlaps(moving, anchor, reach + WIDGET_GAP.x, reach + WIDGET_GAP.y)) continue
    x = nearestGuide(moving.x, moving.width, anchor.x, anchor.width, WIDGET_GAP.x, tolerance, x)
    y = nearestGuide(moving.y, moving.height, anchor.y, anchor.height, WIDGET_GAP.y, tolerance, y)
  }

  const free = (point: Point) => {
    const box = { ...moving, ...point }
    return obstacles.every(anchor => !overlaps(box, anchor))
  }
  if (x !== undefined && y !== undefined && free({ x, y })) return { x, y }

  // Two independently valid guides can intersect at an occupied corner.
  const candidates: Point[] = []
  if (x !== undefined) candidates.push({ x, y: moving.y })
  if (y !== undefined) candidates.push({ x: moving.x, y })
  candidates.sort((a, b) =>
    Math.hypot(a.x - moving.x, a.y - moving.y) - Math.hypot(b.x - moving.x, b.y - moving.y)
  )
  return candidates.find(free) ?? null
}
