"use client"

import { moveWorkObjective } from "../../../../_lib/move-work-objective"
import { useWorkspaceManagement } from "@/features/workspace-management/client"
import { memo, useCallback, useContext, useMemo, useState } from "react"
import { WorkComposerContext, type WorkObjective } from "@/components/workspace/work-composer-context"
import {
  ParticleDiscardDialog,
  particleInspectorMaxWidth,
  type ParticleLibraryTool,
  type useParticleFlow,
} from "@/features/workspace-particles/client"
import { WorkSidebar, toggleWork, orderedObjectives, reorderWorkOperations, type WorkItemActions, type WorkParticleView } from "@/features/workspace-objectives/client"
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
  onOpenDocuments: () => void
  tutorialActive: boolean
}

// Position-only canvas changes must not rerender retained editors or previews.
export const WorkspaceParticleDock = memo(function WorkspaceParticleDock({
  particles,
  tools,
  workView, onWorkView, onOpenDocuments, tutorialActive,
  ...props
}: Props) {
  const anchored = useContext(WorkspaceCanvasChatContext)
  const management = useWorkspaceManagement()
  const [workToolbar, setWorkToolbar] = useState<HTMLDivElement | null>(null)
  const showWork = anchored && Boolean(particles.graph) && !particles.error
  const { canEdit, editable, pending, create, graph, select, prepareObjectiveEdit, edit, cardAction, refresh, deleteObjective } = particles
  const { orgId, workspaceCanvasId } = props.uiPreferencesScope
  const itemActions = useCallback((item: WorkObjective): WorkItemActions => ({
    rename: async title => await prepareObjectiveEdit() && edit({ ...item, title }),
    duplicate: () => cardAction(item.id, "duplicate"),
    destinations: management?.pending || management?.scope?.orgId !== orgId ? [] :
      management.scope.workspaces.filter(workspace => workspace.id !== (workspaceCanvasId ?? null)),
    move: async to => {
      if (!await prepareObjectiveEdit()) return false
      const result = await moveWorkObjective({ org: orgId, from: workspaceCanvasId ?? null, to, id: item.id, revision: item.revision })
      if ("error" in result) throw new Error(result.error)
      await refresh()
      return true
    },
    remove: () => deleteObjective(item.id),
  }), [prepareObjectiveEdit, edit, cardAction, management, orgId, workspaceCanvasId, refresh, deleteObjective])
  const workComposer = useMemo(() => showWork ? {
    fileLibraryScope: { organizationId: orgId, userId: props.viewerId, openDocuments: onOpenDocuments },
    toolbarRef: setWorkToolbar,
    createObjective: canEdit && editable ? (title: string) =>
      create("objective", title, undefined, { fromChat: true, fromWork: true, inspect: false }) : undefined,
    objectives: orderedObjectives(graph?.particles ?? []).filter(item => item.status !== "done"),
    particles: graph?.particles,
    itemActions: canEdit ? itemActions : undefined,
    pending: !editable || pending,
    openObjective: (id: string) => select(id, { view: "details" }),
  } : null, [showWork, orgId, props.viewerId, onOpenDocuments, canEdit, editable, pending, create, graph, itemActions, select])
  function workAnchor(id: string, row?: HTMLElement) {
    const flow = particles.flow.current
    const sidebar = row?.closest("[data-work-sidebar]") ?? document.querySelector("[data-work-sidebar]")
    const host = sidebar?.closest(".workspace-layout-surface")
    if (!flow || !sidebar || !host) return null
    const rect = (b: DOMRect) => ({ ...flow.screenToFlowPosition({ x: b.left, y: b.top }), width: b.width / flow.getZoom(), height: b.height / flow.getZoom() })
    const bounds = sidebar.getBoundingClientRect(), frame = host.getBoundingClientRect()
    const w = (flow.getNode(id)?.measured?.width ?? 280) * flow.getZoom()
    const h = (flow.getNode(id)?.measured?.height ?? 200) * flow.getZoom()
    const x = bounds.right + 24 + w <= frame.right ? bounds.right + 24 : Math.max(frame.left + 12, bounds.left - w - 24)
    const y = Math.max(frame.top + 12, Math.min(row?.getBoundingClientRect().top ?? bounds.top, frame.bottom - h - 12))
    const obstacles = Array.from(host.querySelectorAll("[data-workspace-canvas-chat], [data-work-sidebar], [data-workspace-top-navigation]"),
      el => rect(el.getBoundingClientRect())).filter(b => b.width && b.height)
    return { id, position: flow.screenToFlowPosition({ x, y }), frame: rect(frame), obstacles }
  }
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
            <WorkComposerContext value={workComposer}>
              <WorkspaceParticleComposerSlot workspaceCanvasId={props.uiPreferencesScope.workspaceCanvasId} session={particles} sourceScope={{userId:props.viewerId,organizationId:props.uiPreferencesScope.orgId}} organizationName={props.organizationEditorData.initialProfile.name ?? undefined} />
            {anchored && particles.graph && !particles.error && (
              <WorkSidebar
                key={JSON.stringify([props.viewerId, props.uiPreferencesScope.orgId, props.uiPreferencesScope.workspaceCanvasId])}
                particles={particles.graph.particles}
                toolbar={workToolbar}
                pending={!particles.editable || particles.pending}
                itemActions={workComposer?.itemActions}
                openIds={workView.open.map(anchor => anchor.id)}
                onPreview={(id, row) => {
                  const hover = id && !workView.open.some(a => a.id === id) ? workAnchor(id, row) : null
                  onWorkView(current => current.hover === hover ? current : { ...current, hover })
                }}
                onToggle={(id, row) => {
                  const anchor = workAnchor(id, row)
                  if (anchor) onWorkView(current => toggleWork(current, anchor))
                }}
                onMove={particles.editable ? (id, target) => {
                  const graph = particles.getCurrentGraph()
                  if (graph) void particles.commit(reorderWorkOperations(graph.particles, id, target), { optimistic: true })
                } : undefined}
              />
            )}
            </WorkComposerContext>
          </div>
        ) : null
      }
    />
    </>
  )
})
