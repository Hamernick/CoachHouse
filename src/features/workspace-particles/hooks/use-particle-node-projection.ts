"use client"

import { isCanvasGraphParticle } from "../lib/canvas-particle-kinds"
import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react"
import type { Node } from "@xyflow/react"
import type { ParticleGraph } from "../types"
import type { ParticleNodeData } from "../components/particle-node"
import type { MembershipResponsibility } from "../lib/particle-membership-responsibility"
import { reconcileParticleNode } from "../lib/particle-node-state"
import { animateParticleNodes } from "../lib/particle-node-transition"

type Input = {
  graph: ParticleGraph | null
  removing: ReadonlySet<string>
  previous: RefObject<Node<ParticleNodeData>[]>
  setNodes: Dispatch<SetStateAction<Node<ParticleNodeData>[]>>
  selectedId: string | null
  expandedId: string | null
  movable: boolean
  pending: boolean
  layoutBusy: boolean
  assignmentVersion: number
  positionVersion: number
  positionPending: (id: string) => boolean
  isResizing: (id: string) => boolean
  isAssignmentDirty: (id: string) => boolean
  memberships: Map<string, MembershipResponsibility[]>
  assignmentContext?: string
  walkthroughId: string | null
  data: Omit<ParticleNodeData, "particle">
}
/** One measured projection owns card and contextual rail bounds. */
export function useParticleNodeProjection(input: Input) {
  const { graph, removing, previous, setNodes, selectedId, expandedId, movable, pending, layoutBusy, positionVersion, assignmentVersion,
    positionPending, isResizing, isAssignmentDirty, memberships, assignmentContext, walkthroughId, data } = input
  useEffect(() => {
    const before = previous.current
    const next = (graph?.particles ?? []).filter(particle => isCanvasGraphParticle(particle) && !particle.canvasHidden && !removing.has(particle.id)).map(particle => {
      const old = before.find(node => node.id === particle.id)
      return reconcileParticleNode({ old, particle, selectedId, movable, resizing: isResizing(particle.id),
        keepPosition: Boolean(old?.dragging || pending || layoutBusy || positionPending(particle.id)),
        data: { ...data, particle, expanded: particle.id === expandedId,
          memberships: memberships.get(particle.id) ?? (old?.data.memberships && isAssignmentDirty(particle.id) ? [] : undefined),
          assignmentContext: particle.id === walkthroughId ? assignmentContext : undefined },
      })
    })
    return animateParticleNodes(before, next, setNodes, positionPending, layoutBusy)
  }, [graph, removing, previous, setNodes, selectedId, expandedId, movable, pending, layoutBusy, positionVersion, assignmentVersion,
    positionPending, isResizing, isAssignmentDirty, memberships, assignmentContext, walkthroughId, data])
}
