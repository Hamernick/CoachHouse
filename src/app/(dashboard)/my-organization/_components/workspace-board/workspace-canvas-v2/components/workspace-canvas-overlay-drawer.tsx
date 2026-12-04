"use client"
import {
  useWorkspaceDrawerGuide,
  useWorkspaceDrawerGuideState,
} from "./use-workspace-drawer-guide"
import { createPortal } from "react-dom"
import { useWorkspaceTeamSidebar } from "../../workspace-team-sidebar"
import { WorkspacePeoplePanel } from "./workspace-people-panel"
import type { WorkspaceOverlayDrawerProps } from "./workspace-overlay-drawer-props"

import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type SetStateAction,
} from "react"

import { WorkspaceChatPanelsProvider } from "./workspace-canvas-top-tabs"
import { WorkspaceChatPlanning } from "./workspace-chat-planning"
import { WorkspaceChatDockLoading } from "@/components/workspace/workspace-chat-loading"
import { WorkspaceDockHost } from "./workspace-dock-host"
import { cn } from "@/lib/utils"

import { useWorkspaceDrawerCanvasSize } from "./use-workspace-drawer-canvas-height"
import { useWorkspaceCanvasOverlayDrawerContainer } from "./workspace-canvas-overlay-drawer-container"
import {
  isWorkspaceDataDrawerCollapsedSnapPoint as isDrawerCollapsed,
  isWorkspaceDataDrawerFullscreenSnapPoint as isDrawerFullscreen,
  resolveWorkspaceDataDrawerSnapPoint,
  resolveWorkspaceDataDrawerRequestSnapPoint,
  resolveWorkspaceDataDrawerViewportHeight,
  WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT,
} from "./workspace-canvas-overlay-drawer-state"
import {
  type WorkspaceCanvasDrawerTab,
  useWorkspaceDataDrawerTabIndicator,
} from "./workspace-canvas-overlay-drawer-tabs"
import { WorkspaceDrawerTabs } from "./workspace-canvas-overlay-drawer-tabs-view"
import {
  patchWorkspaceBoardUiPreferences,
  readWorkspaceBoardUiPreferences,
} from "../../workspace-board-ui-preferences"
import { useWorkspaceParticleDrawerRequest } from "./use-workspace-particle-drawer-request"
import { WorkspaceDrawerHeader } from "./workspace-canvas-overlay-drawer-header"
import { useWorkspaceComposerHeight } from "./use-workspace-composer-height"
import { WorkspaceDrawerComposer } from "./workspace-drawer-composer"
import { WorkspaceDrawerTrigger } from "./workspace-canvas-overlay-drawer-trigger"
import { FLOATING_PANEL_CLASS, drawerClassName } from "./workspace-drawer-shell"
import { normalizeWorkspaceDrawerTab } from "@/lib/workspace/routes"
import { useWorkspaceDrawerControls } from "./use-workspace-drawer-controls"
import { useWorkspaceContentWindow } from "./use-workspace-content-window"
import { useWorkspaceDrawerNavigation } from "./use-workspace-drawer-navigation"

