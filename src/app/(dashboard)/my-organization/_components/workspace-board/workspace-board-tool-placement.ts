import { isRemovedWorkspaceCard } from "@/lib/workspace-card-policy"
import {
  workspaceToolIdSchema,
  type WorkspaceToolId,
} from "@/features/workspace-particles"
import type { ParticlePosition } from "@/features/workspace-particles"
import { DEFAULT_CARD_SIZES } from "./workspace-board-layout-config"
import type { WorkspaceBoardState } from "./workspace-board-types"

export type PlaceWorkspaceTool = (
  id: WorkspaceToolId,
  visible: boolean,
  position?: ParticlePosition
) => void

/** Explicit library placement does not cascade through the tree or run layout. */
export function placeWorkspaceTool(
  state: WorkspaceBoardState,
  id: WorkspaceToolId,
  visible: boolean,
  position?: ParticlePosition
): WorkspaceBoardState {
  if (isRemovedWorkspaceCard(id)) return state
  if (!workspaceToolIdSchema.safeParse(id).success) return state
  if (
    position &&
    (!Number.isFinite(position.x) || !Number.isFinite(position.y))
  )
    return state
  const nodes = visible && !state.nodes.some(node => node.id === id)
    ? [...state.nodes, { id, size: DEFAULT_CARD_SIZES[id], x: position?.x ?? 0, y: position?.y ?? 0, positionMode: "manual" as const }]
    : state.nodes
  const hiddenCardIds = visible
    ? state.hiddenCardIds.filter((item) => item !== id)
    : [...new Set([...state.hiddenCardIds, id])]
  return {
    ...state,
    hiddenCardIds,
    visibility: {
      ...state.visibility,
      ...(id === "organization-overview"
        ? { organizationHiddenExplicitly: !visible }
        : {}),
      allCardsHiddenExplicitly: nodes.every((node) =>
        hiddenCardIds.includes(node.id)
      ),
    },
    nodes:
      visible && position
        ? nodes.map((node) =>
            node.id === id ? { ...node, ...position, resizeReturn: undefined, positionMode: "manual" as const } : node
          )
        : nodes,
  }
}
