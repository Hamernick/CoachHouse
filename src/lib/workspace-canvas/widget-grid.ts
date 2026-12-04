import { PARTICLE_SIZES } from "./particle-presets"

export type GridAxis = "x" | "y"

const cell = PARTICLE_SIZES.small

// Two Small columns span one Medium. Two Small rows span one Large.
export const WIDGET_GAP = {
  x: PARTICLE_SIZES.medium.width - 2 * cell.width,
  y: PARTICLE_SIZES.large.height - 2 * cell.height,
}
export const WIDGET_STEP = { x: cell.width + WIDGET_GAP.x, y: cell.height + WIDGET_GAP.y }

export function workspaceWidgetExtent(span: number, axis: GridAxis) {
  return span * WIDGET_STEP[axis] - WIDGET_GAP[axis]
}

export function workspaceWidgetSpan(extent: number, axis: GridAxis) {
  return Math.max(1, Math.ceil((extent + WIDGET_GAP[axis]) / WIDGET_STEP[axis]))
}
