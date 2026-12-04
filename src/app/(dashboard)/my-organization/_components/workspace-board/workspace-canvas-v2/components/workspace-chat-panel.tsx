"use client"

import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left"
import { Button } from "@/components/ui/button"
import { WorkspaceChatPanels, type ChatPanelName } from "@/components/workspace/work-composer-context"
import { useWorkspaceWindowStatus } from "@/components/workspace/workspace-editor-status"
import { WorkspaceWindowHeaderProvider } from "@/components/workspace/workspace-window-header-slots"

// Keep both retained panels in the same host across chat and panel switches.
export function WorkspaceChatPanel({ children }: { children: ReactNode }) {
  const panels = useContext(WorkspaceChatPanels)
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [accessory, setAccessory] = useState<HTMLDivElement | null>(null)
  const status = useWorkspaceWindowStatus()
  const back = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef<ChatPanelName | null>(null)
  const active = panels?.host && panels.activePanel !== "tasks" ? panels.activePanel : null
  const trigger = restoreFocus.current ? panels?.[restoreFocus.current].trigger : null
  useLayoutEffect(() => {
    if (active) back.current?.focus({ preventScroll: true })
  }, [active])
  useLayoutEffect(() => {
    if (!active && restoreFocus.current && trigger) {
      restoreFocus.current = null
      trigger.focus({ preventScroll: true })
    }
  }, [active, trigger])
  if (!panels) return children
  if (!panels.host) return null
  const title = active === "calendar" ? "Calendar" : active === "tools" ? "Tools" : "Files"
  const close = () => {
    if (!active) return
    restoreFocus.current = active
    panels[active].toggle()
  }
  return createPortal(<WorkspaceWindowHeaderProvider enabled actions={actions} accessory={accessory}>
    <section aria-label={`Workspace ${title.toLowerCase()}`} className="nodrag nopan nowheel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border bg-background text-foreground"
      onKeyDown={event => {
        if (event.key === "Escape" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault()
          close()
        }
      }}>
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1.5">
        <Button ref={back} type="button" variant="ghost" size="icon" className="size-8 [@media(pointer:coarse)]:size-11"
          aria-label="Back to chat" title={status.text || "Back to chat"} onClick={close}><ArrowLeftIcon aria-hidden /></Button>
        <span className="sr-only" role="status">{status.text}</span>
        <h2 className="text-sm font-medium">{title}</h2>
        <div ref={setAccessory} className="min-w-0 empty:hidden" />
        <div ref={setActions} className="ml-auto flex min-w-0 items-center gap-1" />
      </header>
      {active === "calendar" && <div id={panels.calendar.panelId} ref={panels.registerCalendarHost}
        className="flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain p-2" />}
      {children}
    </section>
  </WorkspaceWindowHeaderProvider>, panels.host)
}
