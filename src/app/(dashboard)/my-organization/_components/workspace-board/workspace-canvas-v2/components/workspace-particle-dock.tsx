"use client"

import { memo, useContext } from "react"
import {
  createParticle, revealChatPlacement, ParticleDiscardDialog,
  particleInspectorMaxWidth,
  type ParticleLibraryTool,
  type useParticleFlow,
} from "@/features/workspace-particles/client"
import { WorkSidebar, reorderObjectiveOperations, type WorkParticleView } from "@/features/workspace-objectives/client"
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
  workView: WorkParticleView
  onWorkView: React.Dispatch<React.SetStateAction<WorkParticleView>>
  tutorialActive: boolean
}

// Position-only canvas changes must not rerender retained editors or previews.
export const WorkspaceParticleDock = memo(function WorkspaceParticleDock({
  particles,
  tools,
  workView, onWorkView, tutorialActive,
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
                onCreate={particles.canEdit && particles.editable ? async title => {
                  const graph = particles.getCurrentGraph()
                  if (!graph) return false
                  const item = createParticle("objective", { id: crypto.randomUUID(), workspaceId: graph.workspaceId, title, now: new Date().toISOString() })
                  const saved = await particles.create("objective", title, item, { fromChat: true, fromWork: true, inspect: false })
                  if (saved) onWorkView({ open: item.id, hover: null })
                  return saved
                } : undefined}
                openId={workView.open}
                onPreview={(id, row) => {
                  const flow = particles.flow.current
                  const bounds = row?.closest("[data-work-sidebar]")?.getBoundingClientRect()
                  let hover: WorkParticleView["hover"] = null
                  if (id && row && bounds && flow && id !== workView.open) {
                    const viewport = row.closest(".workspace-layout-surface")?.getBoundingClientRect()
                    const width = (flow.getNode(id)?.measured?.width ?? 280) * flow.getZoom()
                    const x = viewport && bounds.right + 16 + width > viewport.right
                      ? Math.max(viewport.left + 8, bounds.left - width - 16) : bounds.right + 16
                    hover = { id, position: flow.screenToFlowPosition({ x, y: row.getBoundingClientRect().top }) }
                  }
                  onWorkView(current => current.hover === hover ? current : { ...current, hover })
                }}
                onToggle={id => {
                  const open = id === workView.open ? null : id
                  onWorkView({ open, hover: null })
                  const graph = particles.getCurrentGraph()
                  const root = graph?.particles.find(item => item.id === open)
                  if (root?.type === "objective" && graph && particles.flow.current) {
                    const ids = new Set([root.id, ...(root.data.planning?.plans ?? []).flatMap(plan => plan.particleIds)])
                    revealChatPlacement(particles.flow.current, graph.particles.filter(item => ids.has(item.id) && !item.canvasHidden), root)
                  }
                }}
                onMove={particles.editable ? (id, target) => {
                  const graph = particles.getCurrentGraph()
                  if (graph) void particles.commit(reorderObjectiveOperations(graph.particles, id, target), { optimistic: true })
                } : undefined}
              />
            )}
          </div>
        ) : null
      }
    />
    </>
  )
})
