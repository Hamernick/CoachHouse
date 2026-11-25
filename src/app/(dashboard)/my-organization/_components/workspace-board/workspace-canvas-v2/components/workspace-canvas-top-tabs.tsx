"use client"

import type { ReactNode } from "react"
import { FileText, Grid2X2, Rocket, Users } from "lucide-react"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { WorkspaceDrawerTabsProps } from "./workspace-drawer-content-types"
import styles from "./workspace-dock.module.css"

const items = [
  { value: "people", label: "People", Icon: Users },
  { value: "documents", label: "Documents", Icon: FileText },
  { value: "tools", label: "Tools", Icon: Grid2X2 },
  { value: "accelerator", label: "Accelerator", Icon: Rocket },
] as const

export function WorkspaceCanvasTopRail({ organization, zoom, children }: {
  organization: ReactNode
  zoom?: ReactNode
  children: ReactNode
}) {
  return <div role="group" aria-label="Workspace controls" data-workspace-top-rail
    className={`canvas-glass canvas-planning-material nodrag nopan ${styles.topRail}`}>
    <div className={styles.railOrganization}>{organization}</div>
    {children}
    <div className={styles.railZoom}>{zoom}</div>
  </div>
}

export function WorkspaceCanvasTopTabs({ tab, drawerCollapsed, handleTabOpen, handleTabChange, tabsListRef }: Pick<WorkspaceDrawerTabsProps, "tab" | "drawerCollapsed" | "handleTabOpen" | "handleTabChange" | "tabsListRef">) {
  return (
    <div className={`canvas-glass canvas-planning-material ${styles.topNavigation}`} data-workspace-top-navigation>
      <TabsList ref={tabsListRef} aria-label="Workspace panels" className={styles.topTabList}>
        {items.map(({ value, label, Icon }) => (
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
              if (value === tab) handleTabOpen(value, true)
              else handleTabChange(value)
            }}
            onKeyDown={(event) => {
              if (value === tab && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault()
                handleTabOpen(value, true)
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
