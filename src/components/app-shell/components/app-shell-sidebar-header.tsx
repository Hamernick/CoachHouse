import type { ReactNode } from "react"
import { AppShellCalendarAction } from "./app-shell-calendar-action"
import XIcon from "lucide-react/dist/esm/icons/x"

import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { SidebarHeader, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { SidebarBrand } from "./sidebar-brand"

export function AppShellSidebarHeader({
  children,
  brandHref,
  showCalendar = false,
}: {
  children?: ReactNode
  brandHref: string
  showCalendar?: boolean
}) {
  const { state, setOpenMobile } = useSidebar()
  return (
    <SidebarHeader className="shrink-0 group-data-[collapsible=icon]:px-2 md:min-h-14">
      <div className="flex min-w-0 items-center justify-between gap-2 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-0">
        {children ?? <SidebarBrand href={brandHref} />}
        <SidebarTrigger
          className="hidden size-8 shrink-0 rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent md:inline-flex"
          aria-label="Toggle sidebar"
          aria-expanded={state === "expanded"}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 md:hidden"
          aria-label="Close menu"
          onClick={() => setOpenMobile(false)}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <div className="flex items-center justify-between px-2 pt-2 md:hidden [&>button]:size-11">
        <span className="text-muted-foreground text-xs">Appearance</span>
        <ThemeToggle />
      </div>
      {showCalendar ? (
        <div className="px-2 md:hidden">
          <AppShellCalendarAction placement="sidebar" />
        </div>
      ) : null}
    </SidebarHeader>
  )
}
