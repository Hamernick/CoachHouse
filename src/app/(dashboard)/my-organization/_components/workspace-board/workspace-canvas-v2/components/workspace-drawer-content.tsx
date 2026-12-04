"use client"
import { useState } from "react"
import dynamic from "next/dynamic"
import { WorkspacePanelLoading as PanelLoading } from "@/components/workspace/workspace-page-loading"
import { DocumentsLibrarySkeleton } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-skeleton"
import { useWorkspaceTeamSidebar } from "../../workspace-team-sidebar"
import { WorkspacePeoplePanel } from "./workspace-people-panel"
import { WorkspaceChatPanel } from "./workspace-chat-panel"
import { cn } from "@/lib/utils"
import {
  WorkspaceRetainedPanel,
  useRetainedDrawerRequest,
} from "./workspace-retained-panel"
import type { WorkspaceDrawerTabsProps } from "./workspace-drawer-content-types"

// Unvisited retained panels never mount, so these boundaries load only when opened.
// Keep each definition stable so a visited editor retains its draft and identity.
const DocumentsTab = dynamic(
  () =>
    import("@/components/organization/org-profile-card/tabs/documents-tab").then(
      (module) => module.DocumentsTab
    ),
  { loading: () => <DocumentsLibrarySkeleton /> }
)
const WorkspaceToolsPanel = dynamic(
  () =>
    import("@/features/workspace-tools").then(
      (module) => module.WorkspaceToolsPanel
    ),
  { loading: PanelLoading }
)
const WorkspaceCanvasOverlayAcceleratorPanel = dynamic(
  () =>
    import("./workspace-canvas-overlay-accelerator-panel").then(
      (module) => module.WorkspaceCanvasOverlayAcceleratorPanel
    ),
  { loading: PanelLoading }
)
const WorkspaceCanvasOverlayOrganizationPanel = dynamic(
  () =>
    import("./workspace-canvas-overlay-organization-panel").then(
      (module) => module.WorkspaceCanvasOverlayOrganizationPanel
    ),
  { loading: PanelLoading }
)
const WorkspaceCanvasOverlayRoadmapPanel = dynamic(
  () =>
    import("./workspace-canvas-overlay-roadmap-panel").then(
      (module) => module.WorkspaceCanvasOverlayRoadmapPanel
    ),
  { loading: PanelLoading }
)

