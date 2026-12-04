"use client"

import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type ComponentProps,
  type MouseEvent,
} from "react"
import { createPortal } from "react-dom"
import { useCalendarComposerHost } from "../calendar-composer-context"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import dynamic from "next/dynamic"
import CalendarDaysIcon from "lucide-react/dist/esm/icons/calendar-days"
import XIcon from "lucide-react/dist/esm/icons/x"

import { useAppShellCalendarActionRegistration } from "@/components/app-shell/calendar-action-context"
import type { RoadmapCalendarView } from "@/components/roadmap/roadmap-calendar/types"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  WORKSPACE_TUTORIAL_INVERSE_CONTROL_SURFACE_CLASSNAME,
  WORKSPACE_TUTORIAL_INVERSE_TOOLTIP_CLASSNAME,
} from "@/components/workspace/workspace-tutorial-theme"
import { useIsMobile } from "@/hooks/use-mobile"
import { WORKSPACE_CALENDAR_OPEN } from "@/lib/roadmap/calendar-events"
import { cn } from "@/lib/utils"

const RoadmapCalendar = dynamic<
  ComponentProps<
    typeof import("@/components/roadmap/roadmap-calendar").RoadmapCalendar
  >
>(
  () =>
    import("@/components/roadmap/roadmap-calendar").then(
      (mod) => mod.RoadmapCalendar
    ),
  { loading: () => null, ssr: false }
)

const WorkspaceTutorialCallout = dynamic<
  ComponentProps<
    typeof import("@/components/workspace/workspace-tutorial-callout").WorkspaceTutorialCallout
  >
>(
  () =>
    import("@/components/workspace/workspace-tutorial-callout").then(
      (mod) => mod.WorkspaceTutorialCallout
    ),
  { loading: () => null, ssr: false }
)

