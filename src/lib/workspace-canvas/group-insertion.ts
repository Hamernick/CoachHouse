import type { Node, XYPosition } from "@xyflow/react"
import { overlaps } from "./canvas-chat-geometry"
import { GROUP_FRAME_INSET, workspaceGroupFrameBounds, type SavedGroupFrame } from "./group-frame"
import { magneticNodeRect, union } from "./magnetic-drag"
import { WIDGET_GAP } from "./widget-grid"


/** Pack measured card families in reading order within the existing group width. */
export function groupInsertion(moving: Node, scene: Node[], belongs: (id: string) => boolean, pointer: XYPosition, saved?: SavedGroupFrame) {
  const footprint = magneticNodeRect(moving)
  if (!footprint) return null
  const entries = scene.flatMap(node => {
    const box = node.id !== moving.id && magneticNodeRect(node)
    return box ? [{ node, box }] : []
  })
  const distance = ({ box }: typeof entries[number]) => Math.hypot(
    Math.max(box.x - pointer.x, pointer.x - box.x - box.width, 0),
    Math.max(box.y - pointer.y, pointer.y - box.y - box.height, 0))
  const members = entries.filter(({ node }) => belongs(node.id))
  const anchor = [...members].sort((a, b) => distance(a) - distance(b) || a.node.id.localeCompare(b.node.id))[0]
  if (!anchor) return null
  const { box } = anchor
  const x = (pointer.x - box.x) / box.width - 0.5
  const y = (pointer.y - box.y) / box.height - 0.5
  const axis = Math.abs(x) >= Math.abs(y) ? "x" : "y"
  const after = (axis === "x" ? x : y) > 0
  const ordered = members.slice().sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x || a.node.id.localeCompare(b.node.id))
  const bounds = scene.flatMap(node => {
    const rect = belongs(node.id) && magneticNodeRect(node)
    return rect ? [rect] : []
  })
  const frame = workspaceGroupFrameBounds(bounds.reduce(union), saved)
  const originX = frame.x + GROUP_FRAME_INSET
  const originY = frame.y + GROUP_FRAME_INSET
  const width = Math.max(frame.width - 2 * GROUP_FRAME_INSET, footprint.width)
  const rows: (typeof ordered)[] = []
  for (const item of ordered) {
    const last = rows.at(-1)
    if (last && item.box.y < Math.min(...last.map(entry => entry.box.y + entry.box.height))) last.push(item)
    else rows.push([item])
  }
  const rowIndex = rows.findIndex(row => row.includes(anchor))
  const incoming = { node: moving, box: footprint }
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)
  if (axis === "x") rows[rowIndex].splice(rows[rowIndex].indexOf(anchor) + Number(after), 0, incoming)
  else rows.splice(rowIndex + Number(after), 0, [incoming])
  const obstacles = entries.filter(({ node }) => !belongs(node.id))
  const placements: Node[] = []
  let slot = footprint
  let top = originY
  for (const row of rows) {
    const ownRow = axis === "y" && row.length === 1 && row[0] === incoming
    let left = ownRow && box.x + footprint.width <= originX + width ? box.x : originX
    let height = 0
    for (const { node, box: original } of row) {
      if (left > originX && left + original.width > originX + width) {
        left = originX
        top += height + WIDGET_GAP.y
        height = 0
      }
      const next = { ...original, x: left, y: top }
      if (node.id === moving.id) slot = next
      if (left !== original.x || top !== original.y || node.id === moving.id) {
        if (node.draggable === false || obstacles.some(({ box }) => overlaps(box, next, WIDGET_GAP.x, WIDGET_GAP.y))) return null
        if (node.id !== moving.id) placements.push({ ...node, position: {
          x: node.position.x + left - original.x, y: node.position.y + top - original.y,
        } })
      }
      left += original.width + WIDGET_GAP.x
      height = Math.max(height, original.height)
    }
    top += height + WIDGET_GAP.y
  }
  return { slot, placements }
}
