"use client"

import { memo, useContext } from "react"
import {
  ParticleDiscardDialog,
  particleInspectorMaxWidth,
  type ParticleLibraryTool,
  type useParticleFlow,
} from "@/features/workspace-particles/client"
import { WorkSidebar } from "@/features/workspace-objectives/client"
import { WorkspaceCanvasChatContext } from "./workspace-canvas-chat"
import { WorkspaceCanvasOverlayDrawer } from "./workspace-canvas-overlay-drawer"
import type { WorkspaceOverlayDrawerProps } from "./workspace-overlay-drawer-props"
import {
  WorkspaceParticleComposerSlot,
  WorkspaceParticleInspectorSlot,
  WorkspaceParticleLibrarySlot,
} from "./workspace-particle-dock-content"

type Props = WorkspaceOverlayDrawerProps & {
  particles: ReturnType<typeof useParticleFlow>["controls"]
  tools: ParticleLibraryTool[]
  tutorialActive: boolean
}

// Position-only canvas changes must not rerender retained editors or previews.
export const WorkspaceParticleDock = memo(function WorkspaceParticleDock({
  particles,
  tools,
  tutorialActive,
  ...props
}: Props) {
  const anchored = useContext(WorkspaceCanvasChatContext)
  return (
    <>
    <ParticleDiscardDialog guard={particles.closeGuard} />
    <WorkspaceCanvasOverlayDrawer
      {...props}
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
          <div data-work-chat-host className="relative">
            <WorkspaceParticleComposerSlot workspaceCanvasId={props.uiPreferencesScope.workspaceCanvasId} session={particles} sourceScope={{userId:props.viewerId,organizationId:props.uiPreferencesScope.orgId}} organizationName={props.organizationEditorData.initialProfile.name ?? undefined} />
            {anchored && particles.graph && !particles.error && (
              <WorkSidebar
                key={JSON.stringify([props.viewerId, props.uiPreferencesScope.orgId, props.uiPreferencesScope.workspaceCanvasId])}
                particles={particles.graph.particles}
                pending={particles.pending}
                onCreate={particles.canEdit && particles.editable ? title => particles.create("objective", title, undefined, { fromChat: true, inspect: false }) : undefined}
                onOpenNode={id => particles.select(id)}
              />
            )}
          </div>
        ) : null
      }
    />
    </>
  )
})
