import { CANVAS_PARTICLE_TYPE, type ParticleBody } from "@/lib/workspace-canvas/particle-placement"
import { memo } from "react"
import type { NodeProps, NodeTypes } from "@xyflow/react"

import {
  ParticleNode,
  ParticleEdge,
} from "@/features/workspace-particles/client"

import {
  WorkspaceBoardNode,
} from "../../workspace-board-node"
import { WorkspaceCanvasPersonNode } from "./workspace-canvas-person-node"
import { WorkspaceDashboardDocumentNode } from "./workspace-dashboard-document-node"
import { WorkspaceDashboardParticle } from "./workspace-dashboard-particle"
import {
  WORKSPACE_CANVAS_PERSON_RELATIONSHIP_EDGE_TYPE,
  WorkspaceCanvasPersonRelationshipEdge,
} from "./workspace-canvas-person-relationship-edges"

const particleBodies = Object.freeze({
  "workspace-particle": ParticleNode,
  workspace: WorkspaceBoardNode,
  "workspace-person": WorkspaceCanvasPersonNode,
  dashboardDocument: WorkspaceDashboardDocumentNode,
  workspaceDashboard: WorkspaceDashboardParticle,
} satisfies Record<ParticleBody, NodeTypes[string]>)

const WorkspaceCanvasParticle = memo(function WorkspaceCanvasParticle(props: NodeProps) {
  const body = props.data.particleBody as ParticleBody
  const Body: NodeTypes[string] = particleBodies[body]
  return <Body {...props} type={body} />
})

export const WORKSPACE_CANVAS_V2_NODE_TYPES: Readonly<NodeTypes> = Object.freeze({
  [CANVAS_PARTICLE_TYPE]: WorkspaceCanvasParticle,
})

export const WORKSPACE_CANVAS_V2_EDGE_TYPES = Object.freeze({
  "workspace-particle": ParticleEdge,
  [WORKSPACE_CANVAS_PERSON_RELATIONSHIP_EDGE_TYPE]:
    WorkspaceCanvasPersonRelationshipEdge,
})