export const WorkspaceCanvasOverlayDrawer = memo(
  function WorkspaceCanvasOverlayDrawer({
    people,
    placedPersonIds,
    viewerId,
    organizationEditorData,
    financeInput,
    documentsTab,
    acceleratorInput,
    acceleratorRoadmapSections,
    acceleratorHasAccess,
    acceleratorPaywallHref,
    request,
    canEdit,
    uiPreferencesScope,
    peopleCanvasActions,
    particleInspector,
    particleInspectorTitle,
    particleInspectorMaxWidth,
    particleLibrary,
    particleNavigation,
    planningSidebar,
    particleComposer,
    chatPanels = false,
    particleSelectionId,
    particleSelectionKey,
    openParticleFullscreen = false,
    onCloseParticleInspector,
  }: WorkspaceOverlayDrawerProps) {
    const { composerRef, composerHeight, composerPeek, chrome, windowDockHeight } =
      useWorkspaceComposerHeight(chatPanels)
    const canvasContainer = useWorkspaceCanvasOverlayDrawerContainer()
    const { height: canvasHeight, width: canvasWidth } =
      useWorkspaceDrawerCanvasSize(canvasContainer)
    const teamSidebar = useWorkspaceTeamSidebar()
    const selectTeamSection = teamSidebar?.select
    const guideState = useWorkspaceDrawerGuideState()
    const restoredPreferencesScopeRef = useRef<string | null>(null)
    const [preferencesReady, setPreferencesReady] = useState(false)
    const [open, setOpen] = useState(true)
    const [activeSnapPoint, setActiveSnapPoint] = useState<
      number | string | null
    >(
      () =>
        guideState?.snapPoint ??
        resolveWorkspaceDataDrawerRequestSnapPoint(request)
    )
    const [tab, setTab] = useState<WorkspaceCanvasDrawerTab>(
      guideState?.tab ?? normalizeWorkspaceDrawerTab(request?.tab) ?? "organization"
    )
    const handledRequestIdRef = useRef(0)
    const handledAcceleratorRequestIdRef = useRef(0)
    const [acceptedRequest, setAcceptedRequest] = useState(request ?? null)
    const drawerCollapsed = open && isDrawerCollapsed(activeSnapPoint)
    const drawerExpanded = open && !isDrawerCollapsed(activeSnapPoint)
    const drawerFullscreen = open && isDrawerFullscreen(activeSnapPoint)
    const dataShortcutLabel = drawerExpanded
      ? "Collapse workspace data"
      : "Open workspace data"
    const handleActiveSnapPointChange = useCallback(
      (nextSnapPoint: SetStateAction<number | string | null>) => {
        setActiveSnapPoint((current) => {
          const resolvedSnapPoint =
            typeof nextSnapPoint === "function"
              ? nextSnapPoint(current)
              : nextSnapPoint
          const storedSnapPoint = resolveWorkspaceDataDrawerSnapPoint(
            resolvedSnapPoint === composerPeek
              ? WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT
              : resolvedSnapPoint
          )
          if (storedSnapPoint === null) {
            return current ?? WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT
          }
          patchWorkspaceBoardUiPreferences(uiPreferencesScope, {
            dataDrawerSnapPoint: storedSnapPoint,
          })
          return storedSnapPoint
        })
      },
      [uiPreferencesScope, composerPeek]
    )

    const retainOnParticleClear = useWorkspaceParticleDrawerRequest(
      particleSelectionId,
      particleSelectionKey,
      handleActiveSnapPointChange,
      openParticleFullscreen
    )

    const { handleTabChange, handleTabOpen, leaveParticle } =
      useWorkspaceDrawerNavigation({
        tab,
        activeSnapPoint,
        setTab,
        onSnap: handleActiveSnapPointChange,
        uiPreferencesScope,
        onCloseParticleInspector,
        particleSelectionId,
        retainOnParticleClear,
      })

    const { tabIndicator, tabsHeaderRef, tabsListRef } =
      useWorkspaceDataDrawerTabIndicator({ tab, expanded: drawerExpanded })
    // On compact canvases a separate content window takes the composer's space.
    const compactWindow = chatPanels && canvasWidth > 0 && canvasWidth < 840
    const dockHeight = compactWindow ? 0 : particleComposer
      ? (tab === "organization" && !particleInspector ? composerHeight + 60 : windowDockHeight)
      : chrome.total + composerHeight
    const windowState = useWorkspaceContentWindow({
      enabled: Boolean(particleComposer) && preferencesReady,
      tab: particleInspector ? undefined : tab,
      canvasWidth,
      canvasHeight,
      dockHeight,
      activeSnapPoint,
      onSnap: handleActiveSnapPointChange,
      leaveParticle,
      navigationRef: tabsHeaderRef,
      tabsListRef,
    })
    const desktop = Boolean(windowState.geometry)
    useLayoutEffect(() => {
      setPreferencesReady(true)
      const scopeKey = JSON.stringify([
        uiPreferencesScope.orgId,
        uiPreferencesScope.viewerId,
      ])
      if (restoredPreferencesScopeRef.current === scopeKey) return
      restoredPreferencesScopeRef.current = scopeKey
      if (request || guideState) return
      const storedPreferences =
        readWorkspaceBoardUiPreferences(uiPreferencesScope)
      setTab(storedPreferences.dataDrawerTab)
      const storedSnapPoint = resolveWorkspaceDataDrawerSnapPoint(
        storedPreferences.dataDrawerSnapPoint
      )
      if (storedSnapPoint === null) return
      setOpen(true)
      setActiveSnapPoint(storedSnapPoint)
    }, [request, uiPreferencesScope, guideState])

    useLayoutEffect(() => {
      if (!request || handledRequestIdRef.current === request.id) return

      handledRequestIdRef.current = request.id
      if (!leaveParticle()) return
      const nextTab = normalizeWorkspaceDrawerTab(request.tab) ?? "organization"
      setAcceptedRequest(request.tab === "particles" ? { ...request, tab: nextTab, focusKey: "particles" } : request)
      setOpen(true)
      setTab(nextTab)
      patchWorkspaceBoardUiPreferences(uiPreferencesScope, {
        dataDrawerTab: nextTab,
      })
      handleActiveSnapPointChange(
        resolveWorkspaceDataDrawerRequestSnapPoint(request)
      )
    }, [
      handleActiveSnapPointChange,
      request,
      uiPreferencesScope,
      leaveParticle,
    ])

    useWorkspaceDrawerGuide({
      state: guideState,
      setOpen,
      setTab,
      setSnap: setActiveSnapPoint,
    })

    // Existing People links, saved open panels, and guide steps share the same sidebar.
    useLayoutEffect(() => {
      if (preferencesReady && selectTeamSection && drawerExpanded && tab === "people" && !particleSelectionId) {
        selectTeamSection("people")
        handleActiveSnapPointChange(WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT)
      }
    }, [preferencesReady, selectTeamSection, drawerExpanded, tab, particleSelectionId, handleActiveSnapPointChange])

    const handleAddPeopleToCanvas = useCallback(
      (personIds: string[]) => {
        const added = peopleCanvasActions.add(personIds)
        if (added > 0 && drawerFullscreen) {
          handleActiveSnapPointChange(
            WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT
          )
        }
        return added
      },
      [drawerFullscreen, handleActiveSnapPointChange, peopleCanvasActions]
    )

    const { handleOpenChange, handleDataShortcutClick } =
      useWorkspaceDrawerControls({
        setOpen,
        handleActiveSnapPointChange,
        particleComposer: Boolean(particleComposer),
        drawerCollapsed,
        drawerFullscreen,
      })
    const handleAcceleratorRequestHandled = useCallback((requestId: number) => {
      handledAcceleratorRequestIdRef.current = Math.max(
        handledAcceleratorRequestIdRef.current,
        requestId
      )
    }, [])
    const pendingAcceleratorRequest =
      acceptedRequest?.tab === "accelerator" &&
      acceptedRequest.id > handledAcceleratorRequestIdRef.current
        ? acceptedRequest
        : null

    // Restore preferences before mounting the retained content tree.
    if (!preferencesReady || !canvasContainer || canvasHeight <= 0 || canvasWidth <= 0) {
      return particleComposer ? <WorkspaceChatDockLoading /> : null
    }

    return (
      <WorkspaceChatPanelsProvider enabled={chatPanels} taskLibraryScope={{ organizationId: uiPreferencesScope.orgId, userId: viewerId }} taskScope={JSON.stringify([viewerId, uiPreferencesScope.orgId, uiPreferencesScope.workspaceCanvasId ?? null])} activePanel={drawerExpanded && !particleSelectionId && (tab === "documents" || tab === "tools" || tab === "tasks" || tab === "calendar" || tab === "accelerator") ? tab : null}
        toggle={panel => tab === panel ? handleTabOpen(panel, true) : handleTabChange(panel)}>
      {teamSidebar?.peopleHost && createPortal(
        <WorkspacePeoplePanel people={people} initialSegments={organizationEditorData.peopleSegments}
          initialTags={organizationEditorData.peopleTags} viewerId={viewerId} uiPreferencesScope={uiPreferencesScope}
          placedPersonIds={placedPersonIds} canEdit={canEdit} canvasActions={peopleCanvasActions} />,
        teamSidebar.peopleHost
      )}
      <WorkspaceDockHost
        floating={Boolean(particleComposer)}
        composerHeight={composerHeight}
        container={canvasContainer}
        onMinimize={windowState.onMinimize}
        request={request}
        legacyRootProps={{
          open: canvasContainer ? open : false,
          onOpenChange: handleOpenChange,
          activeSnapPoint,
          setActiveSnapPoint: handleActiveSnapPointChange,
        }}
        legacyContentProps={{
          style: { height: canvasHeight, width: canvasWidth },
          "data-workspace-canvas-drawer-fullscreen": drawerFullscreen
            ? "true"
            : undefined,
          className: drawerClassName(drawerFullscreen),
        }}
        legacyTrigger={
          <WorkspaceDrawerTrigger
            drawerExpanded={drawerExpanded}
            dataShortcutLabel={dataShortcutLabel}
            handleDataShortcutClick={handleDataShortcutClick}
          />
        }
      >
        <div className={particleComposer ? FLOATING_PANEL_CLASS : "contents"}>
          {!particleComposer ? (
            <WorkspaceDrawerHeader
              compact
              onCollapse={handleActiveSnapPointChange}
            />
          ) : null}
          <div
            data-workspace-data-drawer-content-viewport="true"
            className={cn(
              particleComposer ? "contents" : "flex min-h-0 flex-none flex-col",
              desktop || drawerCollapsed
                ? "overflow-visible"
                : "overflow-hidden"
            )}
            style={{
              height: particleComposer
                ? `${dockHeight - chrome.header - 2}px`
                : resolveWorkspaceDataDrawerViewportHeight(activeSnapPoint),
            }}
          >
            <WorkspaceDrawerTabs
              key={`${uiPreferencesScope.orgId}:${uiPreferencesScope.viewerId}`}
              windowState={windowState}
              composerMode={Boolean(particleComposer)}
              bodyOverride={particleInspector}
              particleInspectorTitle={particleInspectorTitle}
              particleInspectorMaxWidth={particleInspectorMaxWidth}
              particleLibrary={particleLibrary}
              particleNavigation={particleNavigation}
              planningSidebar={planningSidebar}
              acceleratorHasAccess={acceleratorHasAccess}
              acceleratorInput={acceleratorInput}
              acceleratorPaywallHref={acceleratorPaywallHref}
              acceleratorRoadmapSections={acceleratorRoadmapSections}
              canEdit={canEdit}
              documentsTab={documentsTab}
              drawerCollapsed={drawerCollapsed}
              handleAcceleratorRequestHandled={handleAcceleratorRequestHandled}
              handleTabOpen={handleTabOpen}
              handleTabChange={handleTabChange}
              peopleCanvasActions={{
                ...peopleCanvasActions,
                add: handleAddPeopleToCanvas,
              }}
              organizationEditorData={organizationEditorData}
              financeInput={financeInput}
              pendingAcceleratorRequest={pendingAcceleratorRequest}
              people={people}
              placedPersonIds={placedPersonIds}
              request={acceptedRequest}
              tab={tab}
              tabIndicator={tabIndicator}
              tabsHeaderRef={tabsHeaderRef}
              tabsListRef={tabsListRef}
              uiPreferencesScope={uiPreferencesScope}
              viewerId={viewerId}
            />
            {particleComposer ? (
              <WorkspaceDrawerComposer docked={chatPanels}
                desktop={desktop}
                composerRef={composerRef}
                activeSnapPoint={activeSnapPoint}
                onSnapChange={handleActiveSnapPointChange}
              >
                <WorkspaceChatPlanning scopeKey={`${viewerId}:${uiPreferencesScope.orgId}:${uiPreferencesScope.workspaceCanvasId ?? "default"}`} planning={planningSidebar}>{particleComposer}</WorkspaceChatPlanning>
              </WorkspaceDrawerComposer>
            ) : null}
          </div>
        </div>
      </WorkspaceDockHost>
      </WorkspaceChatPanelsProvider>
    )
  }
)
