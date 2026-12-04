"use client"

import { useContext, useLayoutEffect, useState, type ReactNode } from "react"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { chatPanelClass } from "@/components/workspace/workspace-chat-loading"
import dynamic from "next/dynamic"
import { cn } from "@/lib/utils"

const TaskInbox = dynamic(() => import("@/features/member-workspace/task-inbox").then(module => module.TaskInbox))

export function ManagedChatConversationFrame({ children }: { children: ReactNode }) {
  const panels = useContext(WorkspaceChatPanels)
  if (!panels) return children
  const replacingTranscript = Boolean(panels.activePanel && panels.activePanel !== "tasks")
  return (
    <div data-workspace-chat-frame className={cn("relative min-w-0", replacingTranscript && "min-h-[var(--workspace-chat-panel-height,min(34rem,60dvh))]")}>
      <div data-chat-transcript-layer inert={replacingTranscript || undefined} aria-hidden={replacingTranscript || undefined}
        className={cn("flex flex-col gap-2 motion-safe:transition-opacity motion-safe:duration-150", replacingTranscript && "pointer-events-none opacity-0")}>
        {children}
      </div>
      <div ref={panels.registerHost} data-workspace-chat-panel-host hidden={!replacingTranscript}
        className={replacingTranscript ? "pointer-events-auto absolute inset-0 flex min-h-0 flex-col motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-150" : "hidden"} />
    </div>
  )
}

export function ManagedChatTasksOverlay() {
  const panels = useContext(WorkspaceChatPanels)
  const tasksOpen = panels?.activePanel === "tasks"
  const [visited, setVisited] = useState(tasksOpen)
  const [frameHeight, setFrameHeight] = useState(0)
  const host = panels?.host
  useLayoutEffect(() => {
    // Files and Tools fill the frame, which can be taller than the shared minimum.
    const frame = host?.parentElement
    if (!tasksOpen || !frame) return
    const measure = () => setFrameHeight(frame.offsetHeight)
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    measure()
    return () => observer.disconnect()
  }, [host, tasksOpen])
  if (tasksOpen && !visited) setVisited(true)
  if (!panels || !visited) return null
  return <div id={panels.tasks.panelId} hidden={!tasksOpen} inert={!tasksOpen || undefined}
    role="region" aria-labelledby={panels.tasks.buttonId}
    className={cn(chatPanelClass, "pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2", !tasksOpen && "hidden")}
    style={{ minHeight: frameHeight }}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return
      event.preventDefault()
      panels.tasks.toggle()
      panels.tasks.trigger?.focus({ preventScroll: true })
    }}>
    <TaskInbox key={panels.taskScope} scope={panels.taskScope} libraryScope={panels.taskLibraryScope} />
  </div>
}
