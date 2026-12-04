"use client"

import { useContext, useId, useRef, useState, type ReactNode, type Ref } from "react"
import { WorkspaceChatPanels, type ChatPanelName, type ChatFileDestination, type ComposerFileLibraryScope } from "@/components/workspace/work-composer-context"
import { FileText, Grid2X2, Rocket, Users } from "lucide-react"
import { useWorkspaceTeamSidebar } from "../../workspace-team-sidebar"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { WorkspaceDrawerTabsProps } from "./workspace-drawer-content-types"
import styles from "./workspace-dock.module.css"

const peopleTab = { value: "people", label: "People", Icon: Users } as const
const items = [
  peopleTab,
  { value: "documents", label: "Files", Icon: FileText },
  { value: "tools", label: "Tools", Icon: Grid2X2 },
  { value: "accelerator", label: "Accelerator", Icon: Rocket },
] as const

type PanelControlName = ChatPanelName | "accelerator"

function usePanelControl(name: PanelControlName, active: PanelControlName | null, toggle: (name: PanelControlName) => void) {
  const id = useId()
  const [trigger, register] = useState<HTMLButtonElement | null>(null)
  return { buttonId: id + "-" + name + "-trigger", panelId: id + "-" + name + "-panel",
    expanded: active === name, trigger, register, toggle: () => toggle(name) }
}

export function WorkspaceChatPanelsProvider({ enabled = true, taskLibraryScope, taskScope, activePanel, toggle, children }: {
  taskLibraryScope: Pick<ComposerFileLibraryScope, "organizationId" | "userId">
  enabled?: boolean; taskScope: string; activePanel: PanelControlName | null; toggle: (panel: PanelControlName) => void; children: ReactNode
}) {
  const chatDestination = useRef<ChatFileDestination | null>(null)
  const [host, registerHost] = useState<HTMLDivElement | null>(null)
  const documents = usePanelControl("documents", activePanel, toggle)
  const calendar = usePanelControl("calendar", activePanel, toggle)
  const [calendarHost, registerCalendarHost] = useState<HTMLDivElement | null>(null)
  const tasks = usePanelControl("tasks", activePanel, toggle)
  const tools = usePanelControl("tools", activePanel, toggle)
  const accelerator = usePanelControl("accelerator", activePanel, toggle)
  return <WorkspaceChatPanels.Provider value={enabled ? {
    activePanel: activePanel === "accelerator" ? null : activePanel,
    accelerator, documents, tools, tasks, calendar, calendarHost, registerCalendarHost, taskLibraryScope, taskScope, chatDestination, host, registerHost,
  } : null}>{children}</WorkspaceChatPanels.Provider>
}

export function WorkspaceCanvasTopRail({ organization, children, ref }: {
  organization: ReactNode
  children: ReactNode
  ref?: Ref<HTMLDivElement>
}) {
  return <div ref={ref} role="group" aria-label="Workspace controls" data-workspace-top-rail
    className={`nodrag nopan ${styles.topRail}`}>
    <div className={styles.railOrganization}>{organization}</div>
    {children}
  </div>
}

export function WorkspaceCanvasTopTabs({ tab, drawerCollapsed, handleTabOpen, handleTabChange, tabsListRef }: Pick<WorkspaceDrawerTabsProps, "tab" | "drawerCollapsed" | "handleTabOpen" | "handleTabChange" | "tabsListRef">) {
  const teamSidebar = useWorkspaceTeamSidebar()
  const chatPanels = useContext(WorkspaceChatPanels)
  if (chatPanels) return null
  function activateTab(value: WorkspaceDrawerTabsProps["tab"]) {
    if (value === tab) handleTabOpen(value, true)
    else handleTabChange(value)
  }
  return (
    <div className={`canvas-glass canvas-planning-material ${styles.topNavigation}`} data-workspace-top-navigation>
      <TabsList ref={tabsListRef} aria-label="Workspace panels" className={styles.topTabList}>
        {items.filter(item => !(teamSidebar && item.value === "people")).map(({ value, label, Icon }) => (
          <TabsTrigger
            key={value}
            value={value}
            aria-label={label}
            data-setup-guide-tab={value}
            data-panel-open={!drawerCollapsed && tab === value}
            // Activate on click, so Radix mousedown cannot select a new tab
            // and then mistake the same click for a request to close it.
            onMouseDown={(event) => { if (event.button === 0 && !event.ctrlKey) event.preventDefault() }}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              activateTab(value)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault()
                activateTab(value)
              }
            }}
            className={styles.topTab}
          >
            <Icon aria-hidden className={styles.topTabIcon} />
            <span className={styles.topTabLabel}>{label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  )
}
