"use client"

import type { ReactNode, RefObject } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

import styles from "./workspace-dock.module.css"
import type { WorkspaceDrawerTabsProps } from "./workspace-drawer-content-types"

export function WorkspaceCanvasOrganizationButton({
  organizationEditorData,
  tab,
  drawerCollapsed,
  bodyOverride,
  handleTabChange,
  triggerRef,
  embedded = false,
  inTopRail = false,
  keepVisible = false,
  particleNavigation,
}: { triggerRef?: RefObject<HTMLButtonElement | null>; embedded?: boolean; inTopRail?: boolean; keepVisible?: boolean; particleNavigation?: ReactNode } & Pick<WorkspaceDrawerTabsProps, "organizationEditorData" | "tab" | "drawerCollapsed" | "bodyOverride" | "handleTabChange">) {
  const profile = organizationEditorData.initialProfile
  const name = profile.name?.trim() || "Organization"
  const initials = name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()
  const selected = tab === "organization" && !bodyOverride
  const expanded = selected && !drawerCollapsed

  const morphing = expanded && !keepVisible

  const organization = (
    <Button
      ref={triggerRef}

      type="button"
      variant="ghost"
      data-workspace-organization-trigger="true"
      data-setup-guide-tab="organization"
      data-state={selected ? "active" : "inactive"}
      aria-label={`Open organization: ${name}`}
      aria-expanded={expanded}
      aria-hidden={morphing || undefined}
      tabIndex={morphing ? -1 : undefined}
      data-morph-open={morphing}
      title={name}
      onClick={() => handleTabChange("organization")}
      className={`${styles.organizationTrigger} nodrag nopan pointer-events-auto h-[42px] justify-start gap-2 py-1 pr-3 pl-1 text-left hover:bg-muted focus-visible:ring-2 motion-reduce:transition-none ${inTopRail ? `${styles.organizationTriggerRail} canvas-glass canvas-planning-material border` : embedded ? `${styles.organizationTriggerEmbedded} canvas-glass canvas-planning-material border transition-[background-color] duration-180 ease-out after:absolute after:inset-x-0 after:-inset-y-1.5 md:after:hidden` : "absolute top-2 left-2 w-fit rounded-full canvas-glass border transition-[background-color,box-shadow] after:absolute after:-inset-1.5 md:after:hidden"}`}
    >
      <Avatar className="size-8 rounded-full">
        <AvatarImage src={profile.logoUrl ?? undefined} alt="" className="object-cover" />
        <AvatarFallback className="rounded-full bg-muted text-xs font-medium text-foreground">{initials}</AvatarFallback>
      </Avatar>
      <span className={`${styles.organizationName} line-clamp-2 min-w-0 whitespace-normal break-words text-sm font-medium leading-4`}>{name}</span>
    </Button>
  )

  if (!inTopRail || !particleNavigation) return organization

  return (
    <div className="relative flex min-w-0 max-w-full">
      {organization}
      {!expanded && particleNavigation}
    </div>
  )
}
