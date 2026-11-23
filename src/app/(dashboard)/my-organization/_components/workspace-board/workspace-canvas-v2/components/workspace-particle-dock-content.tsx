"use client"

import { createWorkspaceFormSourceAction } from "../../../../_lib/workspace-particle-actions"

import dynamic from "next/dynamic"
import { WorkspaceChatLoading } from "@/components/workspace/workspace-chat-loading"
import { useSearchParams } from "next/navigation"
import { useMemo, type ComponentProps, type ReactNode } from "react"
import { WorkspaceAiComposer, WorkspaceNewPlan } from "@/features/workspace-ai/client"

import {
  ParticleComposer,
  particlePlanOutcomeReferences,
  ParticleLayoutActions,
  ParticleHistoryActions,
  ParticleLibrary,
  ParticleCreateActions,
  ParticleInspector,
  ParticleFocusedPreview,
  useResearchPlacement,
  type useParticleFlow,
  type ParticleLibraryTool,
} from "@/features/workspace-particles/client"
import { useWorkspaceCanvasOverlayDrawerRequest } from "./workspace-canvas-overlay-drawer-container"
type Props = { session: ReturnType<typeof useParticleFlow>["controls"] }
const WorkspaceChatKitDocuments = dynamic(() => import("@/features/workspace-ai/client").then(module => module.WorkspaceChatKitDocuments), { ssr: false, loading: WorkspaceChatLoading })
const SharePanel = dynamic(() => import("@/features/workspace-sharing/client").then((module) => module.WorkspaceSharePanel), {
  ssr: false, loading: () => <div className="p-3 text-sm" role="status">Loading Share…</div>,
})

export function WorkspaceParticleInspectorSlot({ session, workspaceCanvasId }: Props & { workspaceCanvasId?: string }) {
  if (session.selected && session.graph && session.inspectorView === "share") return <SharePanel
    key={`${session.graph.workspaceId}:${workspaceCanvasId ?? "default"}:${session.selected.id}`}
    canvasId={workspaceCanvasId ?? null} workspaceId={session.graph.workspaceId} particleId={session.selected.id}
    initialParticleIds={session.shareParticleIds}
    onDirtyChange={session.setDirty}
    onBack={() => { session.setDirty(false); session.select(session.selected?.id ?? null, { view: "details" }) }}
  />
  if (session.selected && session.inspectorView === "preview") return <ParticleFocusedPreview
    key={session.selected.id} particle={session.selected} particles={session.graph?.particles} editable={session.editable}
    onOpen={calendarEntryId => session.select(session.selected!.id, { view: "details", calendarEntryId })}
    onClose={() => { session.closeGuard.request() }}
  />
  return session.selected ? (
    <ParticleInspector
      canEditObjectiveProgress={Boolean(session.planningAccess?.isOrganizationOwner && !session.planningAccess.error)}
      responsibilityOnCanvas={!session.selected.canvasHidden}
      key={session.selected.id}
      particle={session.selected}
      editable={session.editable}
      pending={session.pending}
      onSave={session.edit}
      onSourceSaved={session.refresh}
      onClose={() => { session.closeGuard.request() }}
      onDirtyChange={session.setDirty}
      calendarEntryRequest={session.calendarEntryRequest}
      connections={session.graph?.connections}
      decisionLinks={particlePlanOutcomeReferences(session.graph)}
      activities={session.graph?.particles.filter(
        (particle) => particle.type === "activity"
      )}
    />
  ) : null
}

