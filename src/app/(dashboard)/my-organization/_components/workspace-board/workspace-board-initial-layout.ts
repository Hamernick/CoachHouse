import { resolveCardDimensions, roundToSnap } from "./workspace-board-layout-config"
import type { WorkspaceCardId, WorkspaceNodeState } from "./workspace-board-types"

// Used only when creating a board. Saved coordinates and explicit auto-layout
// choices remain owned by their existing normalization/layout paths.
export function arrangeInitialWorkspaceNodes(nodes: WorkspaceNodeState[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const dimensions = (id: WorkspaceCardId) => {
    const node = byId.get(id)!
    return resolveCardDimensions(node.size, id)
  }
  const left = 120
  const top = 192
  const gap = 72
  const right = roundToSnap(left + dimensions("organization-overview").width + gap)
  const positions: Partial<Record<WorkspaceCardId, { x: number; y: number }>> = {
    "organization-overview": { x: left, y: top },
    programs: { x: right, y: top },
  }
  return nodes.map((node) => ({ ...node, ...positions[node.id] }))
}
