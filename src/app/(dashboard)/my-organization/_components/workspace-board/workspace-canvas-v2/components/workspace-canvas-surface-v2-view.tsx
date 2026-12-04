"use client"

import { canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { projectCanvasParticle } from "@/lib/workspace-canvas/particle-placement"
import { ParticleChatDestination, type AddParticleToChat } from "@/components/workspace/work-composer-context"
import { WorkspaceSurfaceContext } from "@/components/workspace/workspace-surface-context"
import { placeManagedForm, ResearchBoardDropProvider } from "@/features/workspace-ai/client"
import { placeManagedBudgetTable } from "../../../../_lib/workspace-budget-table-actions"

import { useWorkspaceTutorialRestartAccountMenuAction } from "./use-workspace-tutorial-restart-account-menu-action"
import { useSearchParams } from "next/navigation"
import { useCallback, useMemo, useRef, useState } from "react"
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  type Node,
  SelectionMode,
  ConnectionLineType,
} from "@xyflow/react"

import {
  useRegisterAppShellAccountMenuAction,
} from "@/components/app-shell/account-menu-actions-context"
import { WorkspaceReactFlowErrorBootstrap } from "@/components/workspace/workspace-reactflow-error-bootstrap"
import { WorkspaceLoadingIndicator } from "@/components/workspace/workspace-page-loading"
import {
  useParticleCalendarTarget,
  ParticleGeometryObserver,
} from "@/features/workspace-particles/client"
import { WorkspaceCardShortcutRail } from "../shortcuts/workspace-card-shortcut-rail"
import { WorkspaceCanvasErrorBoundary } from "../runtime/workspace-canvas-error-boundary"
import {
  WORKSPACE_CANVAS_V2_EDGE_TYPES,
  WORKSPACE_CANVAS_V2_NODE_TYPES,
} from "./workspace-canvas-node-types"
import { WorkspaceCanvasEdgeContextMenu } from "./workspace-canvas-edge-context-menu"
import { WorkspaceCanvasSurfaceV2ViewportControls } from "./workspace-canvas-surface-v2-viewport-controls-panel"
import { useWorkspaceCanvasSurfaceGestureGuards } from "./workspace-canvas-surface-v2-gesture-effect"
import { useWorkspaceParticleFlow, WorkspaceParticleCanvasProviders } from "./workspace-particle-canvas-providers"
import { WorkspaceCanvasChatContext } from "./workspace-canvas-chat"
import { useWorkspaceMagneticDrag } from "./use-workspace-magnetic-drag"
import { createWorkspaceGroupArrangementBridge, useWorkspaceGroupArrangement } from "./use-workspace-group-arrangement"
import { WorkspaceGroupOutlines } from "./workspace-group-outlines"
import { starterIds, useWorkspaceDashboard } from "./use-workspace-dashboard"
import { WorkspaceObjectiveProvider } from "./workspace-objective-provider"
import { useDashboardDocumentViewers, isDashboardDocument } from "./use-dashboard-document-viewers"
import { WorkspaceParticleDock } from "./workspace-particle-dock"
import { WorkspaceCanvasSurfaceV2MobileShortcutOverlay } from "./workspace-canvas-surface-v2-mobile-shortcut-overlay"
import { useWorkspaceCanvasPeopleActions } from "./use-workspace-canvas-people-actions"
import { useWorkspaceParticleLibrary } from "./use-workspace-particle-library"
import { resolveWorkspaceCanvasSelection } from "./use-workspace-canvas-selection"
import { useWorkspaceParticleConnectionLayer } from "./use-workspace-particle-connection-layer"
import { useWorkspaceParticleFlowHandlers } from "./workspace-particle-flow-handlers"
import type { WorkspaceCanvasSurfaceV2ViewProps } from "./workspace-canvas-surface-v2-view-types"

