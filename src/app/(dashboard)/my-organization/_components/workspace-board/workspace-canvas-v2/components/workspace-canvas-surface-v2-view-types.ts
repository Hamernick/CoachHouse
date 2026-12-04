import type { WorkspaceSelectionDragHandler } from "@/lib/workspace-canvas/drag-events"
import type { WorkspaceBoardNodeData } from "../../workspace-board-node-types"
import type { WorkspaceToolId, ParticleSession } from "@/features/workspace-particles/client"
import type { PlaceWorkspaceTool } from "../../workspace-board-tool-placement"
import type { KeyboardEventHandler } from "react"
import type {
  OnNodeDrag,
  NodeMouseHandler,
  OnMoveEnd,
  OnMoveStart,
  OnNodesChange,
  ReactFlowInstance,
  Viewport,
} from "@xyflow/react"

import type { DocumentsTabData } from "@/components/organization/org-profile-card/tabs/documents-tab/data"
import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"
import type { WorkspaceReactFlowErrorHandler } from "@/components/workspace/workspace-reactflow-error-bootstrap"
import type { WorkspaceAcceleratorCardInput } from "@/features/workspace-accelerator-card"
import type { WorkspaceFinanceInput } from "@/features/workspace-finance"
import type { RoadmapSection } from "@/lib/roadmap"
import type { WorkspaceBoardUiPreferenceScope } from "../../workspace-board-ui-preferences"
import type { WorkspaceOrganizationEditorData } from "../../workspace-board-types"
import type { WorkspaceCardShortcutItemModel } from "../shortcuts/workspace-card-shortcut-model"
import type { useWorkspaceCanvasConnectionsController } from "../runtime/workspace-canvas-connections-controller"
import type { WorkspaceDataDrawerRequest } from "./workspace-canvas-overlay-drawer-tabs"
import type {
  WorkspaceCanvasPeopleAddRequest,
  WorkspaceCanvasPersonDropRequest,
} from "./workspace-canvas-people-dnd"
import type { WorkspaceCanvasNode } from "./workspace-canvas-surface-v2-helpers"

export type WorkspaceCanvasSurfaceV2ViewProps = {
  initialViewport?: Viewport | null
  particleSession: ParticleSession
  libraryCardData: Record<WorkspaceToolId, WorkspaceBoardNodeData>
  hiddenToolIds: readonly string[]
  onPlaceWorkspaceTool: PlaceWorkspaceTool
  onFocusCard: (cardId: "organization-overview") => void
  nodes: WorkspaceCanvasNode[]
  edges: ReturnType<typeof useWorkspaceCanvasConnectionsController>["edges"]
  allowEditing: boolean
  peopleCanvasInteractionEnabled: boolean
  workspaceDataDrawerCanEdit: boolean
  nodesDraggable: boolean
  tutorialActive: boolean
  layoutAnimating: boolean
  presentationMode: boolean
  workspaceDataDrawerPeople: OrgPersonWithImage[]
  placedWorkspacePersonIds: ReadonlySet<string>
  workspaceDataDrawerViewerId: string
  workspaceDataDrawerOrganization: WorkspaceOrganizationEditorData
  workspaceDataDrawerFinance: WorkspaceFinanceInput
  workspaceDataDrawerDocuments: DocumentsTabData
  workspaceAcceleratorDrawerInput: WorkspaceAcceleratorCardInput
  workspaceAcceleratorDrawerRoadmapSections: RoadmapSection[]
  workspaceAcceleratorDrawerHasAccess: boolean
  workspaceAcceleratorDrawerPaywallHref: string
  workspaceDataDrawerRequest: WorkspaceDataDrawerRequest | null
  uiPreferencesScope: WorkspaceBoardUiPreferenceScope
  edgeContextMenuState: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["edgeContextMenuState"]
  shortcutItems: WorkspaceCardShortcutItemModel[]
  tutorialCalendarButtonCallout?: { title: string; instruction: string } | null
  emptyStateMessage?: string | null
  showTutorialRestart: boolean
  onNodesChange: OnNodesChange
  onNodeClick: NodeMouseHandler
  onNodeDoubleClick: NodeMouseHandler
  onKeyDownCapture: KeyboardEventHandler<HTMLDivElement>
  onNodeDragStop: OnNodeDrag
  onSelectionDragStop: WorkspaceSelectionDragHandler
  onMoveStart: OnMoveStart
  onMoveEnd: OnMoveEnd
  onConnect: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleConnect"]
  isValidConnection: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleIsValidConnection"]
  onEdgeDoubleClick: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleEdgeDoubleClick"]
  onEdgeContextMenu: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleEdgeContextMenu"]
  onError: WorkspaceReactFlowErrorHandler
  onInit: (instance: ReactFlowInstance) => void
  onTutorialRestart: () => void
  onTutorialCalendarButtonComplete?: (() => void) | undefined
  onZoomIn: () => void
  onZoomOut: () => void
  onWorkspacePersonDropToCanvas: (
    request: WorkspaceCanvasPersonDropRequest
  ) => boolean
  onAddWorkspacePeopleToCanvas: (
    request: WorkspaceCanvasPeopleAddRequest
  ) => number
  onRemoveWorkspacePersonFromCanvas: (personId: string) => void
  onOpenWorkspaceDataDrawer: (
    request: Omit<WorkspaceDataDrawerRequest, "id">
  ) => void
  onCloseEdgeContextMenu: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["closeEdgeContextMenu"]
  onDisconnectEdge: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleContextDisconnectEdge"]
  onDisconnectFromSource: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleContextDisconnectFromSource"]
  onDisconnectToTarget: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleContextDisconnectToTarget"]
  onDisconnectAll: ReturnType<
    typeof useWorkspaceCanvasConnectionsController
  >["handleContextDisconnectAll"]
}
