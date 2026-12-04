"use client"

import { useCallback, useMemo, type ReactNode } from "react"
import { moveWorkObjective } from "../../../../_lib/move-work-objective"
import { useWorkspaceManagement } from "@/features/workspace-management/client"
import { WorkComposerContext, type WorkObjective } from "@/components/workspace/work-composer-context"
import { PlanningComposerProvider } from "@/components/workspace/planning-composer-context"
import { orderedObjectives, type WorkItemActions } from "@/features/workspace-objectives/client"
import type { useParticleFlow } from "@/features/workspace-particles/client"

export function WorkspaceObjectiveProvider({ enabled, particles, orgId, canvasId, viewerId, onOpenDocuments, children }: {
  enabled: boolean
  particles: ReturnType<typeof useParticleFlow>["controls"]
  orgId: string
  canvasId?: string
  viewerId: string
  onOpenDocuments: () => void
  children: ReactNode
}) {
  const management = useWorkspaceManagement()
  const { canEdit, editable, pending, create, graph, prepareObjectiveEdit, edit, cardAction, refresh, deleteObjective } = particles
  const itemActions = useCallback((item: WorkObjective): WorkItemActions => ({
    rename: async title => await prepareObjectiveEdit() && edit({ ...item, title }),
    duplicate: () => cardAction(item.id, "duplicate"),
    destinations: management?.pending || management?.scope?.orgId !== orgId ? [] :
      management.scope.workspaces.filter(workspace => workspace.id !== (canvasId ?? null)),
    move: async to => {
      if (!await prepareObjectiveEdit()) return false
      const result = await moveWorkObjective({ org: orgId, from: canvasId ?? null, to, id: item.id, revision: item.revision })
      if ("error" in result) throw new Error(result.error)
      await refresh()
      return true
    },
    remove: () => deleteObjective(item.id),
  }), [prepareObjectiveEdit, edit, cardAction, management, orgId, canvasId, refresh, deleteObjective])
  const workComposer = useMemo(() => enabled && graph && !particles.error ? {
    viewerId,
    fileLibraryScope: { organizationId: orgId, userId: viewerId, openDocuments: onOpenDocuments },
    createObjective: canEdit && editable ? (title: string) =>
      create("objective", title, undefined, { fromChat: true, fromWork: true, inspect: false }) : undefined,
    objectives: orderedObjectives(graph.particles).filter(item => item.status !== "done"),
    particles: graph.particles,
    itemActions: canEdit ? itemActions : undefined,
    pending: !editable || pending,
  } : null, [enabled, particles.error, orgId, viewerId, onOpenDocuments, canEdit, editable, pending, create, graph, itemActions])
  return <WorkComposerContext value={workComposer}>
    <PlanningComposerProvider>{children}</PlanningComposerProvider>
  </WorkComposerContext>
}
