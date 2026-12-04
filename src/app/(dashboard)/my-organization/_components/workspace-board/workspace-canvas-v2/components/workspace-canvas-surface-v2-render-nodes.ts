"use client"

import type { WorkspaceCanvasTutorialNodeData } from "@/features/workspace-canvas-tutorial"

import { resolveWorkspaceCardNodeStyle } from "../../workspace-board-layout"
import type { WorkspaceBoardNodeData } from "../../workspace-board-node"
import { workspaceNodeClassName } from "../../workspace-board-node-class-name"
import type {
  WorkspaceBoardState,
  WorkspaceCardId,
} from "../../workspace-board-types"
import type { WorkspaceCanvasNode } from "./workspace-canvas-surface-v2-helpers"
import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"
import type { WorkspaceCanvasPersonPlacement } from "./workspace-canvas-person-node-model"
import { reconcileWorkspaceCanvasV2Nodes } from "./workspace-canvas-surface-v2-reconcile"
import { resolveWorkspaceCanvasV2CardNodeZIndex } from "./workspace-canvas-surface-v2-node-z-index"
import type { WorkspaceCanvasV2CardId } from "../contracts/workspace-card-contract"

export function buildWorkspaceCanvasV2CardNode({
  cardId,
  position,
  data,
  allowEditing,
  tutorialDraggable = false,
}: {
  cardId: WorkspaceCardId
  position: { x: number; y: number }
  data: WorkspaceBoardNodeData
  allowEditing: boolean
  tutorialDraggable?: boolean
}): WorkspaceCanvasNode {
  const zIndex = resolveWorkspaceCanvasV2CardNodeZIndex({
    cardId,
    tutorialDraggable,
  })
  return {
    id: cardId,
    type: "workspace",
    position,
    zIndex,
    draggable: allowEditing || tutorialDraggable,
    selectable: allowEditing || tutorialDraggable,
    dragHandle: ".workspace-card-drag-handle",
    className: workspaceNodeClassName(data.size, cardId),
    style: resolveWorkspaceCardNodeStyle(data.size, cardId, data.canvasPreset),
    data,
  }
}

export function resolveWorkspaceCanvasRenderNodes({
  nodes,
  visibleCardIds,
  boardNodeLookup,
  cardDataLookup,
  orgNodePositionFromBoard,
  allowEditing,
  allowPeopleCanvasInteraction,
  tutorialNodeData,
  workspacePersonPlacements,
  workspacePersonById,
  onRemoveWorkspacePerson,
  tutorialCardPositionOverrides,
  tutorialDraggableCardIds,
}: {
  nodes: WorkspaceCanvasNode[]
  visibleCardIds: WorkspaceCanvasV2CardId[]
  boardNodeLookup: Map<WorkspaceCardId, WorkspaceBoardState["nodes"][number]>
  cardDataLookup: Record<WorkspaceCardId, WorkspaceBoardNodeData>
  orgNodePositionFromBoard: { x: number; y: number }
  allowEditing: boolean
  allowPeopleCanvasInteraction: boolean
  tutorialNodeData: WorkspaceCanvasNode | null
  workspacePersonPlacements: WorkspaceCanvasPersonPlacement[]
  workspacePersonById: ReadonlyMap<string, OrgPersonWithImage>
  onRemoveWorkspacePerson: (personId: string) => void
  tutorialCardPositionOverrides: Partial<
    Record<WorkspaceCanvasV2CardId, { x: number; y: number }>
  > | null
  tutorialDraggableCardIds: WorkspaceCanvasV2CardId[]
}) {
  const nextNodes = reconcileWorkspaceCanvasV2Nodes({
    previous: nodes,
    visibleCardIds,
    boardNodeLookup,
    cardDataLookup,
    orgNodePositionFromBoard,
    allowEditing,
    allowPeopleCanvasInteraction,
    tutorialNodeData,
    workspacePersonPlacements,
    workspacePersonById,
    onRemoveWorkspacePerson,
    tutorialDraggableCardIds,
    tutorialCardPositionOverrides,
  })
  const tutorialNodeState =
    tutorialNodeData?.type === "workspace-tutorial"
      ? (tutorialNodeData.data as WorkspaceCanvasTutorialNodeData)
      : null
  const suppressedNodeIdSet = new Set(
    tutorialNodeState?.suppressedNodeIds ?? []
  )

  return suppressedNodeIdSet.size === 0
    ? nextNodes
    : nextNodes.filter(
        (node) =>
          node.id === "workspace-canvas-tutorial" ||
          !suppressedNodeIdSet.has(node.id)
      )
}
