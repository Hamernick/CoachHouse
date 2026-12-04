"use client"

import { useWorkspaceManagement } from "@/features/workspace-management/client"
import { useSearchParams } from "next/navigation"
import { memo, useContext, useMemo } from "react"
import {
  ParticleDiscardDialog,
  particleInspectorMaxWidth,
  type ParticleLibraryTool,
  type useParticleFlow,
} from "@/features/workspace-particles/client"
import { WorkspaceCanvasChatContext } from "./workspace-canvas-chat"
import { WorkspaceCanvasOverlayDrawer } from "./workspace-canvas-overlay-drawer"
import { particleOpensFullscreen } from "./use-workspace-particle-drawer-request"
import { WorkspaceParticleNavigation } from "./workspace-particle-navigation"
import type { WorkspaceOverlayDrawerProps } from "./workspace-overlay-drawer-props"
import {
  WorkspaceParticleComposerSlot,
  WorkspaceParticleInspectorSlot,
  WorkspaceParticleLibrarySlot,
} from "./workspace-particle-dock-content"

type Props = WorkspaceOverlayDrawerProps & {
  particles: ReturnType<typeof useParticleFlow>["controls"]
  focusDashboard?: (ids: readonly string[]) => boolean
  tools: ParticleLibraryTool[]
  tutorialActive: boolean
  onFocusOrganization?: () => boolean
  organizationSelected: boolean
  visibleParticleKey: string | null
}

// Position-only canvas changes must not rerender retained editors or previews.
export const WorkspaceParticleDock = memo(function WorkspaceParticleDock({
  particles,
  tools,
  focusDashboard, tutorialActive, visibleParticleKey, onFocusOrganization, organizationSelected,
  ...props
}: Props) {
  const anchored = useContext(WorkspaceCanvasChatContext)
  const params = useSearchParams()
  const managedChat = params.get("chat") !== "workspace" &&
    process.env.NEXT_PUBLIC_WORKSPACE_CHATKIT_PREVIEW === "true" && process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true" &&
    (particles.graph ? particles.canEdit : !particles.error)
  const management = useWorkspaceManagement()
  const { graph } = particles
  const navigationParticles = useMemo(() => {
    const visibleIds = new Set(visibleParticleKey?.split("\0"))
    return (graph?.particles ?? [])
      .filter(particle => visibleIds.has(particle.id))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [graph, visibleParticleKey])
  const { orgId, workspaceCanvasId } = props.uiPreferencesScope
  const workspaceScope = management?.scope
  const workspaceName = workspaceScope?.orgId === orgId
    ? workspaceScope.workspaces.find(workspace => workspace.id === (workspaceCanvasId ?? null))?.name
    : undefined

  return (
    <>
    <ParticleDiscardDialog guard={particles.closeGuard} />
    <WorkspaceCanvasOverlayDrawer
      {...props}
      chatPanels={managedChat && anchored && !tutorialActive}
      particleNavigation={visibleParticleKey !== null && (
        <WorkspaceParticleNavigation tools={tools} focusDashboard={focusDashboard} workspaceName={workspaceName ?? (workspaceCanvasId ? undefined : "Home")} items={navigationParticles} activeId={particles.canvasSelectedId ?? (organizationSelected ? "organization-overview" : null)}
          onFocusOrganization={onFocusOrganization}
          scope={JSON.stringify([props.viewerId, orgId, workspaceCanvasId ?? null])} revision={graph?.revision} allParticles={graph?.particles} viewerId={props.viewerId} memberships={particles.memberships}
          inspectorId={particles.selected?.id} loading={!graph && !particles.error} onNavigate={particles.focusCanvas} />
      )}
      openParticleFullscreen={particleOpensFullscreen(particles.selected, particles.inspectorView === "share")}
      particleSelectionId={particles.selectedId}
      particleSelectionKey={particles.selectionRequest}
      particleInspectorTitle={particles.inspectorView === "share" ? "Share page" : particles.selected?.title}
      particleInspectorMaxWidth={
        particles.inspectorView === "share" || particles.inspectorView === "preview" ? 720 : particles.selected
          ? particleInspectorMaxWidth(particles.selected)
          : undefined
      }
      particleInspector={
        particles.selected ? (
          <WorkspaceParticleInspectorSlot session={particles} workspaceCanvasId={props.uiPreferencesScope.workspaceCanvasId} />
        ) : null
      }
      onCloseParticleInspector={particles.closeGuard.request}
      particleLibrary={(libraryProps) => (
        <WorkspaceParticleLibrarySlot
          {...libraryProps}
          session={particles}
          tools={tools}
          canEdit={props.canEdit}
        />
      )}
      particleComposer={
        !tutorialActive ? (
          <div className="relative">
              <WorkspaceParticleComposerSlot managedChat={managedChat} workspaceCanvasId={props.uiPreferencesScope.workspaceCanvasId} session={particles} sourceScope={{userId:props.viewerId,organizationId:props.uiPreferencesScope.orgId}} organizationName={props.organizationEditorData.initialProfile.name ?? undefined} />
          </div>
        ) : null
      }
    />
    </>
  )
})
