"use client"

import { placeManagedForm, ResearchBoardDropProvider } from "@/features/workspace-ai/client"
import { placeManagedBudgetTable } from "../../../../_lib/workspace-budget-table-actions"

import { useWorkspaceTutorialRestartAccountMenuAction } from "./use-workspace-tutorial-restart-account-menu-action"
import { useSearchParams } from "next/navigation"
import { useCallback, useMemo, useState, type DragEvent } from "react"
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
import { ObjectivePlanNode, ObjectivePlanViewport, useObjectiveCanvas, guardObjectivePlanInteractions } from "@/features/workspace-objectives/client"
import { WorkspaceCanvasChatContext } from "./workspace-canvas-chat"
import { useWorkCanvas } from "./use-work-canvas"
import { WorkspaceParticleDock } from "./workspace-particle-dock"
import { WorkspaceCanvasSurfaceV2MobileShortcutOverlay } from "./workspace-canvas-surface-v2-mobile-shortcut-overlay"
import {
  hasWorkspaceCanvasPersonDragPayload,
  readWorkspaceCanvasPersonDragPayload,
} from "./workspace-canvas-people-dnd"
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

export function WorkspaceCanvasSurfaceV2View({
  particleSession,
  libraryCardData,
  hiddenToolIds,
  onPlaceWorkspaceTool,
  nodes,
  edges,
  allowEditing,
  peopleCanvasInteractionEnabled,
  workspaceDataDrawerCanEdit,
  nodesDraggable,
  tutorialActive,
  layoutAnimating,
  presentationMode,
  workspaceDataDrawerPeople,
  placedWorkspacePersonIds,
  workspaceDataDrawerViewerId,
  workspaceDataDrawerOrganization,
  workspaceDataDrawerFinance,
  workspaceDataDrawerDocuments,
  workspaceAcceleratorDrawerInput,
  workspaceAcceleratorDrawerRoadmapSections,
  workspaceAcceleratorDrawerHasAccess,
  workspaceAcceleratorDrawerPaywallHref,
  workspaceDataDrawerRequest,
  uiPreferencesScope,
  edgeContextMenuState,
  shortcutItems,
  tutorialCalendarButtonCallout,
  emptyStateMessage,
  showTutorialRestart,
  onNodesChange,
  onNodeClick,
  onNodeDoubleClick,
  onKeyDownCapture,
  onNodeDragStop,
  onSelectionDragStop,
  onMoveStart,
  onMoveEnd,
  onConnect,
  isValidConnection,
  onEdgeDoubleClick,
  onEdgeContextMenu,
  onError,
  onInit,
  onTutorialRestart,
  onTutorialCalendarButtonComplete,
  onZoomIn,
  onZoomOut,
  onWorkspacePersonDropToCanvas,
  onAddWorkspacePeopleToCanvas,
  onRemoveWorkspacePersonFromCanvas,
  onOpenWorkspaceDataDrawer,
  onCloseEdgeContextMenu,
  onDisconnectEdge,
  onDisconnectFromSource,
  onDisconnectToTarget,
  onDisconnectAll,
}: WorkspaceCanvasSurfaceV2ViewProps) {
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
  const library = useWorkspaceParticleLibrary({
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

  const [surfaceContainer, setSurfaceContainer] =
    useState<HTMLDivElement | null>(null)
  const [flowFrameContainer, setFlowFrameContainer] =
    useState<HTMLDivElement | null>(null)
  const nodeTypes = useMemo(() => ({ ...WORKSPACE_CANVAS_V2_NODE_TYPES, objectivePlanStep: ObjectivePlanNode }), [])
  const edgeTypes = useMemo(() => WORKSPACE_CANVAS_V2_EDGE_TYPES, [])
  const selectionGestures = resolveWorkspaceCanvasSelection(tutorialActive)
  const nodesSelectable = !tutorialActive
  const selectNodesOnDrag = !tutorialActive && (allowEditing || peopleCanvasInteractionEnabled)
  const tutorialRestartAccountMenuAction =
    useWorkspaceTutorialRestartAccountMenuAction({
      showTutorialRestart,
      onTutorialRestart,
    })
  const handleCanvasDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (library.dragOver(event)) return
      if (!hasWorkspaceCanvasPersonDragPayload(event.dataTransfer)) return
      if (!peopleCanvasInteractionEnabled) return

      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
    },
    [peopleCanvasInteractionEnabled, library]
  )
  const handleCanvasDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (library.drop(event)) return
      const personIds = readWorkspaceCanvasPersonDragPayload(event.dataTransfer)
      if (personIds.length === 0) return

      event.preventDefault()
      event.stopPropagation()
      if (personIds.length === 1) {
        const personId = personIds[0]
        if (!personId) return

        onWorkspacePersonDropToCanvas({
          personId,
          clientX: event.clientX,
          clientY: event.clientY,
        })
        return
      }

      onAddWorkspacePeopleToCanvas({
        intent: "drop",
        personIds,
        clientX: event.clientX,
        clientY: event.clientY,
      })
    },
    [onAddWorkspacePeopleToCanvas, onWorkspacePersonDropToCanvas, library]
  )
  const handleAddWorkspacePeopleToCanvas = useCallback(
    (personIds: string[]) => {
      if (
        !peopleCanvasInteractionEnabled ||
        !flowFrameContainer ||
        personIds.length === 0
      ) {
        return 0
      }

      const frameRect = flowFrameContainer.getBoundingClientRect()
      return onAddWorkspacePeopleToCanvas({
        personIds,
        clientX: frameRect.left + frameRect.width / 2,
        clientY: frameRect.top + frameRect.height / 2,
      })
    },
    [
      flowFrameContainer,
      onAddWorkspacePeopleToCanvas,
      peopleCanvasInteractionEnabled,
    ]
  )

  const peopleCanvasActions = useMemo(
    () => ({
      add: handleAddWorkspacePeopleToCanvas,
      remove: onRemoveWorkspacePersonFromCanvas,
    }),
    [handleAddWorkspacePeopleToCanvas, onRemoveWorkspacePersonFromCanvas]
  )
  const objectiveCanvas = useObjectiveCanvas(`${workspaceDataDrawerViewerId}:${uiPreferencesScope.orgId}`, !tutorialActive && !presentationMode, [...library.nodes, ...particles.nodes])
  const workScope = JSON.stringify([workspaceDataDrawerViewerId, uiPreferencesScope.orgId, uiPreferencesScope.workspaceCanvasId])
  const { workNodes, workView, onWorkView, dragHandlers } = useWorkCanvas(workScope, particles, library, !tutorialActive && !presentationMode, flowFrameContainer)
  const flowNodes = useMemo(
    () => [...library.nodes, ...workNodes, ...objectiveCanvas.nodes],
    [library.nodes, workNodes, objectiveCanvas.nodes]
  )
  const flowEdges = useMemo(
    () => [...edges, ...particles.edges, ...objectiveCanvas.edges].map(edge => ({ ...edge, ariaLabel: edge.ariaLabel ?? (typeof edge.label === "string" ? edge.label : undefined), label: undefined })),
    [edges, particles.edges, objectiveCanvas.edges]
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
  const openDocuments = useCallback(() => onOpenWorkspaceDataDrawer({ tab: "documents" }), [onOpenWorkspaceDataDrawer])

  useRegisterAppShellAccountMenuAction(tutorialRestartAccountMenuAction)

  useWorkspaceCanvasSurfaceGestureGuards({ surfaceContainer })

  const viewportControls = useMemo(() => (
    <WorkspaceCanvasSurfaceV2ViewportControls
      tutorialCalendarButtonCallout={tutorialCalendarButtonCallout}
      onTutorialCalendarButtonComplete={onTutorialCalendarButtonComplete}
      onZoomOut={onZoomOut}
      onZoomIn={onZoomIn}
      inTopRail={!tutorialActive}
    />
  ), [onTutorialCalendarButtonComplete, onZoomIn, onZoomOut, tutorialActive, tutorialCalendarButtonCallout])

  return (
    <WorkspaceCanvasErrorBoundary>
      <div
        ref={setSurfaceContainer}
        className="workspace-layout-surface group/workspace-canvas-surface relative min-h-[min(820px,calc(100svh-9.5rem))] w-full max-w-full min-w-0 flex-1 overflow-hidden bg-[#F0F0F0] [container:workspace-canvas/inline-size] dark:bg-zinc-800"
        data-layout-animating={layoutAnimating ? "true" : undefined}
        data-canvas-ready={canvasReady}
        aria-busy={!canvasReady}
      >
        <ReactFlowProvider>
        <ResearchBoardDropProvider key={`${workspaceDataDrawerViewerId}:${uiPreferencesScope.orgId}:${guideParams.get("workspace") ?? "default"}`} canvas={flowFrameContainer} placeBudgetTable={placeManagedBudgetTable} placeManagedForm={placeManagedForm} planForms={{ graph: particles.graph, acceptPlacementGraph: particles.controls.acceptPlacementGraph, refresh: particles.controls.refresh, actorId: workspaceDataDrawerViewerId, owner: Boolean(particles.controls.planningAccess?.isOrganizationOwner) }} enabled={allowEditing && !tutorialActive && particles.editable}>
        <WorkspaceCanvasChatContext.Provider value={!tutorialActive && !presentationMode}>
        <WorkspaceParticleCanvasProviders
          canvasId={uiPreferencesScope.workspaceCanvasId ?? "default"}
          workspaceId={uiPreferencesScope.orgId}
          scopeKey={JSON.stringify([uiPreferencesScope.viewerId, uiPreferencesScope.orgId, uiPreferencesScope.workspaceCanvasId ?? null])}
          canPlaceParticles={
            allowEditing && !tutorialActive && particles.editable
          }
          onPlaceParticle={library.placeDragged}
          container={flowFrameContainer}
          onOpenDataDrawer={onOpenWorkspaceDataDrawer}
        >
          <WorkspaceCardShortcutRail
            items={shortcutItems}
            dataAction={
              <WorkspaceParticleDock
                workView={workView} onWorkView={onWorkView}
                onOpenDocuments={openDocuments}
                particles={particles.controls}
                tools={library.tools}
                tutorialActive={tutorialActive}
                topRailZoom={tutorialActive ? undefined : viewportControls}
                people={workspaceDataDrawerPeople}
                placedPersonIds={placedWorkspacePersonIds}
                viewerId={workspaceDataDrawerViewerId}
                organizationEditorData={workspaceDataDrawerOrganization}
                financeInput={workspaceDataDrawerFinance}
                documentsTab={workspaceDataDrawerDocuments}
                acceleratorInput={workspaceAcceleratorDrawerInput}
                acceleratorRoadmapSections={
                  workspaceAcceleratorDrawerRoadmapSections
                }
                acceleratorHasAccess={workspaceAcceleratorDrawerHasAccess}
                acceleratorPaywallHref={workspaceAcceleratorDrawerPaywallHref}
                request={workspaceDataDrawerRequest}
                canEdit={workspaceDataDrawerCanEdit}
                uiPreferencesScope={uiPreferencesScope}
                peopleCanvasActions={peopleCanvasActions}
              />
            }
          />
          {tutorialActive ? viewportControls : null}
          <div
            ref={setFlowFrameContainer}
            data-workspace-canvas-flow-frame="true"
            className="absolute inset-0 z-0 max-w-full min-w-0 overflow-hidden"
          >
              <WorkspaceReactFlowErrorBootstrap onError={onError} frame={flowFrameContainer}>
                {(handleReactFlowError) => (
                  <ReactFlow<Node>
                    nodes={flowNodes}
                    edges={flowEdges}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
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
                    {...flowHandlers}

                    onInit={handleCanvasInit}
                    onMoveStart={onMoveStart}
                    onMoveEnd={onMoveEnd}
                    {...guardObjectivePlanInteractions({ ...flowHandlers, onNodeDoubleClick, ...particleConnections.handlers })}
                    {...dragHandlers(flowHandlers)}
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
                    onlyRenderVisibleElements={!particles.layout.measureAll}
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
                    <ObjectivePlanViewport focusKey={objectiveCanvas.focusKey} />
                    <ParticleGeometryObserver
                      onChange={particles.layout.geometryChanged}
                    />
                  </ReactFlow>
                )}
              </WorkspaceReactFlowErrorBootstrap>
          </div>
          {!canvasReady && <WorkspaceLoadingIndicator />}
          <WorkspaceCanvasEmptyState
            visible={canvasReady && nodes.length === 0 && particles.nodes.length === 0 && objectiveCanvas.nodes.length === 0}
            message={emptyStateMessage}
          />
          {particleConnections.menu}
          {edgeContextMenuState ? (
            <WorkspaceCanvasEdgeContextMenu
              state={edgeContextMenuState}
              onClose={onCloseEdgeContextMenu}
              onDisconnectEdge={onDisconnectEdge}
              onDisconnectFromSource={onDisconnectFromSource}
              onDisconnectToTarget={onDisconnectToTarget}
              onDisconnectAll={onDisconnectAll}
            />
          ) : null}
          {shortcutItems.length > 0 ? (
            <WorkspaceCanvasSurfaceV2MobileShortcutOverlay
              items={shortcutItems}
            />
          ) : null}
        </WorkspaceParticleCanvasProviders>
        </WorkspaceCanvasChatContext.Provider>
        </ResearchBoardDropProvider>
        </ReactFlowProvider>
      </div>
    </WorkspaceCanvasErrorBoundary>
  )
}
