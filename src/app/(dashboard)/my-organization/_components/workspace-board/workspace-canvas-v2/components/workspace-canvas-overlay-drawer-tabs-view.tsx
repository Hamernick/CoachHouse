"use client"
import { useWorkspaceTeamSidebar } from "../../workspace-team-sidebar"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { useContext, useRef, useState } from "react"
import { Tabs } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { WorkspacePlanningSidebar } from "./workspace-planning-sidebar"
import { WorkspaceCanvasOrganizationButton } from "./workspace-canvas-organization-button"
import { WorkspaceCanvasTopRail, WorkspaceCanvasTopTabs } from "./workspace-canvas-top-tabs"
import { WorkspaceDrawerNavigation } from "./workspace-drawer-navigation-view"
import { WorkspaceContentWindow } from "./workspace-content-window"
import { WorkspaceDrawerContent } from "./workspace-drawer-content"
import type { WorkspaceDrawerTabsProps } from "./workspace-drawer-content-types"

// One Tabs provider and content tree in both responsive presentations.
export function WorkspaceDrawerTabs(props: WorkspaceDrawerTabsProps) {
  const { tab, handleTabChange, drawerCollapsed } = props
  const teamSidebar = useWorkspaceTeamSidebar()
  const chatPanels = useContext(WorkspaceChatPanels)
  const inChat = Boolean(chatPanels && (tab === "documents" || tab === "tools" || tab === "tasks" || tab === "calendar") && !props.bodyOverride)
  const organizationTriggerRef = useRef<HTMLButtonElement>(null)
  const [hasExpanded, setHasExpanded] = useState(!drawerCollapsed)
  if (!drawerCollapsed && !hasExpanded) setHasExpanded(true)
  const showSelectedTab = !drawerCollapsed || hasExpanded
  const tabTitle = tab === "documents" ? "Files" : tab.charAt(0).toUpperCase() + tab.slice(1)
  const title = props.bodyOverride
    ? (props.particleInspectorTitle ?? "Particle")
    : tabTitle
  const [lastVisible, setLastVisible] = useState({
    bodyOverride: props.bodyOverride,
    title,
    maxWidth: props.particleInspectorMaxWidth,
  })
  if (
    !drawerCollapsed &&
    (lastVisible.bodyOverride !== props.bodyOverride ||
      lastVisible.title !== title ||
      lastVisible.maxWidth !== props.particleInspectorMaxWidth)
  )
    setLastVisible({
      bodyOverride: props.bodyOverride,
      title,
      maxWidth: props.particleInspectorMaxWidth,
    })
  const visibleBody = drawerCollapsed
    ? lastVisible.bodyOverride
    : props.bodyOverride
  const compactOrganization = Boolean(props.windowState?.organizationTopInset)
  return (
    <Tabs
      value={showSelectedTab ? tab : ""}
      onValueChange={handleTabChange}
      activationMode="manual"
      orientation="horizontal"
      className={cn(
        props.composerMode ? "contents" : "flex min-h-0 w-full min-w-0 flex-1 flex-col gap-0",
        drawerCollapsed || props.windowState?.geometry
          ? "overflow-visible"
          : "overflow-hidden"
      )}
    >
      {props.composerMode ? <WorkspaceCanvasTopRail ref={props.tabsHeaderRef} organization={
        props.planningSidebar ? <WorkspacePlanningSidebar
          restoreFocus={drawerCollapsed}
          hidden={tab === "organization" && !props.bodyOverride && !drawerCollapsed}
          header={<WorkspaceCanvasOrganizationButton {...props} embedded triggerRef={organizationTriggerRef} />}>
          {null}
        </WorkspacePlanningSidebar> :
          <WorkspaceCanvasOrganizationButton {...props} inTopRail keepVisible={compactOrganization}
            triggerRef={organizationTriggerRef}
            handleTabChange={compactOrganization && tab === "organization"
              ? () => props.handleTabOpen("organization", true)
              : handleTabChange} />
      }>
        <WorkspaceCanvasTopTabs {...props} />
      </WorkspaceCanvasTopRail> : <WorkspaceDrawerNavigation
        {...props}
        tabIndicator={{
          ...props.tabIndicator,
          visible: showSelectedTab && props.tabIndicator.visible,
        }}
        drawerCollapsed={
          drawerCollapsed || Boolean(props.windowState?.geometry)
        }
      />}
      <WorkspaceContentWindow
        concealed={inChat || Boolean(teamSidebar && tab === "people" && !props.bodyOverride)}
        organizationTriggerRef={organizationTriggerRef}
        backToPlanning={Boolean(props.planningSidebar) && tab === "organization" && !props.bodyOverride}
        headerSlots={
          Boolean(visibleBody) ||
          ["organization", "people", "documents", "accelerator", "tools"].includes(tab)
        }
        windowState={props.windowState}
        collapsed={drawerCollapsed}
        title={drawerCollapsed ? lastVisible.title : title}
        maxWidth={
          visibleBody
            ? drawerCollapsed
              ? lastVisible.maxWidth
              : props.particleInspectorMaxWidth
            : undefined
        }
      >
        {(present) => (
          <WorkspaceDrawerContent
            {...props}
            contentPresent={present}
            bodyOverride={
              drawerCollapsed && present
                ? lastVisible.bodyOverride
                : props.bodyOverride
            }
          />
        )}
      </WorkspaceContentWindow>
    </Tabs>
  )
}