const MULTI_SELECTION_KEYS = ["Shift", "Meta", "Control"]
const CONNECTION_LINE_STYLE = {
  stroke: "var(--muted-foreground)",
  strokeWidth: 2,
}

const WORKSPACE_CANVAS_V2_PRO_OPTIONS = Object.freeze({ hideAttribution: true })

function WorkspaceCanvasEmptyState({ visible, message }: {
  visible: boolean
  message: WorkspaceCanvasSurfaceV2ViewProps["emptyStateMessage"]
}) {
  if (!visible || !message) return null
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center px-6">
      <p className="canvas-glass text-muted-foreground rounded-md border px-3 py-2 text-center text-xs">{message}</p>
    </div>
  )
}

function useOrganizationFocus(
  { controls: { select }, flow }: ReturnType<typeof useWorkspaceParticleFlow>,
  onNodesChange: WorkspaceCanvasSurfaceV2ViewProps["onNodesChange"],
  onFocusCard: WorkspaceCanvasSurfaceV2ViewProps["onFocusCard"],
) {
  return useCallback(() => {
    if (!select(null, { restoreFocus: false })) return false
    const nodes = flow.current?.getNodes() ?? []
    onNodesChange(nodes.filter(node => Boolean(node.selected) !== (node.id === "organization-overview"))
      .map(node => ({ type: "select", id: node.id, selected: node.id === "organization-overview" })))
    onFocusCard("organization-overview")
    return true
  }, [select, flow, onNodesChange, onFocusCard])
}

function useCanvasReadiness(initializeFlow: WorkspaceCanvasSurfaceV2ViewProps["onInit"]) {
  const [canvasReady, setCanvasReady] = useState(false)
  const handleCanvasInit = useCallback<WorkspaceCanvasSurfaceV2ViewProps["onInit"]>(
    (instance) => {
      initializeFlow(instance)
      setCanvasReady(true)
    },
    [initializeFlow]
  )
  return { canvasReady, handleCanvasInit }
}


function useProjectedCanvasParticles(
  nodes: Node[],
  displaced: ReturnType<typeof useWorkspaceParticleLibrary>["displaced"],
  groupArrangementPositions: ReturnType<typeof useWorkspaceGroupArrangement>,
) {
  const projectedParticles = useMemo(() => nodes.flatMap(node => projectCanvasParticle(node) ?? []), [nodes])
  const { positions: resizePositions, savingWidget } = groupArrangementPositions
  return useMemo(() => {
    if (!displaced && !resizePositions && !savingWidget) return projectedParticles
    return projectedParticles.map(particle => {
      if (particle.id === savingWidget?.id) {
        const dimensions = canvasPresetDimensions(savingWidget.size)
        return { ...particle, ...dimensions, style: { ...particle.style, ...dimensions },
          data: { ...particle.data, widgetSize: savingWidget.size, ...(particle.id === "dashboard-files" && { size: dimensions }) } }
      }
      const position = displaced?.get(particle.id) ?? resizePositions?.get(particle.id)
      return position ? { ...particle, position, className: (particle.className ?? "") + " workspace-group-reordering" } : particle
    })
  }, [projectedParticles, displaced, resizePositions, savingWidget])
}

function useCombinedFlowNodes(libraryNodes: Node[], particleNodes: Node[]) {
  return useMemo(() => [...libraryNodes, ...particleNodes], [libraryNodes, particleNodes])
}

