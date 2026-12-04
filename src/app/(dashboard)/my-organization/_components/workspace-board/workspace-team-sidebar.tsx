"use client"

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import ArrowLeft from "lucide-react/dist/esm/icons/arrow-left"
import { useWorkspaceManagement } from "@/features/workspace-management/client"
import PanelRightClose from "lucide-react/dist/esm/icons/panel-right-close"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CanvasAccountFrameHost } from "@/components/workspace/workspace-canvas-account-actions"

type Section = "team" | "people" | "access"

const TeamSidebarContext = createContext<{
  section: Section | null
  select: (section: Section | null) => void
  inviteRequest: NonNullable<ReturnType<typeof useWorkspaceManagement>>["accessRequest"]
  peopleHost: HTMLDivElement | null
  registerPeople: (node: HTMLDivElement | null) => void
} | null>(null)

export const useWorkspaceTeamSidebar = () => useContext(TeamSidebarContext)

export function WorkspaceTeamSidebarProvider({ children }: { children: ReactNode }) {
  const [section, setSection] = useState<Section | null>(null)
  const [peopleHost, registerPeople] = useState<HTMLDivElement | null>(null)
  const management = useWorkspaceManagement()
  const request = management?.accessRequest
  const inviteRequest = request && request.orgId === management?.scope?.orgId ? request : null
  const clearRequest = management?.setAccessRequest
  const select = useCallback((next: Section | null) => {
    clearRequest?.(null)
    setSection(next)
  }, [clearRequest])
  return <TeamSidebarContext.Provider value={{ section: inviteRequest ? "access" : section, inviteRequest, select, peopleHost, registerPeople }}>
    {children}
  </TeamSidebarContext.Provider>
}

export function WorkspaceTeamSidebar({ id, trigger, accessView, settingsButton, children }: {
  id: string
  settingsButton: ReactNode
  accessView: ReactNode
  trigger: RefObject<HTMLButtonElement | null>
  children: ReactNode
}) {
  const frame = useContext(CanvasAccountFrameHost)
  const sidebar = useWorkspaceTeamSidebar()
  const tabs = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const previous = useRef<Section | null | undefined>(null)
  const [visitedPeople, setVisitedPeople] = useState(false)
  const section = sidebar?.section
  if (section === "people" && !visitedPeople) setVisitedPeople(true)
  const open = Boolean(section)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = section
    if (section === "access") back.current?.focus({ preventScroll: true })
    else if (open && (!from || from === "access")) {
      const focusFrame = requestAnimationFrame(() => {
        const manage = from === "access" && tabs.current?.closest("aside")?.querySelector<HTMLButtonElement>("[data-manage-workspace-access]:not(:disabled)")
        const target = manage || tabs.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
        target?.focus({ preventScroll: true })
      })
      return () => cancelAnimationFrame(focusFrame)
    }
  }, [open, section, frame])
  if (!frame || !sidebar || (!open && !visitedPeople)) return null
  function close() {
    sidebar?.select(null)
    const target = sidebar?.inviteRequest?.returnFocus ?? trigger.current
    target?.focus({ preventScroll: true })
  }
  return createPortal(
    <aside data-workspace-team-sidebar id={id} aria-label="Team and People" hidden={!open} inert={!open}
      className="canvas-glass canvas-planning-material absolute right-2 bottom-2 top-[3.75rem] z-40 flex w-[min(27.5rem,calc(100%-1rem))] min-w-0 flex-col overflow-hidden rounded-[20px] border text-foreground motion-safe:animate-in motion-safe:slide-in-from-right-2 motion-safe:duration-150 [&[hidden]]:hidden"
      onKeyDown={event => {
        if (event.key === "Escape" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault()
          if (section === "access") sidebar.select("team")
          else close()
        }
      }}>
      <Tabs value={section ?? ""} onValueChange={value => sidebar.select(value === "team" ? "team" : "people")}
        className="min-h-0 flex-1 gap-0">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          {section === "access" ? <div className="flex min-w-0 items-center gap-2">
            <Button ref={back} type="button" size="icon" variant="ghost" aria-label="Back to Team" className="size-8 rounded-full [@media(pointer:coarse)]:size-11" onClick={() => sidebar.select("team")}><ArrowLeft aria-hidden /></Button>
            <h2 className="truncate text-sm font-medium">{sidebar.inviteRequest ? `Invite people to ${sidebar.inviteRequest.workspace.name}` : "Manage workspace access"}</h2>
          </div> : <TabsList ref={tabs} aria-label="Team and People">
            <TabsTrigger value="team">Team</TabsTrigger>
            <TabsTrigger value="people" data-setup-guide-tab={open ? "people" : undefined}>People</TabsTrigger>
          </TabsList>}
          <div className="flex shrink-0 items-center gap-1">
            {section !== "access" && settingsButton}
            <Button type="button" size="icon" variant="ghost" className="size-8 rounded-full [@media(pointer:coarse)]:size-11"
              aria-label="Close sidebar" onClick={close}><PanelRightClose aria-hidden /></Button>
          </div>
        </header>
        {section === "access" && <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-2 motion-safe:duration-150">{accessView}</div>}
        <TabsContent value="team" className="min-h-0 overflow-y-auto overscroll-contain data-[state=inactive]:hidden motion-safe:data-[state=active]:animate-in motion-safe:data-[state=active]:fade-in motion-safe:data-[state=active]:slide-in-from-left-2 motion-safe:duration-150">{children}</TabsContent>
        <TabsContent value="people" forceMount hidden={section !== "people"}
          className="flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden">
          {visitedPeople && <div ref={sidebar.registerPeople} className="flex min-h-0 flex-1 flex-col" />}
        </TabsContent>
      </Tabs>
    </aside>, frame)
}
