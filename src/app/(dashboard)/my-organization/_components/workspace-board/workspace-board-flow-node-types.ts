"use client"

import type { Node } from "@xyflow/react"

import type {
  WorkspaceCanvasTutorialNodeData,
} from "@/features/workspace-canvas-tutorial"

import type {
  WorkspaceBoardNodeData,
} from "./workspace-board-node"

export type WorkspaceFlowNodeData =
  | WorkspaceBoardNodeData
  | WorkspaceCanvasTutorialNodeData
export type WorkspaceFlowNode = Node<WorkspaceFlowNodeData>
