"use client"

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { type ReactFlowInstance } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { useWorkspaceCanvasSurfaceTutorialState } from "./use-workspace-canvas-surface-tutorial-state"
import { useWorkspaceAcceleratorDrawer } from "./use-workspace-accelerator-drawer"
import { DashboardContext } from "./workspace-dashboard-context"
import { useWorkspaceOntologyActionRequest } from "./use-workspace-ontology-action-request"
import type { WorkspaceCanvasSurfaceV2Props } from "./workspace-canvas-surface-v2-types"
import { WorkspaceCanvasSurfaceV2View } from "./workspace-canvas-surface-v2-view"
import {
  WORKSPACE_CANVAS_V2_VAULT_MODE,
  type WorkspaceCanvasV2CardId,
} from "./workspace-canvas-surface-v2-helpers"
import * as Runtime from "./workspace-canvas-surface-v2-runtime"
import { useParticleSession, type ResearchTransport } from "@/features/workspace-particles/client"
import {
  applyWorkspaceParticleBatchAction,
  loadWorkspaceParticleGraphAction,
} from "../../../../_lib/workspace-particle-actions"

import { applyWorkspaceResearchAction } from "../../../../_lib/workspace-research-actions"

const WORKSPACE_LIVE_CANVAS_ONTOLOGY_ENABLED = false