export function WorkspaceCanvasSurfaceV2View(props: WorkspaceCanvasSurfaceV2ViewProps) {
  const {
    initialViewport,
    particleSession,
    libraryCardData,
    hiddenToolIds,
    onPlaceWorkspaceTool,
    onFocusCard,
    nodes,
    edges,
    allowEditing,
    peopleCanvasInteractionEnabled,
    workspaceDataDrawerCanEdit,
    nodesDraggable,
    tutorialActive,
    presentationMode,
    workspaceDataDrawerViewerId,
    uiPreferencesScope,
    showTutorialRestart,
    onNodesChange,
    onNodeClick,
    onNodeDoubleClick,
    onKeyDownCapture,
    onNodeDragStop,
    onSelectionDragStop,
    onConnect,
    isValidConnection,
    onEdgeDoubleClick,
    onEdgeContextMenu,
    onInit,
    onTutorialRestart,
    onOpenWorkspaceDataDrawer,
    onCloseEdgeContextMenu,
  } = props
  const particles = useWorkspaceParticleFlow({
    userId: workspaceDataDrawerViewerId,
    workspaceId: uiPreferencesScope.orgId,
    session: particleSession,
    nodes,
    canEdit: allowEditing && !tutorialActive,
  })
  const particleConnections = useWorkspaceParticleConnectionLayer(
    particles,
    {
      onConnect,
      isValidConnection,
      onEdgeDoubleClick,
      onEdgeContextMenu,
    },
    onCloseEdgeContextMenu
  )
  const [flowFrameContainer, setFlowFrameContainer] =
    useState<HTMLDivElement | null>(null)
  const [arrangement] = useState(createWorkspaceGroupArrangementBridge)
  const library = useWorkspaceParticleLibrary({
    arrangement,
    sourceNodes: (): Node[] => [...flowNodes, ...dashboard.nodes],
    frame: flowFrameContainer,
    nodes,
    particles,
    workspaceId: uiPreferencesScope.orgId,
    hiddenToolIds,
    onPlaceWorkspaceTool,
    libraryCardData,
    allowEditing,
    tutorialActive,
  })
  const guideParams = useSearchParams()
  useParticleCalendarTarget(guideParams.get("particle"), particles.graph, particles.sourceRevision, uiPreferencesScope.orgId, particles.select)
  const guideStack =
    guideParams.get("guide") === "1" &&
    ["identity", "identity-edit"].includes(guideParams.get("guideStep") ?? "")

  const [surfaceContainer, setSurfaceContainer] = useState<HTMLDivElement | null>(null)
  const selectionGestures = resolveWorkspaceCanvasSelection(tutorialActive)
  const nodesSelectable = !tutorialActive
  const selectNodesOnDrag = !tutorialActive && (allowEditing || peopleCanvasInteractionEnabled)
  const tutorialRestartAccountMenuAction =
    useWorkspaceTutorialRestartAccountMenuAction({
      showTutorialRestart,
      onTutorialRestart,
    })
  const { handleCanvasDragOver, handleCanvasDrop, peopleCanvasActions } =
    useWorkspaceCanvasPeopleActions(props, library, flowFrameContainer)
  const flowNodes = useCombinedFlowNodes(library.nodes, particles.nodes)
  const visibleParticleKey = presentationMode ? null : flowNodes
    .filter(node => node.type === "workspace-particle" && !node.hidden && !("exiting" in node.data && node.data.exiting))
    .map(node => node.id).join("\0")
  const flowEdges = useMemo(
    () => [...edges, ...particles.edges].map(edge => ({ ...edge, ariaLabel: edge.ariaLabel ?? (typeof edge.label === "string" ? edge.label : undefined), label: undefined })),
    [edges, particles.edges]
  )
  const flowHandlers = useWorkspaceParticleFlowHandlers(particles, {
    onNodesChange,
    onNodeClick,
    onKeyDownCapture,
    onNodeDragStop,
    onSelectionDragStop,
    onInit,
  })
  const { canvasReady, handleCanvasInit } = useCanvasReadiness(flowHandlers.onInit)
  const seed = libraryCardData["organization-overview"].seed
  const scope = useMemo(() => ({ organizationId: uiPreferencesScope.orgId, userId: workspaceDataDrawerViewerId,
    workspaceCanvasId: uiPreferencesScope.workspaceCanvasId ?? undefined }), [uiPreferencesScope.orgId, uiPreferencesScope.workspaceCanvasId, workspaceDataDrawerViewerId])
  const documents = useDashboardDocumentViewers(scope, particles.flow, flowFrameContainer, workspaceDataDrawerCanEdit, !tutorialActive && !presentationMode, particles.controls)
  const dashboardData = useMemo(() => {
    return {
      Team: { title: "Team", scope, members: seed.members.slice(0, 6).map(member => ({
        id: member.userId, name: member.name || member.email || "Team member", avatar: member.avatarUrl,
      })) },
      Objectives: { title: "Objectives", scope },
      Activity: { title: "Activity", scope, events: [...seed.activityFeed].sort((a,b) => b.timestamp.localeCompare(a.timestamp)).slice(0,3) },
      Files: { title: "Files", scope, library: documents.library, onOpen: documents.open },
    } as const
  }, [scope, seed.members, seed.activityFeed, documents.library, documents.open])
  const dashboard = useWorkspaceDashboard({
    arrangement, toolIds: library.tools.map(tool => tool.id), flow: particles.flow, enabled: !tutorialActive && !presentationMode, editable: allowEditing && nodesDraggable,
    ready: canvasReady, frame: flowFrameContainer, scopeKey: JSON.stringify(uiPreferencesScope),
    initialViewport,
    data: dashboardData,
  })
  const canvasHandlers = { ...flowHandlers, onNodeDoubleClick, ...particleConnections.handlers }
  const changeNodes: typeof flowHandlers.onNodesChange = changes => {
    const isStarter = (change: typeof changes[number]) => starterIds.includes("id" in change ? change.id : change.item.id)
    const isViewer = (change: typeof changes[number]) => isDashboardDocument("id" in change ? change.id : change.item.id)
    documents.changes(changes.filter(isViewer))
    dashboard.changes(changes.filter(isStarter))
    canvasHandlers.onNodesChange?.(changes.filter(change => !isStarter(change) && !isViewer(change)))
  }
  const groupOutlineNodes = useMemo(() => [...flowNodes, ...dashboard.nodes], [flowNodes, dashboard.nodes])
  const allNodes = useMemo(
    () => [...groupOutlineNodes, ...documents.nodes],
    [groupOutlineNodes, documents.nodes]
  )
  const groupArrangementPositions = useWorkspaceGroupArrangement({
    bridge: arrangement, particles, nodes: allNodes, frame: flowFrameContainer,
    enabled: allowEditing && nodesDraggable && !tutorialActive && !presentationMode,
  })
  const { previewMembers, ...magneticDrag } = useWorkspaceMagneticDrag({
    arrangement,
    flow: particles.flow, frame: flowFrameContainer, nodes: allNodes,
    enabled: allowEditing && nodesDraggable && !tutorialActive && !presentationMode,
    commitInsertion: library.commitInsertion,
    onParticleDragStart: () => { if (particles.expandedId) particles.collapse(false) },
    onNodesChange: changeNodes, onNodeDragStop: (event, node, moved) => {
      const board = moved.filter(item => !isDashboardDocument(item.id))
      if (!isDashboardDocument(node.id)) flowHandlers.onNodeDragStop(event, node, board)
      else if (board.length) flowHandlers.onSelectionDragStop(event, board)
    },
    onSelectionDragStop: (event, moved) => flowHandlers.onSelectionDragStop(event, moved.filter(item => !isDashboardDocument(item.id))),
  })
  const canvasParticles = useProjectedCanvasParticles(magneticDrag.nodes, library.displaced, groupArrangementPositions)
  const canvasMemberIds = useMemo(() => new Set(allNodes.filter(node => projectCanvasParticle(node)).map(node => node.id)), [allNodes])
  const canvasEdges = useMemo(() => {
    return [...flowEdges, ...documents.edges].filter(edge => canvasMemberIds.has(edge.source) && canvasMemberIds.has(edge.target))
  }, [canvasMemberIds, flowEdges, documents.edges])
  const { select } = particles.controls
  const { focus } = dashboard
  const focusDashboard = useCallback((ids: readonly string[]) =>
    select(null, { restoreFocus: false }) && focus(ids), [select, focus])
  const organizationNode = flowNodes.find(node => node.id === "organization-overview" && !node.hidden)
  const focusOrganization = useOrganizationFocus(particles, flowHandlers.onNodesChange, onFocusCard)
  const openDocuments = useCallback(() => onOpenWorkspaceDataDrawer({ tab: "documents" }), [onOpenWorkspaceDataDrawer])

  const particleChat = useRef<AddParticleToChat | null>(null)
  useRegisterAppShellAccountMenuAction(tutorialRestartAccountMenuAction)

  useWorkspaceCanvasSurfaceGestureGuards({ surfaceContainer })

  return (
    <WorkspaceCanvasErrorBoundary>
      <div
        ref={setSurfaceContainer}
        className="workspace-layout-surface group/workspace-canvas-surface relative min-h-[min(820px,calc(100svh-9.5rem))] w-full max-w-full min-w-0 flex-1 overflow-hidden bg-[#F0F0F0] [container:workspace-canvas/inline-size] dark:bg-zinc-800"
        data-layout-animating={props.layoutAnimating ? "true" : undefined}
        data-canvas-ready={canvasReady}
        aria-busy={!canvasReady}
      >
        <WorkspaceSurfaceContext.Provider value={surfaceContainer}>
        <ReactFlowProvider>
        <ResearchBoardDropProvider key={`${workspaceDataDrawerViewerId}:${uiPreferencesScope.orgId}:${guideParams.get("workspace") ?? "default"}`} canvas={flowFrameContainer} placeBudgetTable={placeManagedBudgetTable} placeManagedForm={placeManagedForm} planForms={{ graph: particles.graph, acceptPlacementGraph: particles.controls.acceptPlacementGraph, refresh: particles.controls.refresh, actorId: workspaceDataDrawerViewerId, owner: Boolean(particles.controls.planningAccess?.isOrganizationOwner) }} enabled={allowEditing && !tutorialActive && particles.editable}>
        <ParticleChatDestination.Provider value={particleChat}>
        <WorkspaceObjectiveProvider enabled={!tutorialActive && !presentationMode} particles={particles.controls}
          orgId={uiPreferencesScope.orgId} canvasId={uiPreferencesScope.workspaceCanvasId} viewerId={workspaceDataDrawerViewerId} onOpenDocuments={openDocuments}>
        <WorkspaceCanvasChatContext.Provider value={!tutorialActive && !presentationMode}>
        <WorkspaceParticleCanvasProviders
          canvasId={uiPreferencesScope.workspaceCanvasId ?? "default"} viewerId={workspaceDataDrawerViewerId}
          workspaceId={uiPreferencesScope.orgId}
          scopeKey={JSON.stringify([uiPreferencesScope.viewerId, uiPreferencesScope.orgId, uiPreferencesScope.workspaceCanvasId ?? null])}
          canPlaceParticles={
            allowEditing && !tutorialActive && particles.editable
          }
          onPlaceParticle={library.placeDragged}
          onPreview={library.previewTool}
          container={flowFrameContainer}
          onOpenDataDrawer={onOpenWorkspaceDataDrawer}
        >
          <WorkspaceCardShortcutRail
            items={props.shortcutItems}
            dataAction={
              <WorkspaceParticleDock
                particles={particles.controls}
                focusDashboard={dashboard.nodes.length ? focusDashboard : undefined}
                visibleParticleKey={visibleParticleKey}
                onFocusOrganization={organizationNode ? focusOrganization : undefined}
                organizationSelected={Boolean(organizationNode?.selected)}
                tools={[...dashboard.tools, ...library.tools]}
                tutorialActive={tutorialActive}
                people={props.workspaceDataDrawerPeople}
                placedPersonIds={props.placedWorkspacePersonIds}
                viewerId={workspaceDataDrawerViewerId}
                organizationEditorData={props.workspaceDataDrawerOrganization}
                financeInput={props.workspaceDataDrawerFinance}
                documentsTab={props.workspaceDataDrawerDocuments}
                acceleratorInput={props.workspaceAcceleratorDrawerInput}
                acceleratorRoadmapSections={
                  props.workspaceAcceleratorDrawerRoadmapSections
                }
                acceleratorHasAccess={props.workspaceAcceleratorDrawerHasAccess}
                acceleratorPaywallHref={props.workspaceAcceleratorDrawerPaywallHref}
                request={props.workspaceDataDrawerRequest}
                canEdit={workspaceDataDrawerCanEdit}
                uiPreferencesScope={uiPreferencesScope}
                peopleCanvasActions={peopleCanvasActions}
              />
            }
          />
          <div className="contents" data-workspace-canvas-utilities>
            {props.shortcutItems.length > 0 && <WorkspaceCanvasSurfaceV2MobileShortcutOverlay items={props.shortcutItems} />}
            <WorkspaceCanvasSurfaceV2ViewportControls
              tutorialCalendarButtonCallout={props.tutorialCalendarButtonCallout}
              onTutorialCalendarButtonComplete={props.onTutorialCalendarButtonComplete}
              onZoomOut={props.onZoomOut}
              onZoomIn={props.onZoomIn}
            />
          </div>
          <div
            ref={setFlowFrameContainer}
            data-workspace-canvas-flow-frame="true"
            className="absolute inset-0 z-0 max-w-full min-w-0 overflow-hidden"
          >
              <WorkspaceReactFlowErrorBootstrap onError={props.onError} frame={flowFrameContainer}>
                {(handleReactFlowError) => (
                  <ReactFlow<Node>
                    edges={canvasEdges}
                    nodeTypes={WORKSPACE_CANVAS_V2_NODE_TYPES}
                    edgeTypes={WORKSPACE_CANVAS_V2_EDGE_TYPES}
                    nodesDraggable={nodesDraggable}
                    nodesConnectable={allowEditing && !tutorialActive}
                    nodeDragThreshold={4}
                    connectionRadius={32}
                    connectionLineType={ConnectionLineType.SmoothStep}
                    connectionLineStyle={CONNECTION_LINE_STYLE}
                    elementsSelectable={nodesSelectable}
                    multiSelectionKeyCode={MULTI_SELECTION_KEYS}
                    selectionMode={SelectionMode.Partial}
                    {...selectionGestures}
                    panActivationKeyCode="Space"
                    selectNodesOnDrag={selectNodesOnDrag}
                    {...canvasHandlers}

                    onInit={handleCanvasInit}
                    onMoveStart={props.onMoveStart}
                    onMoveEnd={props.onMoveEnd}
                    {...magneticDrag}
                    onEdgeContextMenu={(event, edge) => isDashboardDocument(edge.id) ? documents.connectionMenu(event, edge) : canvasHandlers.onEdgeContextMenu?.(event, edge)}
                    onEdgeDoubleClick={(event, edge) => isDashboardDocument(edge.id) ? documents.connectionMenu(event, edge) : canvasHandlers.onEdgeDoubleClick?.(event, edge)}
                    onNodeClick={(event, node) => { if (!isDashboardDocument(node.id)) canvasHandlers.onNodeClick?.(event, node) }}
                    onNodeDoubleClick={(event, node) => { if (!isDashboardDocument(node.id)) canvasHandlers.onNodeDoubleClick?.(event, node) }}
                    nodes={canvasParticles}
                    onKeyDownCapture={event => {
                      if (event.target instanceof Element && event.target.closest("[data-dashboard-file-tile],[data-particle-body='dashboardDocument']")) return
                      if (event.altKey && !event.repeat && /^Arrow(Left|Right|Up|Down)$/.test(event.key) &&
                        event.target instanceof HTMLElement && event.target.matches(".react-flow__node") &&
                        event.target.dataset.id && library.keyboardInsert(event.target.dataset.id, event.key)) {
                        event.preventDefault()
                        event.stopPropagation()
                        return
                      }
                      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                        const trigger = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".react-flow__node") : null
                        const node = trigger?.dataset.id ? particles.flow.current?.getNode(trigger.dataset.id) : undefined
                        if (node && trigger) dashboard.context({ clientX: 0, clientY: 0, target: trigger, preventDefault: () => event.preventDefault() },
                          node.selected ? particles.flow.current?.getNodes().filter(item => item.selected) ?? [node] : [node])
                        if (event.defaultPrevented) return
                      }
                      flowHandlers.onKeyDownCapture(event)
                    }}
                    onNodeContextMenu={(event, node) => dashboard.context(event, node.selected
                      ? particles.flow.current?.getNodes().filter(n => n.selected) ?? [node] : [node])}
                    onSelectionContextMenu={(event, selected) => dashboard.context(event, selected)}
                    onDragOver={handleCanvasDragOver}
                    onDrop={handleCanvasDrop}
                    onPaste={library.paste}
                    zoomOnPinch
                    zoomOnScroll
                    zoomOnDoubleClick={false}
                    panOnScroll
                    panOnScrollSpeed={0.8}
                    preventScrolling
                    minZoom={guideStack ? 0.05 : 0.2}
                    maxZoom={1.25}
                    onlyRenderVisibleElements={!particles.layout.measureAll && !documents.hasNote}
                    proOptions={WORKSPACE_CANVAS_V2_PRO_OPTIONS}
                    onError={handleReactFlowError}
                    className="org-flow workspace-flow"
                  >
                    <Background
                      id="workspace-v2-dot-grid"
                      variant={BackgroundVariant.Dots}
                      gap={20}
                      size={1.6}
                      color={
                        presentationMode
                          ? "rgba(148, 163, 184, 0.42)"
                          : "rgba(148, 163, 184, 0.64)"
                      }
                    />
                    {!tutorialActive && !presentationMode && <WorkspaceGroupOutlines sceneNodes={allNodes} editable={allowEditing && nodesDraggable} onDragStop={flowHandlers.onSelectionDragStop} nodes={groupOutlineNodes} onPreviewMembers={previewMembers} select={changeNodes} />}
                    <ParticleGeometryObserver
                      onChange={particles.layout.geometryChanged}
                    />
                  </ReactFlow>
                )}
              </WorkspaceReactFlowErrorBootstrap>
          </div>
          {!canvasReady && <WorkspaceLoadingIndicator />}
          <WorkspaceCanvasEmptyState
            visible={canvasReady && dashboard.nodes.length === 0 && nodes.length === 0 && particles.nodes.length === 0}
            message={props.emptyStateMessage}
          />
          {documents.menu}
          {dashboard.contextMenu}
          {particleConnections.menu}
          {props.edgeContextMenuState ? (
            <WorkspaceCanvasEdgeContextMenu
              state={props.edgeContextMenuState}
              onClose={onCloseEdgeContextMenu}
              onDisconnectEdge={props.onDisconnectEdge}
              onDisconnectFromSource={props.onDisconnectFromSource}
              onDisconnectToTarget={props.onDisconnectToTarget}
              onDisconnectAll={props.onDisconnectAll}
            />
          ) : null}
        </WorkspaceParticleCanvasProviders>
        </WorkspaceCanvasChatContext.Provider>
        </WorkspaceObjectiveProvider>
        </ParticleChatDestination.Provider>
        </ResearchBoardDropProvider>
        </ReactFlowProvider>
        </WorkspaceSurfaceContext.Provider>
      </div>
    </WorkspaceCanvasErrorBoundary>
  )
}