export function WorkspaceParticleComposerSlot({ session,sourceScope,organizationName,workspaceCanvasId }: Props & {workspaceCanvasId?:string;sourceScope:{userId:string;organizationId:string};organizationName?:string}) {
  const request = useWorkspaceCanvasOverlayDrawerRequest()
  const planPlacement = useResearchPlacement()
  const particles = session.graph?.particles
  const fundingResources = useMemo(() => particles?.flatMap(particle =>
    particle.type === "activity" && !particle.canvasHidden
      ? [{ id: particle.id, title: particle.title, revision: particle.revision }]
      : []) ?? [], [particles])
  const params = useSearchParams()
  function browseParticles(query: string, open = true) {
    session.setLibraryQuery(query)
    if (open) request?.({ tab: "tools", focusKey: "particles" })
  }
  const chatKit = params.get("chat") !== "workspace" && process.env.NEXT_PUBLIC_WORKSPACE_CHATKIT_PREVIEW === "true"
  const applyProposal: NonNullable<ComponentProps<typeof WorkspaceNewPlan>["onProposal"]> = async (result, draft, placement) => {
    if (result.target.mode !== "new_objective") return Boolean(await session.applyResearch(result.runId, result.target.objectiveId, draft))
    const graph = session.getCurrentGraph()
    if (!graph) return false
    const previous = new Set(graph.particles.map(item => item.id))
    const position = placement ?? planPlacement.prepare(graph, result, sourceScope.userId, draft)
    const saved = await session.applyResearch(result.runId, result.target, draft, position)
    const added = saved?.graph.particles.filter(item => !previous.has(item.id)).map(item => item.id) ?? []
    if (saved && added.length && !position) await session.layout.queueAfterSave(saved.graph, added)
    if (saved && added.length && position && !placement) await planPlacement.reveal(saved.graph, added)
    return Boolean(saved)
  }
  if (chatKit && process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true" && !session.graph && !session.error) return <WorkspaceChatLoading />
  if (chatKit && process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true" && session.graph && session.canEdit) {
    const revision = session.graph.revision
    const disabled = !session.editable || session.pending || Boolean(session.error)
    return <WorkspaceChatKitDocuments onProposal={applyProposal} {...sourceScope} organizationName={organizationName}
      fundingResources={fundingResources} fundingResourceId={session.selectedId ?? undefined}
      key={JSON.stringify([sourceScope.userId, sourceScope.organizationId, workspaceCanvasId])} disabled={disabled}
      onOpenPlan={id => session.focusCanvas(id)} canvasId={workspaceCanvasId ?? null} revision={revision}>
      {assistant => <ParticleComposer assistant={assistant} disabled={!session.editable} pending={session.pending}
        error={session.error} saved={session.saved} onBrowse={browseParticles} onRetry={() => void session.retry()}
        onCreate={(type, title) => session.create(type, title, undefined, { fromChat: true, inspect: false })} />}
    </WorkspaceChatKitDocuments>
  }
  return (
    <>
    <WorkspaceNewPlan
      reviewDocumentProcessing={params.get("chat") === "workspace" && params.get("review") === "document-processing"}
      initialThread={params.get("thread") ?? (params.get("chat") === "workspace" ? null : undefined)}
      onOpenPlan={id => { session.focusCanvas(id) }}
      enabled={process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true" && Boolean(session.graph) && session.canEdit}
      {...sourceScope} canvasId={workspaceCanvasId ?? null} revision={session.graph?.revision ?? 0}
      disabled={!session.editable || session.pending || Boolean(session.error)} onProposal={applyProposal}>{planner => <WorkspaceAiComposer sourceScope={sourceScope} organizationName={organizationName}>{assistant => <ParticleComposer
      assistant={assistant}
      planner={planner}
      disabled={!session.editable}
      pending={session.pending}
      error={session.error}
      saved={session.saved}
      onCreate={(type, title) => session.create(type, title, undefined, { fromChat: true, inspect: false })}
      onBrowse={browseParticles}
      onRetry={() => void session.retry()}
    />}</WorkspaceAiComposer>}</WorkspaceNewPlan>
    </>
  )
}

export function WorkspaceParticleCreateSlot({ session }: Props) {
  return (
    <>
      <ParticleCreateActions
        disabled={!session.editable}
        onCreate={session.create}
      />
      <ParticleLayoutActions
        disabled={!session.editable}
        layout={session.layout}
      />
      <ParticleHistoryActions
        disabled={!session.editable}
        history={session.history}
      />
    </>
  )
}

export function WorkspaceParticleLibrarySlot({
  session,
  canEdit,
  tools,
  beforeLibrary,
  focusRequestId,
}: Props & {
  beforeLibrary?: ReactNode
  focusRequestId?: number
  canEdit: boolean
  tools?: ParticleLibraryTool[]
}) {
  return (
    <ParticleLibrary
      beforeLibrary={beforeLibrary}
      focusRequestId={focusRequestId}
      backLabel="Back to Tools"
      includeSavedParticles={false}
      images={session.images}
      workspaceId={session.graph?.workspaceId}
      externalQuery={session.libraryQuery}
      onSaveForm={createWorkspaceFormSourceAction}
      onFormSaved={session.refresh}
      unconfirmedPlacement={session.hasUnconfirmedWrite}
      onPlacementReview={session.refresh}
      onAddPreset={(particle) =>
        session.create(particle.type, particle.title, particle)
      }
      connectedParticleIds={session.graph ? [...session.graph.connections.flatMap(edge => [edge.source, edge.target]), ...(session.graph.rootId ? [session.graph.rootId] : [])] : []}
      particles={session.graph?.particles ?? null}
      tools={tools}
      onPlace={(id, visible) => void session.setPlacement(id, visible)}
      editable={session.editable}
      canEdit={canEdit}
      pending={session.pending}
      error={session.error}
      onCreate={session.create}
      onRetry={() => void session.retry()}
    />
  )
}
