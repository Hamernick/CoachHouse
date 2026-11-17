export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
export const SIZE = 44
export const GAP = 10
export const CHAT_RETURN_CONTROL = { compact: 28, touch: SIZE, expandedWidth: SIZE * 2, awayEnter: 24, awayExit: 12 } as const
/** Screen-space room for the full label, even while only the compact arrow is painted. */
export const CHAT_RETURN_FOOTPRINT = { width: CHAT_RETURN_CONTROL.expandedWidth, height: CHAT_RETURN_CONTROL.touch } as const
type Footprint = { width: number; height: number }
const defaultFootprint = { width: SIZE, height: SIZE }
export function overlaps(a: Rect, b: Rect, gap = 0) {
  return a.x < b.x + b.width + gap && a.x + a.width > b.x - gap && a.y < b.y + b.height + gap && a.y + a.height > b.y - gap
}
export function buttonRect(p: Point, footprint: Footprint = defaultFootprint): Rect { return { x: p.x - footprint.width / 2, y: p.y - footprint.height / 2, ...footprint } }
export function free(p: Point, size: Point, obstacles: Rect[], gap = GAP, footprint: Footprint = defaultFootprint) {
  const r = buttonRect(p, footprint)
  return r.x >= gap && r.y >= gap && r.x + r.width <= size.x - gap && r.y + r.height <= size.y - gap && obstacles.every(o => !overlaps(r, o, gap))
}
export function visibleFraction(rect: Rect, size: Point) {
  return Math.max(0, Math.min(rect.x + rect.width, size.x) - Math.max(0, rect.x)) * Math.max(0, Math.min(rect.y + rect.height, size.y) - Math.max(0, rect.y)) / (rect.width * rect.height)
}
export function home(size: Point) { return { x: size.x / 2 + (size.x > 1000 ? 45 : 0), y: size.y - (size.x < 700 ? 110 : 100) } }
export function isChatAway(previous: boolean, distance: number) {
  return distance > (previous ? CHAT_RETURN_CONTROL.awayExit : CHAT_RETURN_CONTROL.awayEnter)
}
/** Closest free perimeter point to the ray toward chat. Small history weight prevents corner chatter. */
export function edgeTarget(target: Point, size: Point, obstacles: Rect[], previous: Point | null, footprint: Footprint = defaultFootprint): Point | null {
  const insetX = footprint.width / 2 + GAP, insetY = footprint.height / 2 + GAP, cx = size.x / 2, cy = size.y / 2
  const dx = target.x - cx, dy = target.y - cy
  const scale = Math.min((cx - insetX) / (Math.abs(dx) || .001), (cy - insetY) / (Math.abs(dy) || .001))
  const ideal = { x: cx + dx * scale, y: cy + dy * scale }
  const points: Point[] = [ideal]
  for (let x = insetX; x <= size.x - insetX; x += 6) points.push({ x, y: insetY }, { x, y: size.y - insetY })
  for (let y = insetY; y <= size.y - insetY; y += 6) points.push({ x: insetX, y }, { x: size.x - insetX, y })
  const score = (p: Point) => Math.hypot(p.x - ideal.x, p.y - ideal.y) + (previous ? .08 * Math.hypot(p.x - previous.x, p.y - previous.y) : 0)
  const nearest = (candidates: Point[]) => candidates.filter(p => free(p, size, obstacles, GAP, footprint)).sort((a, b) => score(a) - score(b))[0] ?? null
  const edge = nearest(points)
  if (edge) return edge
  // If the perimeter is occupied, use the nearest free interior point. Never cover controls.
  const interior: Point[] = []
  for (let x = insetX; x <= size.x - insetX; x += footprint.width + GAP) for (let y = insetY; y <= size.y - insetY; y += footprint.height + GAP) interior.push({ x, y })
  return nearest(interior)
}
/** Keep a safe dock for the whole away session; camera movement only changes the arrow direction. */
export function resolveChatReturnDock(previous: Point | null, inline: Point, target: Point, size: Point, obstacles: Rect[], offscreen: boolean): Point | null {
  if (previous && free(previous, size, obstacles, GAP, CHAT_RETURN_FOOTPRINT)) return previous
  if (!offscreen && free(inline, size, obstacles, GAP, CHAT_RETURN_FOOTPRINT)) return inline
  return edgeTarget(target, size, obstacles, previous, CHAT_RETURN_FOOTPRINT)
}
export function safeTransition(from: Point | null, to: Point, obstacles: Rect[], footprint: Footprint = defaultFootprint) {
  if (!from) return false
  const swept = { x: Math.min(from.x, to.x) - footprint.width / 2, y: Math.min(from.y, to.y) - footprint.height / 2, width: Math.abs(to.x - from.x) + footprint.width, height: Math.abs(to.y - from.y) + footprint.height }
  return (Math.abs(from.x - to.x) < 1 || Math.abs(from.y - to.y) < 1) && obstacles.every(o => !overlaps(swept, o, GAP))
}