export function WorkspaceDrawerContent({
  acceleratorHasAccess,
  acceleratorInput,
  acceleratorPaywallHref,
  acceleratorRoadmapSections,
  canEdit,
  documentsTab,
  drawerCollapsed,
  contentPresent = !drawerCollapsed,
  handleAcceleratorRequestHandled,
  peopleCanvasActions,
  organizationEditorData,
  financeInput,
  pendingAcceleratorRequest,
  people,
  placedPersonIds,
  request,
  tab,
  uiPreferencesScope,
  viewerId,
  bodyOverride,
  particleLibrary,
}: WorkspaceDrawerTabsProps) {
  const [drawerContainer, setDrawerContainer] = useState<HTMLDivElement | null>(
    null
  )
  const teamSidebar = useWorkspaceTeamSidebar()
  const contentVisible = !drawerCollapsed && !bodyOverride
  const organizationRequest = useRetainedDrawerRequest(
    "organization",
    request,
    tab === "organization" && contentVisible
  )
  const documentsRequest = useRetainedDrawerRequest(
    "documents",
    request,
    tab === "documents" && contentVisible
  )
  const roadmapRequest = useRetainedDrawerRequest(
    "roadmap",
    request,
    tab === "roadmap" && contentVisible
  )
  const toolsRequest = useRetainedDrawerRequest("tools", request, tab === "tools" && contentVisible)
  const plugins = <WorkspaceToolsPanel input={{ stripeConnection: financeInput.stripeConnection ?? { state: "not_configured" } }} />
  return (
    <div
      data-workspace-data-drawer-body="true"
      aria-hidden={drawerCollapsed}
      inert={drawerCollapsed ? true : undefined}
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden transition-opacity duration-150 motion-reduce:transition-none",
        contentPresent ? "opacity-100" : "pointer-events-none opacity-0"
      )}
    >
      <div
        hidden={!bodyOverride}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain",
          !bodyOverride && "hidden"
        )}
      >
        {bodyOverride}
      </div>
      <div
        hidden={Boolean(bodyOverride)}
        inert={bodyOverride ? true : undefined}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden",
          bodyOverride && "hidden"
        )}
      >
        <WorkspaceRetainedPanel
          activeTab={tab}
          visible={contentVisible}
          present={contentPresent && !bodyOverride}
          value="organization"
          data-organization-scroll-viewport="true"
          className="mx-auto min-h-0 w-full max-w-none min-w-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain data-[state=inactive]:hidden"
        >
          <WorkspaceCanvasOverlayOrganizationPanel
            key={uiPreferencesScope.orgId}
            data={organizationEditorData}
            request={organizationRequest}
          />
        </WorkspaceRetainedPanel>
        <WorkspaceRetainedPanel
          activeTab={tab}
          visible={contentVisible}
          present={contentPresent && !bodyOverride}
          value="accelerator"
          className="mx-auto flex min-h-0 w-full max-w-none min-w-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
        >
          <div
            ref={setDrawerContainer}
            data-workspace-accelerator-lesson-slot="true"
            className="flex min-h-0 flex-1 flex-col empty:hidden"
          />

          <WorkspaceCanvasOverlayAcceleratorPanel
            input={acceleratorInput}
            uiPreferencesScope={uiPreferencesScope}
            organizationLaunch={{
              ...organizationEditorData.initialProfile,
              ...organizationEditorData.organizationLocation,
              programCount: organizationEditorData.programs.length,
              programs: organizationEditorData.programs.map(
                ({ id, title, description }) => ({ id, title, description })
              ),
              canEdit: organizationEditorData.canEdit,
            }}
            drawerContainer={drawerContainer}
            roadmapSections={acceleratorRoadmapSections}
            hasAccess={acceleratorHasAccess}
            paywallHref={acceleratorPaywallHref}
            request={pendingAcceleratorRequest}
            onRequestHandled={handleAcceleratorRequestHandled}
          />
        </WorkspaceRetainedPanel>
        <WorkspaceRetainedPanel
          activeTab={tab}
          visible={contentVisible}
          present={contentPresent && !bodyOverride}
          value="roadmap"
          className="mx-auto flex min-h-0 w-full max-w-none min-w-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
        >
          <WorkspaceCanvasOverlayRoadmapPanel
            sourceScope={{
              userId: viewerId,
              organizationId: uiPreferencesScope.orgId,
            }}
            sections={acceleratorRoadmapSections}
            publicSlug={organizationEditorData.roadmapPublicSlug}
            canEdit={canEdit}
            request={roadmapRequest}
          />
        </WorkspaceRetainedPanel>
        {!teamSidebar && <WorkspaceRetainedPanel
          activeTab={tab}
          visible={contentVisible}
          present={contentPresent && !bodyOverride}
          value="people"
          className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
        >
          <WorkspacePeoplePanel
            people={people}
            initialSegments={organizationEditorData.peopleSegments}
            initialTags={organizationEditorData.peopleTags}
            viewerId={viewerId}
            uiPreferencesScope={uiPreferencesScope}
            placedPersonIds={placedPersonIds}
            canEdit={canEdit}
            canvasActions={peopleCanvasActions}
          />
        </WorkspaceRetainedPanel>}
        <WorkspaceChatPanel>
          <WorkspaceRetainedPanel
            activeTab={tab}
            visible={contentVisible}
            present={contentPresent && !bodyOverride}
            value="documents"
            className="mx-auto flex min-h-0 w-full max-w-none min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain data-[state=inactive]:hidden"
          >
            <div className="box-border min-h-full w-full max-w-full min-w-0 p-2 sm:py-3">
              <DocumentsTab
                workspaceCanvasId={uiPreferencesScope.workspaceCanvasId}
                focusRequestId={documentsRequest?.id}
                userId={viewerId}
                organizationId={uiPreferencesScope.orgId}
                {...documentsTab}
                editMode={canEdit}
                canEdit={canEdit}
                initialFocusKey={documentsRequest?.focusKey ?? null}
              />
            </div>
          </WorkspaceRetainedPanel>
          <WorkspaceRetainedPanel
            activeTab={tab}
            visible={contentVisible}
            present={contentPresent && !bodyOverride}
            value="tools"
            className="mx-auto flex min-h-0 w-full max-w-none min-w-0 flex-1 flex-col overflow-hidden overscroll-contain data-[state=inactive]:hidden"
          >
            {particleLibrary ? particleLibrary({
              beforeLibrary: plugins,
              focusRequestId: toolsRequest?.focusKey === "particles" ? toolsRequest.id : undefined,
            }) : plugins}
          </WorkspaceRetainedPanel>
        </WorkspaceChatPanel>
      </div>
    </div>
  )
}