export function AppShellCalendarAction({
  placement = "header",
}: { placement?: "header" | "sidebar" | "composer" | "chat" } = {}) {
  const isMobile = useIsMobile()
  const host = useCalendarComposerHost()
  const panels = useContext(WorkspaceChatPanels)
  const chat = placement === "chat" ? panels?.calendar : null
  const delegated = placement !== "chat" && placement !== "sidebar" && Boolean(host?.hasAttribute("data-chat-calendar-slot"))
  const composerHost = placement === "sidebar" || chat ? null : host
  const { tutorialCalendarButtonCallout, onTutorialCalendarButtonComplete } =
    useAppShellCalendarActionRegistration()
  const [popupOpen, setCalendarOpen] = useState(false)
  const calendarOpen = chat?.expanded ?? popupOpen
  const [calendarHasOpened, setCalendarHasOpened] = useState(false)
  const [calendarView, setCalendarView] = useState<RoadmapCalendarView>()
  const calendarRegionId = useId()
  const [calendarRequest, setCalendarRequest] = useState(0)
  const handleCalendarOpenChange = useCallback((open: boolean) => {
    if (chat) {
      if (chat.expanded !== open) chat.toggle()
    } else {
      setCalendarOpen(open)
    }
    if (open) setCalendarHasOpened(true)
  }, [chat])

  useEffect(() => {
    if (placement === "sidebar" || delegated) return
    const open = (event: Event) => {
      if (!(event instanceof CustomEvent) || !Number.isFinite(event.detail?.at) || event.defaultPrevented) return
      event.preventDefault()
      const date = new Date(event.detail.at)
      setCalendarView({ month: date, selectedDate: date })
      setCalendarRequest(value => value + 1)
      handleCalendarOpenChange(true)
    }
    window.addEventListener(WORKSPACE_CALENDAR_OPEN, open)
    return () => window.removeEventListener(WORKSPACE_CALENDAR_OPEN, open)
  }, [placement, delegated, handleCalendarOpenChange])
  const tutorialCalendarButtonActive = tutorialCalendarButtonCallout !== null

  if (delegated || (placement === "composer" && !composerHost)) return null

  const handleCalendarTriggerClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (!onTutorialCalendarButtonComplete) {
      if (chat) handleCalendarOpenChange(!calendarOpen)
      return
    }

    event.preventDefault()
    event.stopPropagation()
    onTutorialCalendarButtonComplete()
  }

  const calendarTrigger = (
    <Button
      type="button"
      ref={chat?.register}
      id={chat?.buttonId}
      variant="ghost"
      size={placement === "sidebar" ? "default" : "icon"}
      aria-label={calendarOpen ? "Hide calendar" : "Show calendar"}
      aria-expanded={calendarOpen}
      aria-controls={chat ? (calendarOpen ? chat.panelId : undefined) : calendarRegionId}
      title={composerHost || chat ? undefined : calendarOpen ? "Hide calendar" : "Show calendar"}
      onClick={handleCalendarTriggerClick}
      className={cn(
        "relative",
        placement === "header" && !composerHost && "max-md:hidden",
        (composerHost || chat) && "size-8 rounded-lg text-foreground/80 hover:bg-background/80 [@media(pointer:coarse)]:size-11",
        placement === "sidebar" && "min-h-11 w-full justify-start gap-2 px-2",
        calendarOpen &&
          "bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground shadow-sm",
        tutorialCalendarButtonActive &&
          WORKSPACE_TUTORIAL_INVERSE_CONTROL_SURFACE_CLASSNAME
      )}
    >
      <CalendarDaysIcon className="h-4 w-4" aria-hidden />
      {placement === "sidebar" ? <span>Calendar</span> : null}
    </Button>
  )

  const tutorialCallout =
    tutorialCalendarButtonCallout ? (
      <WorkspaceTutorialCallout
        calloutId="workspace-canvas-viewport-controls:calendar-callout"
        mode="indicator"
        title={tutorialCalendarButtonCallout.title}
        instruction={tutorialCalendarButtonCallout.instruction}
        tapHereLabel="Open calendar"
        indicatorIconPosition="after"
        tooltipContentClassName={`${WORKSPACE_TUTORIAL_INVERSE_TOOLTIP_CLASSNAME} !px-2 !py-1`}
        indicatorSide="left"
        indicatorAnchorAlign="center"
        indicatorAnchorVerticalAlign="center"
        indicatorSideOffset={6}
      />
    ) : null
  const calendarButton = chat ? calendarTrigger : isMobile ? <DrawerTrigger asChild>{calendarTrigger}</DrawerTrigger> : <PopoverTrigger asChild>{calendarTrigger}</PopoverTrigger>
  const trigger = (
    <div className={cn("relative inline-flex", placement === "sidebar" && "w-full")}>
      {tutorialCallout}
      {(composerHost || chat) && !tutorialCalendarButtonActive
        ? <ComposerTooltip label="Calendar">{calendarButton}</ComposerTooltip>
        : calendarButton}
    </div>
  )
  const anchoredTrigger = composerHost ? createPortal(trigger, composerHost) : trigger

  // Closed overlays must unmount so they release their interaction layer.
  // Keep only the selected view here, outside the popup's lifecycle.
  const calendarBody = (calendarHasOpened || chat?.expanded) ? (
    <RoadmapCalendar
      key={calendarRequest}
      hideHeaderCopy
      compactHeaderControls
      initialView={calendarView}
      onViewChange={setCalendarView}
      onOpenParticle={() => handleCalendarOpenChange(false)}
    />
  ) : null

  if (chat) {
    return <>{trigger}{chat.expanded && panels?.calendarHost && createPortal(
      <div className="m-auto w-full max-w-[23.5rem] shrink-0" onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return
        event.preventDefault()
        handleCalendarOpenChange(false)
        chat.trigger?.focus({ preventScroll: true })
      }}>{calendarBody}</div>,
      panels.calendarHost
    )}</>
  }

  if (isMobile) {
    return (
      <Drawer
        open={calendarOpen}
        onOpenChange={handleCalendarOpenChange}
        handleOnly
      >
        {anchoredTrigger}

        {calendarHasOpened ? (
          <DrawerContent
            className={cn(
              "border-border/70 bg-background/98 h-[88dvh] max-h-[88dvh] overflow-hidden rounded-t-3xl p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl",
              "touch-pan-y overscroll-contain data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-[88dvh]"
            )}
          >
            <DrawerTitle className="sr-only">Workspace calendar</DrawerTitle>
            <DrawerDescription className="sr-only">
              Browse dates and scheduled events.
            </DrawerDescription>
            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-0 right-2 z-10 size-11 rounded-full"
                aria-label="Close calendar"
              >
                <XIcon aria-hidden />
              </Button>
            </DrawerClose>
            <div
              id={calendarRegionId}
              role="region"
              aria-label="Workspace calendar"
              className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-0"
            >
              {calendarBody}
            </div>
          </DrawerContent>
        ) : null}
      </Drawer>
    )
  }

  return (
    <Popover open={calendarOpen} onOpenChange={handleCalendarOpenChange}>
      {anchoredTrigger}

      {calendarHasOpened ? (
        <PopoverContent
          id={calendarRegionId}
          role="region"
          aria-label="Workspace calendar"
          side={composerHost ? "top" : "bottom"}
          align="end"
          sideOffset={8}
          collisionPadding={16}
          className="bg-background/95 data-[side=bottom]:slide-in-from-top-1 data-[state=closed]:zoom-out-98 data-[state=open]:zoom-in-98 w-[min(23.5rem,calc(100vw-1rem))] overflow-hidden rounded-[30px] border-0 p-0 shadow-none backdrop-blur-xl motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none"
        >
          {calendarBody}
        </PopoverContent>
      ) : null}
    </Popover>
  )
}
