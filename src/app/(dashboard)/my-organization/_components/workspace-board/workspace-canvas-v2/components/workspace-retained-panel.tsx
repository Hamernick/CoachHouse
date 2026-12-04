"use client"

import { useContext, useLayoutEffect, useRef, useState, type ComponentProps } from "react"
import { WorkspaceWindowHeaderScope } from "@/components/workspace/workspace-window-header-slots"
import { MediaActivityProvider } from "@/components/media/media-activity"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { cn } from "@/lib/utils"
import { TabsContent } from "@/components/ui/tabs"
import type {
  WorkspaceCanvasDrawerTab,
  WorkspaceDataDrawerRequest,
} from "./workspace-canvas-overlay-drawer-tabs"

// A visited module owns its same DOM and local draft for this workspace session.
// Unvisited modules do not mount or fetch. No second hidden desktop content tree.
export function WorkspaceRetainedPanel({
  activeTab,
  visible = true,
  present = visible,
  value,
  children,
  ...props
}: Omit<ComponentProps<typeof TabsContent>, "value"> & {
  activeTab: WorkspaceCanvasDrawerTab
  visible?: boolean
  present?: boolean
  value: WorkspaceCanvasDrawerTab
}) {
  const panels = useContext(WorkspaceChatPanels)
  const control = value === "documents" || value === "tools" || value === "accelerator" ? panels?.[value] : null
  const active = activeTab === value && visible
  const painted = activeTab === value && present
  const [visited, setVisited] = useState(active)
  const viewport = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(0)
  if (active && !visited) setVisited(true)
  useLayoutEffect(() => {
    if (active && viewport.current) {
      viewport.current.scrollTop = scrollTop.current
    } else {
      viewport.current
        ?.querySelectorAll<HTMLMediaElement>("video, audio")
        .forEach((media) => media.pause())
    }
  }, [active])
  if (!visited && !active) return null
  return (
    <TabsContent
      {...props}
      {...(control ? { id: control.panelId, "aria-labelledby": control.buttonId } : {})}
      ref={viewport}
      value={value}
      forceMount
      hidden={!painted}
      aria-hidden={!active}
      aria-label={props["aria-label"] ?? value.charAt(0).toUpperCase() + value.slice(1)}
      data-workspace-retained-panel="true"
      className={cn(props.className, !painted && "hidden")}
      inert={!active ? true : undefined}
      onScroll={(event) => {
        if (active) scrollTop.current = event.currentTarget.scrollTop
      }}
    >
      <WorkspaceWindowHeaderScope active={active}>
        <MediaActivityProvider active={active}>
          {children}
        </MediaActivityProvider>
      </WorkspaceWindowHeaderScope>
    </TabsContent>
  )
}

// Only an accepted, visible destination consumes a request. Holding the same
// object also protects an open program's initial step and local form.
export function resolveRetainedDrawerRequest(
  retained: WorkspaceDataDrawerRequest | null,
  incoming: WorkspaceDataDrawerRequest | null | undefined,
  canApply: boolean
) {
  return canApply && incoming && incoming.id !== retained?.id
    ? incoming
    : retained
}

// Do not change Organization/Documents keys when another destination gets a link.
export function useRetainedDrawerRequest(
  tab: WorkspaceCanvasDrawerTab,
  request: WorkspaceDataDrawerRequest | null | undefined,
  active = true
) {
  const matching = request?.tab === tab ? request : null
  const [retained, setRetained] = useState(active ? matching : null)
  const next = resolveRetainedDrawerRequest(retained, matching, active)
  if (next !== retained) setRetained(next)
  return next
}
