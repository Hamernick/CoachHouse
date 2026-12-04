import { useEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { Skeleton } from "@/components/ui/skeleton"
import { AppShellCalendarAction } from "./app-shell-calendar-action"

import MenuIcon from "lucide-react/dist/esm/icons/menu"
import PanelRightCloseIcon from "lucide-react/dist/esm/icons/panel-right-close"
import PanelRightOpenIcon from "lucide-react/dist/esm/icons/panel-right-open"

import { NotificationsMenu } from "@/components/notifications/notifications-menu"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { useSidebar } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

import { RIGHT_RAIL_ID } from "../constants"
import { useRightRailPresence } from "../right-rail"

type AppShellHeaderProps = {
  canvasMenuHost?: HTMLSpanElement | null
  workspaceCanvas?: boolean
  workspace?: boolean
  showGlobalSearch?: boolean
  breadcrumbs?: ReactNode
  hasUser: boolean
  notificationIdentity?: string | null
  onboardingLocked: boolean
  rightOpen: boolean
  onRightOpenChange: (open: boolean) => void
}

export function AppShellHeader({
  workspaceCanvas,
  canvasMenuHost,
  workspace,
  showGlobalSearch,
  breadcrumbs,
  hasUser,
  notificationIdentity,
  onboardingLocked,
  rightOpen,
  onRightOpenChange,
}: AppShellHeaderProps) {
  const hasRightRail = useRightRailPresence()
  const { isMobile, openMobile, toggleSidebar } = useSidebar()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const wasMobileMenuOpen = useRef(false)
  useEffect(() => {
    if (isMobile && wasMobileMenuOpen.current && !openMobile) {
      const frame = requestAnimationFrame(() => menuButtonRef.current?.focus())
      wasMobileMenuOpen.current = false
      return () => cancelAnimationFrame(frame)
    }
    wasMobileMenuOpen.current = openMobile
  }, [isMobile, openMobile])
  const hasBreadcrumbs = Boolean(breadcrumbs)
  const isCompactMobileHeader = isMobile && onboardingLocked
  const toggleButtonClass =
    "hidden size-8 rounded-md md:inline-flex border border-[color:var(--shell-border)] bg-transparent text-muted-foreground shadow-none transition-colors hover:bg-foreground/5 hover:text-foreground"

  const detailsToggle = hasRightRail ? (
    <Button
      variant="ghost"
      size="icon"
      className={toggleButtonClass}
      aria-controls={RIGHT_RAIL_ID}
      aria-expanded={rightOpen}
      onClick={() => onRightOpenChange(!rightOpen)}
    >
      {rightOpen ? (
        <PanelRightCloseIcon className="h-4 w-4" />
      ) : (
        <PanelRightOpenIcon className="h-4 w-4" />
      )}
      <span className="sr-only">Toggle details panel</span>
    </Button>
  ) : null

  const mobileMenu = (
    <Button
      ref={menuButtonRef}
      variant="ghost"
      size="icon"
      className={cn(
        "size-11 shrink-0 touch-manipulation md:hidden",
        workspaceCanvas && "canvas-glass canvas-planning-material rounded-full border",
        workspaceCanvas && !canvasMenuHost && "absolute top-2 right-2 z-30"
      )}
      aria-label={workspaceCanvas ? "Open app navigation" : "Menu"}
      data-sidebar="trigger"
      aria-expanded={openMobile}
      onClick={toggleSidebar}
    >
      <MenuIcon />
    </Button>
  )

  if (workspaceCanvas) {
    const navigation = <>
      {mobileMenu}
      {hasRightRail && <div className={cn("hidden md:block", !canvasMenuHost && "absolute top-16 right-2 z-30")}>{detailsToggle}</div>}
    </>
    return (
      <>
        {canvasMenuHost ? createPortal(navigation, canvasMenuHost) : navigation}
        <AppShellCalendarAction placement="composer" />
      </>
    )
  }

  return (
    <header className="text-muted-foreground flex shrink-0 flex-col bg-[var(--shell-bg)] text-sm">
      <div
        className={cn(
          "flex min-h-16 min-w-0 items-center py-2 pr-1 pl-[var(--shell-content-pad)] md:h-14 md:min-h-14 md:py-0 md:pr-[var(--shell-content-pad)]",
          isCompactMobileHeader && "min-h-12 py-1.5"
        )}
      >
        <div
          className={cn(
            "grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            {mobileMenu}
            {hasBreadcrumbs ? (
              <div
                id="site-header-title"
                className="min-w-0 flex-1 overflow-hidden"
              >
                {breadcrumbs}
              </div>
            ) : null}
          </div>
          <div
            id="site-header-actions-center"
            className="hidden min-w-0 items-center overflow-hidden md:flex md:justify-end lg:justify-center"
          />
          <div
            className={cn(
              "flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-1 md:flex-nowrap [&_button]:max-md:min-h-11 [&_button]:max-md:min-w-11"
            )}
          >
            {workspace && detailsToggle}
            <div
              id="site-header-actions-right"
              className={workspace ? "contents" : "flex flex-wrap items-center gap-1 empty:hidden md:flex-nowrap"}
            />
            <div id="site-header-actions-search" className="flex items-center empty:hidden">
              {showGlobalSearch && <Skeleton aria-hidden className="hidden size-9 rounded-md only:block max-md:size-11 motion-reduce:animate-none" />}
            </div>
            {hasUser && !onboardingLocked ? (
              <AppShellCalendarAction placement={workspace ? "composer" : "header"} />
            ) : null}
            {hasUser && !isCompactMobileHeader ? <NotificationsMenu key={notificationIdentity} /> : null}
            {!hasUser && <div className="hidden items-center md:flex">
              <ThemeToggle />
            </div>}
            {!hasUser ? (
              <Button
                variant="outline"
                size="sm"
                asChild
                className="border-[color:var(--shell-border)] bg-transparent max-md:min-h-11 max-md:min-w-11 touch-manipulation"
              >
                <Link href="/login">Sign in</Link>
              </Button>
            ) : null}
            {!workspace && detailsToggle}
          </div>
        </div>
      </div>
      <div
        id="site-header-subnav"
        className="border-t border-[color:var(--shell-border)] bg-[var(--shell-bg)] empty:hidden"
      />
    </header>
  )
}
