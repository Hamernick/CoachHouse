import type { Node, Rect } from "@xyflow/react"
import type { GroupArrangementMember } from "./group-arrangement"
import { workspaceGroupFrameBounds, type SavedGroupFrame } from "./group-frame"
import { union } from "./magnetic-drag"

export function canvasArrangementScene(nodes: readonly Node[], groupId: string | null, input: {
  bounds: (node: Node) => Rect | null
  movable: (node: Node) => boolean
  group: (id: string) => string | null
  frame: (id: string) => SavedGroupFrame | undefined
}) {
  const members: GroupArrangementMember[] = []
  const obstacles: Rect[] = []
  const otherGroups = new Map<string, Rect>()
  for (const node of nodes) {
    const bounds = input.bounds(node)
    if (!bounds) continue
    const group = input.group(node.id)
    if (group === groupId) members.push({ id: node.id, bounds, movable: node.draggable !== false && input.movable(node) })
    else if (group) {
      const previous = otherGroups.get(group)
      otherGroups.set(group, previous ? union(previous, bounds) : bounds)
    } else obstacles.push(bounds)
  }
  for (const [id, bounds] of otherGroups) obstacles.push(workspaceGroupFrameBounds(bounds, input.frame(id)))
  const capacity = groupId && members.length
    ? workspaceGroupFrameBounds(members.map(member => member.bounds).reduce(union), input.frame(groupId)) : undefined
  return { members, obstacles, capacity }
}
