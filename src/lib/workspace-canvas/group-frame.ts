import type { Rect } from "@xyflow/react"
import { WIDGET_STEP, type GridAxis, workspaceWidgetExtent, workspaceWidgetSpan } from "./widget-grid"

export const GROUP_FRAME_INSET = 10
export type SavedGroupFrame = Pick<Rect, "width" | "height"> & Partial<Pick<Rect, "x" | "y">>

function frameExtent(span: number, axis: GridAxis) {
  return workspaceWidgetExtent(span, axis) + 2 * GROUP_FRAME_INSET
}

function extent(length: number, axis: GridAxis) {
  return frameExtent(workspaceWidgetSpan(length - 2 * GROUP_FRAME_INSET, axis), axis)
}

export function workspaceGroupFrameBounds(members: Rect, saved?: SavedGroupFrame | null): Rect {
  const left = members.x - GROUP_FRAME_INSET
  const top = members.y - GROUP_FRAME_INSET
  const x = Math.min(left, saved?.x ?? left)
  const y = Math.min(top, saved?.y ?? top)
  return { x, y,
    width: extent(Math.max(members.x + members.width + GROUP_FRAME_INSET, (saved?.x ?? left) + (saved?.width ?? 0)) - x, "x"),
    height: extent(Math.max(members.y + members.height + GROUP_FRAME_INSET, (saved?.y ?? top) + (saved?.height ?? 0)) - y, "y"),
  }
}

export function resizeGroupFrame(start: Rect, members: Rect, columns: number, rows: number): Rect {
  const minimum = workspaceGroupFrameBounds(members, { ...start, width: 0, height: 0 })
  const maximum = Math.max(minimum.width, start.width, frameExtent(6, "x"))
  return { ...start,
    width: Math.min(maximum, Math.max(minimum.width, start.width + columns * WIDGET_STEP.x)),
    height: Math.max(minimum.height, start.height + rows * WIDGET_STEP.y),
  }
}
