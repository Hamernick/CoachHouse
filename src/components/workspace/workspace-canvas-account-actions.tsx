"use client"

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { NotificationsMenu } from "@/components/notifications/notifications-menu"

export const CanvasNotificationsEnabled = createContext(false)
export const CanvasAccountFrameHost = createContext<HTMLDivElement | null>(null)
export const RegisterCanvasMenuHost = createContext<((node: HTMLSpanElement | null) => void) | null>(null)
export const CanvasTeamAccessHost = createContext<HTMLSpanElement | null>(null)

export function WorkspaceCanvasAccountFrame({ children }: { children: ReactNode }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const registerMenu = useContext(RegisterCanvasMenuHost)
  const actions = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = actions.current
    if (!frame || !row) return
    const measure = () => frame.style.setProperty("--workspace-account-actions-width", `${row.offsetWidth}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => { observer.disconnect(); frame.style.removeProperty("--workspace-account-actions-width") }
  }, [frame])
  const notifications = useContext(CanvasNotificationsEnabled)
  const [teamHost, setTeamHost] = useState<HTMLSpanElement | null>(null)
  return (
    <div ref={setFrame} data-workspace-account-frame className="relative flex min-h-0 min-w-0 flex-1 flex-col [container:workspace-account-frame/inline-size]">
      <div ref={actions} role="group" aria-label="Workspace account actions" data-workspace-canvas-account-actions
        className="absolute top-2 right-2 z-30 flex items-center gap-1.5">
        {registerMenu && <span ref={registerMenu} className="contents" />}
        {notifications && <NotificationsMenu className="canvas-glass canvas-planning-material size-9 rounded-full border [@media(pointer:coarse)]:size-11" />}
        <span ref={setTeamHost} className="inline-flex empty:hidden" />
      </div>
      <CanvasAccountFrameHost.Provider value={frame}>
        <CanvasTeamAccessHost.Provider value={teamHost}>{children}</CanvasTeamAccessHost.Provider>
      </CanvasAccountFrameHost.Provider>
    </div>
  )
}
