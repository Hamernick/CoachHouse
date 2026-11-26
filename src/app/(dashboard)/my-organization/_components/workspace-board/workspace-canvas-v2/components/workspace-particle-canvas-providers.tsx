"use client"

import { useMemo, type ComponentProps } from "react"
import { useParticleFlow, personPlacements, ParticleLibraryDragProvider, ParticleTeamProvider } from "@/features/workspace-particles/client"
import { DataViewCanvasContext } from "@/features/workspace-data-views/client"
import { getWorkspaceCanvasPersonNodeId } from "./workspace-canvas-person-node-model"
import { useObjectivePlanningAccess } from "@/features/workspace-objectives/client"
import { WorkspaceCanvasOverlayDrawerContainerProvider } from "./workspace-canvas-overlay-drawer-container"

export function WorkspaceParticleCanvasProviders({
  children,
  container,
  onPlaceParticle,
  workspaceId,
  scopeKey,
  canvasId,
  canPlaceParticles,
  ...props
}: ComponentProps<typeof WorkspaceCanvasOverlayDrawerContainerProvider> & {
  onPlaceParticle: ComponentProps<typeof ParticleLibraryDragProvider>["onPlace"]
  workspaceId: string
  scopeKey: string
  canvasId: string
  canPlaceParticles: boolean
}) {
  return (
    <ParticleLibraryDragProvider
      canvas={container}
      onPlace={onPlaceParticle}
      workspaceId={workspaceId}
      scopeKey={scopeKey}
      enabled={canPlaceParticles}
    >
      <WorkspaceCanvasOverlayDrawerContainerProvider
        container={container}
        {...props}
      >
        <DataViewCanvasContext.Provider value={canvasId}>
          <ParticleTeamProvider workspaceId={workspaceId}>{children}</ParticleTeamProvider>
        </DataViewCanvasContext.Provider>
      </WorkspaceCanvasOverlayDrawerContainerProvider>
    </ParticleLibraryDragProvider>
  )
}

/** Application composition supplies the same checked actor to both feature surfaces. */
export function useWorkspaceParticleFlow({ nodes, ...input }: Parameters<typeof useParticleFlow>[0] & { userId: string; nodes: readonly { id: string; hidden?: boolean }[] }) {
  const visibleKey = nodes.filter(node => !node.hidden).map(node => node.id).join("\0")
  const visibleToolIds = useMemo(() => visibleKey ? visibleKey.split("\0") : [], [visibleKey])
  const planningAccess = useObjectivePlanningAccess({ userId: input.userId, organizationId: input.workspaceId })
  const particles = useParticleFlow({ ...input, planningAccess, visibleToolIds })
  const personNodeIds = useMemo(() => new Map(input.session.graph ? Array.from(personPlacements(input.session.graph), ([personId, item]) => [item.id, getWorkspaceCanvasPersonNodeId(personId)]) : []), [input.session.graph])
  const personNodes = useMemo(() => particles.nodes.filter(node => !personNodeIds.has(node.id)), [particles.nodes, personNodeIds])
  const personEdges = useMemo(() => particles.edges.map(edge => ({
      ...edge,
      source: personNodeIds.get(edge.source) ?? edge.source,
      target: personNodeIds.get(edge.target) ?? edge.target,
      sourceHandle: personNodeIds.has(edge.source) ? undefined : edge.sourceHandle,
      targetHandle: personNodeIds.has(edge.target) ? undefined : edge.targetHandle,
    })), [particles.edges, personNodeIds])
  return { ...particles, nodes: personNodes, edges: personEdges }
}