// Reset the whole session boundary on organization/account changes. A retained
// canvas must never carry history, pending mutations or selection to another org.
export function WorkspaceCanvasSurfaceV2(props: WorkspaceCanvasSurfaceV2Props) {
  return <WorkspaceCanvasSurfaceV2Session key={`${props.seed.orgId}:${props.seed.viewerId}:${props.boardState.workspaceCanvasId ?? "default"}`} {...props} />
}
// eslint-disable-next-line max-lines-per-function
function WorkspaceCanvasSurfaceV2Session({
  boardState,
  setupGuideActive,
  allowEditing,
  workspaceDataDrawerCanEdit,
  presentationMode,
  seed,
  organizationEditorData,
  financeInput,
  layoutFitRequestKey,
  acceleratorFocusRequestKey,
  tutorialRestartRequestKey,
  onInitialOnboardingSubmit,
  focusCardRequest,
  tutorialCompletionExitRequest,
  journeyGuideState,
  onSizeChange,
  onCommunicationsChange,
  onTrackerChange,
  onAcceleratorStateChange,
  onOpenAcceleratorStepNode,
  onCloseAcceleratorStepNode,
  onTutorialPrevious,
  onTutorialNext,
  onTutorialRestart,
  onTutorialShortcutOpened,
  onFocusCard,
  onPersistNodePosition,
  onConnectCards,
  onDisconnectConnection,
  onDisconnectAllConnections,
  onPlaceWorkspaceTool,
  onToggleCardVisibility,
  onTutorialCompletionExitHandled,
}: WorkspaceCanvasSurfaceV2Props) {
  const flowInstanceRef = useRef<ReactFlowInstance | null>(null)
  const [isFlowReady, setIsFlowReady] = useState(false)
  const [vaultViewMode, setVaultViewMode] = useState(
    WORKSPACE_CANVAS_V2_VAULT_MODE
  )
  const {
    request: ontologyActionRequest,
    openAction: handleOpenOntologyAction,
  } = useWorkspaceOntologyActionRequest(onFocusCard)
  const acceleratorDrawer = useWorkspaceAcceleratorDrawer({
    boardState,
    seed,
    organizationEditorData,
    onAcceleratorStateChange,
    onInitialOnboardingSubmit,
  })
  const orgNodePositionFromBoard = useMemo(
    () => Runtime.resolveWorkspaceCanvasOrgNodePosition(boardState.nodes),
    [boardState.nodes]
  )
  const tutorialActiveFromBoard = boardState.onboardingFlow.active
  const params = useSearchParams()
  const dashboardOwnsStartup = !presentationMode && !tutorialActiveFromBoard &&
    !["guide", "particle", "focus", "drawer", "objective"].some(key => params.has(key))
  const { onBoardPlacements } = useContext(DashboardContext)
  const particleSession = useParticleSession({
    onBoardPlacements,
    workspaceId: seed.orgId,
    stored: boardState.particleGraph,
    refreshOnMount: true,
    canEdit: allowEditing && !tutorialActiveFromBoard,
    transport: useCallback((batch) => applyWorkspaceParticleBatchAction(batch, boardState.workspaceCanvasId), [boardState.workspaceCanvasId]),
    researchTransport: useCallback<ResearchTransport>((input) => applyWorkspaceResearchAction(input, boardState.workspaceCanvasId), [boardState.workspaceCanvasId]),
    load: useCallback(() => loadWorkspaceParticleGraphAction(boardState.workspaceCanvasId), [boardState.workspaceCanvasId]),
  })
  const {
    handleCanvasMoveEnd,
    initialViewport,
    suppressInitialFit,
    uiPreferencesScope,
    viewportZoom,
  } = Runtime.useWorkspaceCanvasViewportPreferences({
    restoreOnMount: !dashboardOwnsStartup,
    flowInstanceRef,
    isFlowReady,
    orgId: seed.orgId,
    workspaceCanvasId: boardState.workspaceCanvasId,
    tutorialActive: tutorialActiveFromBoard,
    viewerId: seed.viewerId,
  })
  const {
    allowPeopleCanvasInteraction,
    workspaceDataDrawerPeople,
    workspacePersonById,
    workspacePersonPlacements,
    placedWorkspacePersonIds,
    personRelationshipEdges,
    workspacePersonFitRequest,
    clearWorkspacePersonFitRequest,
    handleRemoveWorkspacePersonPlacement,
    handleWorkspacePersonDropToCanvas,
    handleAddWorkspacePeopleToCanvas,
    handleWorkspacePersonNodeDragStop,
    handleWorkspacePersonNodesDragStop,
  } = Runtime.useWorkspaceCanvasSurfacePeopleState({
    particleSession,
    allowEditing,
    flowInstanceRef,
    organizationEditorData,
    presentationMode,
    tutorialActive: tutorialActiveFromBoard,
    uiPreferencesScope,
    workspaceDataDrawerCanEdit,
  })
  const {
    acceleratorWorkspaceNodeId,
    boardNodeLookup,
    initialPositionLookupRef,
  } = Runtime.useWorkspaceCanvasSurfaceNodeLookups({
    boardNodes: boardState.nodes,
    orgNodePositionFromBoard,
  })
  const acceleratorStepNodeVisible = boardState.acceleratorUi?.stepOpen === true
  const {
    acceleratorRuntimeSnapshot,
    acceleratorTutorialCallout,
    acceleratorTutorialInteractionPolicy,
    handleAcceleratorRuntimeActionsChange,
    handleAcceleratorRuntimeChange,
    handleAcceleratorTutorialActionComplete,
    handleHideStepNode,
    handleOpenStepNode,
  } = Runtime.useWorkspaceCanvasSurfaceAcceleratorState({
    boardState,
    tutorialActive: tutorialActiveFromBoard,
    onOpenAcceleratorStepNode,
    onCloseAcceleratorStepNode,
    onTutorialNext,
    onTutorialShortcutOpened,
  })
  const tutorial = useWorkspaceCanvasSurfaceTutorialState({
    boardState,
    onPrevious: onTutorialPrevious,
    onNext: onTutorialNext,
    acceleratorModuleViewerOpen:
      acceleratorRuntimeSnapshot?.isModuleViewerOpen === true,
  })
  const visibleCardIds = Runtime.useWorkspaceCanvasVisibleCardIds({
    tutorialActive: tutorial.scene.tutorialActive,
    hiddenCardIds: boardState.hiddenCardIds,
    tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
    openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
  })
  const readinessMap = Runtime.useWorkspaceCardReadinessMap({
    seed,
    boardState,
  })
  const ontology = Runtime.useWorkspaceCanvasOntology({
    boardState,
    seed,
    organizationEditorData,
    visibleCardIds,
    personPlacements: workspacePersonPlacements,
    cardMeasuredHeights: tutorial.measurements.tutorialCardMeasuredHeights,
    enabled: WORKSPACE_LIVE_CANVAS_ONTOLOGY_ENABLED && !tutorialActiveFromBoard,
    zoom: viewportZoom,
    onFocusRoot: onFocusCard,
    onOpenAction: handleOpenOntologyAction,
    onOpenDataDrawer: acceleratorDrawer.onOpenWorkspaceDataDrawer,
  })
  const shortcutItems = Runtime.useWorkspaceTutorialAwareShortcutItems({
    boardState,
    visibleCardIds,
    tutorialActive: tutorial.scene.tutorialActive,
    tutorialSelectedCardId: tutorial.scene.tutorialSelectedCardId,
    focusCardRequest,
    onToggleCardVisibility,
    onFocusCard,
    onTutorialShortcutOpened,
  })
  const { tutorialCallout, handleTutorialActionComplete, handleOpenCard } =
    Runtime.useWorkspaceTutorialActionHandlers({
      tutorialActive: tutorial.scene.tutorialActive,
      tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
      openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
      hiddenCardIds: boardState.hiddenCardIds,
      onTutorialNext,
      onTutorialShortcutOpened,
      onConnectCards,
      onToggleCardVisibility,
      onFocusCard,
    })
  const {
    showTutorialRestart,
    tutorialCalendarButtonCallout,
    onTutorialCalendarButtonComplete,
    organizationMapButtonCallout,
    onOrganizationMapButtonTutorialComplete,
  } = Runtime.resolveWorkspaceCanvasTutorialSurfaceProps({
    allowEditing,
    isPlatformAdmin: seed.isPlatformAdmin,
    presentationMode,
    tutorialCallout,
    onTutorialComplete: handleTutorialActionComplete,
  })
  const cardDataLookup = Runtime.useWorkspaceCanvasSurfaceCardDataLookup({
    useCanvasPresets: !setupGuideActive && params.get("guide") !== "1" && !presentationMode && !tutorial.scene.tutorialActive,
    boardState,
    allowEditing,
    presentationMode,
    seed,
    organizationEditorData,
    onSizeChange,
    onCommunicationsChange,
    onTrackerChange,
    onAcceleratorStateChange,
    onInitialOnboardingSubmit,
    vaultViewMode,
    onVaultViewModeChange: setVaultViewMode,
    acceleratorStepNodeVisible,
    onOpenAcceleratorStepNode: handleOpenStepNode,
    onHideAcceleratorStepNode: handleHideStepNode,
    onAcceleratorRuntimeChange: handleAcceleratorRuntimeChange,
    onAcceleratorRuntimeActionsChange: handleAcceleratorRuntimeActionsChange,
    acceleratorRuntimeSnapshot,
    acceleratorTutorialCallout,
    acceleratorTutorialInteractionPolicy,
    onAcceleratorTutorialActionComplete:
      handleAcceleratorTutorialActionComplete,
    journeyGuideState,
    onFocusCard,
    onOpenCard: handleOpenCard,
    onCardMeasuredHeightChange: tutorial.measurements.handleCardMeasuredHeightChange,
    organizationShortcutItems: shortcutItems,
    organizationMapButtonCallout,
    onOrganizationMapButtonTutorialComplete,
    tutorialActive: tutorial.scene.tutorialActive,
    tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
    ontologyRootControls: undefined,
    ontologyActionRequest,
  })
  const {
    tutorialNodeData: tutorialNodeWithPresentation,
    tutorialSuppressedNodeIds,
    tutorialDockTargets,
    tutorialDraggableCardIds,
    tutorialSceneNodeIds: resolvedTutorialSceneNodeIds,
    tutorialSceneCameraViewport: resolvedTutorialSceneCameraViewport,
  } = Runtime.useWorkspaceTutorialNodeState({
    tutorialActive: tutorial.scene.tutorialActive,
    tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
    tutorialSceneSignature: tutorial.scene.tutorialSceneSignature,
    openedStepIds: boardState.onboardingFlow.openedTutorialStepIds,
    cardDataLookup,
    tutorialNodeData: tutorial.scene.tutorialNodeData,
    tutorialBreakpoint: tutorial.scene.tutorialSceneBreakpoint,
    tutorialSceneCardPositionOverrides: tutorial.scene.tutorialSceneCardPositionOverrides,
    tutorialScenePrimaryCardId: tutorial.scene.tutorialScenePrimaryCardId,
    tutorialSceneGuideGap: tutorial.scene.tutorialSceneGuideGap,
    tutorialSceneNodeIds: tutorial.scene.tutorialSceneNodeIds,
    tutorialSceneCameraViewport: tutorial.scene.tutorialSceneCameraViewport,
    cardMeasuredHeights: tutorial.measurements.tutorialCardMeasuredHeights,
    tutorialShellMeasuredHeight: tutorial.measurements.tutorialShellMeasuredHeight,
    tutorialPresentationMaskLayout: tutorial.scene.tutorialPresentationMaskLayout,
    acceleratorRuntimeSnapshot,
    onTutorialShellMeasuredHeightChange:
      tutorial.measurements.handleCurrentTutorialShellMeasuredHeightChange,
  })
  const { resolvedTutorialCardPositionOverrides, setTutorialUndockedCardIds } =
    Runtime.useWorkspaceTutorialDockingState({
      tutorialActive: tutorial.scene.tutorialActive,
      tutorialSceneSignature: tutorial.scene.tutorialSceneSignature,
      tutorialCardPositionOverrides: tutorial.positions.tutorialCardPositionOverrides,
      tutorialSceneCardPositionOverrides: tutorial.scene.tutorialSceneCardPositionOverrides,
      tutorialDockTargets,
    })
  const visibleCardIdSet = Runtime.useVisibleWorkspaceCanvasCardIdSet({
    tutorialSuppressedNodeIds,
    visibleCardIds,
  })
  const { onNodesChange, renderNodes, tutorialSceneFitRequest } =
    Runtime.useWorkspaceCanvasRenderState({
      visibleCardIds,
      boardNodeLookup,
      initialPositionLookupRef,
      cardDataLookup,
      allowEditing,
      allowPeopleCanvasInteraction,
      tutorialActive: tutorial.scene.tutorialActive,
      tutorialNodeData: tutorialNodeWithPresentation,
      workspacePersonPlacements,
      workspacePersonById,
      onRemoveWorkspacePerson: handleRemoveWorkspacePersonPlacement,
      tutorialSceneCardPositionOverrides: resolvedTutorialCardPositionOverrides,
      tutorialDraggableCardIds,
      orgNodePositionFromBoard,
      tutorialSceneNodeIds: resolvedTutorialSceneNodeIds,
      tutorialSceneSignature: tutorial.scene.tutorialSceneSignature,
      tutorialSceneCameraViewport: resolvedTutorialSceneCameraViewport,
      tutorialSceneRequestSeed: tutorialRestartRequestKey,
    })
  Runtime.useWorkspaceCanvasPersonFitRequest({
    flowInstanceRef,
    isFlowReady,
    renderNodes,
    fitRequest: workspacePersonFitRequest,
    onFitRequestHandled: clearWorkspacePersonFitRequest,
  })
  const handleNodeDragStop = Runtime.useWorkspaceCanvasNodeDragStop({
    allowEditing,
    tutorialActive: tutorial.scene.tutorialActive,
    boardNodeLookup,
    onPersistNodePosition,
    setTutorialCardPositionOverrides: tutorial.positions.setTutorialCardPositionOverrides,
    setTutorialUndockedCardIds,
    tutorialDockTargets,
  })
  const { handleCanvasNodeDragStop, handleCanvasSelectionDragStop } =
    Runtime.useWorkspaceCanvasSurfaceDragHandlers({
      handleNodeDragStop,
      handleWorkspacePersonNodeDragStop,
      handleWorkspacePersonNodesDragStop,
    })
  const ontologyInteractions = Runtime.useWorkspaceCanvasOntologyInteractions({
    ontology,
    tutorialActive: tutorial.scene.tutorialActive,
    renderNodes,
    onNodesChange,
    onNodeDragStop: handleCanvasNodeDragStop,
    onSelectionDragStop: handleCanvasSelectionDragStop,
    flowInstanceRef,
    isFlowReady,
  })
  const flowState = Runtime.useWorkspaceCanvasSurfaceFlowState({
    acceleratorFocusRequestKey,
    acceleratorStepNodeActive: false,
    acceleratorWorkspaceNodeId,
    allowEditing,
    autoLayoutMode: boardState.autoLayoutMode,
    connections: boardState.connections,
    flowInstanceRef,
    focusCardRequest,
    isFlowReady,
    layoutFitRequestKey,
    nodeRelationshipEdges: personRelationshipEdges,
    ontologyEdges: WORKSPACE_LIVE_CANVAS_ONTOLOGY_ENABLED ? ontology.edges : [],
    onConnectCards,
    onDisconnectAllConnections,
    onDisconnectConnection,
    onTutorialCompletionExitHandled,
    presentationMode,
    readinessMap,
    renderNodes: ontologyInteractions.nodes,
    setIsFlowReady,
    suppressInitialFit: suppressInitialFit || (!tutorial.scene.tutorialActive && !presentationMode),
    tutorialActive: tutorial.scene.tutorialActive,
    tutorialCompletionExitRequest,
    tutorialEdgeTargetId: tutorial.scene.tutorialEdgeTargetId,
    tutorialSceneFitRequest,
    visibleCardIdSet,
    visibleNodeIds: ontologyInteractions.visibleNodeIds,
  })
  const viewProps = {
    initialViewport: dashboardOwnsStartup ? initialViewport : undefined,
    particleSession,
    libraryCardData: cardDataLookup,
    hiddenToolIds: boardState.hiddenCardIds,
    onPlaceWorkspaceTool,
    nodes: ontologyInteractions.nodes,
    onFocusCard,
    edges: flowState.renderEdges,
    allowEditing,
    peopleCanvasInteractionEnabled: allowPeopleCanvasInteraction,
    workspaceDataDrawerCanEdit,
    nodesDraggable:
      allowEditing || allowPeopleCanvasInteraction || tutorial.scene.tutorialActive,
    tutorialActive: tutorial.scene.tutorialActive,
    layoutAnimating: tutorial.scene.tutorialLayoutAnimating || ontology.layoutAnimating,
    presentationMode,
    workspaceDataDrawerPeople,
    placedWorkspacePersonIds,
    workspaceDataDrawerViewerId: seed.viewerId,
    workspaceDataDrawerOrganization: organizationEditorData,
    workspaceDataDrawerFinance: financeInput,
    workspaceDataDrawerDocuments: organizationEditorData.documentsTab,
    ...acceleratorDrawer,
    uiPreferencesScope,
    edgeContextMenuState: flowState.edgeContextMenuState,
    shortcutItems,
    tutorialCalendarButtonCallout,
    emptyStateMessage: tutorial.scene.emptyStateMessage,
    showTutorialRestart,
    onNodesChange: ontologyInteractions.onNodesChange,
    onNodeClick: ontologyInteractions.onNodeClick,
    onNodeDoubleClick: flowState.handleNodeDoubleClick,
    onKeyDownCapture: ontologyInteractions.onKeyDownCapture,
    onNodeDragStop: ontologyInteractions.onNodeDragStop,
    onSelectionDragStop: ontologyInteractions.onSelectionDragStop,
    onMoveStart: ontologyInteractions.onMoveStart,
    onMoveEnd: handleCanvasMoveEnd,
    onConnect: flowState.handleConnect,
    isValidConnection: flowState.handleIsValidConnection,
    onEdgeDoubleClick: flowState.handleEdgeDoubleClick,
    onEdgeContextMenu: flowState.handleEdgeContextMenu,
    onError: Runtime.handleWorkspaceReactFlowError,
    onInit: flowState.handleFlowInit,
    onTutorialRestart,
    onTutorialCalendarButtonComplete,
    onZoomIn: flowState.handleZoomIn,
    onZoomOut: flowState.handleZoomOut,
    onWorkspacePersonDropToCanvas: handleWorkspacePersonDropToCanvas,
    onAddWorkspacePeopleToCanvas: handleAddWorkspacePeopleToCanvas,
    onRemoveWorkspacePersonFromCanvas: handleRemoveWorkspacePersonPlacement,
    onCloseEdgeContextMenu: flowState.closeEdgeContextMenu,
    onDisconnectEdge: flowState.handleContextDisconnectEdge,
    onDisconnectFromSource: flowState.handleContextDisconnectFromSource,
    onDisconnectToTarget: flowState.handleContextDisconnectToTarget,
    onDisconnectAll: flowState.handleContextDisconnectAll,
  }
  return <WorkspaceCanvasSurfaceV2View key={seed.orgId} {...viewProps} />
}
