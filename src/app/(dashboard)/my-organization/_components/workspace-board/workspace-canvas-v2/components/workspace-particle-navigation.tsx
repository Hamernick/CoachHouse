"use client"

import { Menu, SidebarMenuMobileBadgeCutout, X } from "@openai/apps-sdk-ui/components/Icon"
import { motion } from "motion/react"
import { groupFor, homeGroup, starterCards } from "../../workspace-dashboard-layout"
import { DashboardContext } from "./workspace-dashboard-context"
import { useContext, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import type { Particle } from "@/features/workspace-particles/client"
import { WORKSPACE_SURFACE_MOTION } from "@/lib/workspace-canvas/surface-motion"
import {
  readWorkspaceReducedMotion,
  subscribeWorkspaceReducedMotion,
  workspaceReducedMotionServerSnapshot,
} from "./workspace-content-window-motion"
import { useParticleNavigationUpdates } from "./use-particle-navigation-updates"
import { WorkspaceParticleNavigationList } from "./workspace-particle-navigation-list"
import styles from "./workspace-particle-navigation.module.css"

export type WorkspaceParticleNavigationItem = Pick<Particle, "id" | "title" | "type" | "revision" | "createdAt" | "updatedAt" | "responsibility">

const COMPACT_CANVAS_WIDTH = 640

export function WorkspaceParticleNavigation({ tools = [], focusDashboard, workspaceName, items, activeId, inspectorId, scope, revision, allParticles, viewerId, memberships, loading, onFocusOrganization, onNavigate }: {
  viewerId: string
  memberships?: ReadonlyMap<string, readonly { proposalId?: string; value: NonNullable<Particle["responsibility"]> }[]>
  allParticles: readonly Pick<Particle, "id" | "revision" | "createdAt" | "updatedAt">[] | undefined
  scope: string
  revision: number | undefined
  inspectorId?: string | null
  tools?: readonly { id: string; title: string; visible: boolean }[]
  focusDashboard?: (ids: readonly string[]) => boolean
  workspaceName?: string
  items: readonly WorkspaceParticleNavigationItem[]
  activeId: string | null
  loading?: boolean
  onFocusOrganization?: () => boolean
  onNavigate: (id: string, ignoredOccluder?: Element) => boolean
}) {
  const rows = useMemo(() => onFocusOrganization
    ? [...items, { id: "organization-overview", title: "Organization", type: "organization" }]
      .sort((a, b) => a.title.localeCompare(b.title))
    : items, [items, onFocusOrganization])
  const { layout } = useContext(DashboardContext)
  const sections = new Map<string, { title: string; rows: { id: string; title: string; type: string }[] }>()
  const all = [...rows,
    ...tools.filter(tool => tool.visible && tool.id !== "organization-overview").map(tool => ({ ...tool, type: "tool" }))]
  for (const row of all) {
    const group = groupFor(layout, row.id)
    const key = group?.id ?? ""
    const section = sections.get(key) ?? { title: group?.title ?? "", rows: [] }
    section.rows.push(row)
    sections.set(key, section)
  }
  const updates = useMemo(() => {
    const assigned = (role: Particle["responsibility"]) =>
      role?.ownerId === viewerId || Boolean(role?.contributorIds.includes(viewerId))
    return items.map(item => ({
      ...item,
      assignedToViewer: assigned(item.responsibility) ||
        Boolean(memberships?.get(item.id)?.some(scope => !scope.proposalId && assigned(scope.value))),
    }))
  }, [items, memberships, viewerId])
  const { unread, markRead } = useParticleNavigationUpdates(scope, revision, allParticles, updates, activeId, inspectorId)
  const [open, setOpen] = useState(false)
  const listId = useId()
  const anchorRef = useRef<HTMLDivElement>(null)
  const controlRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  const reduced = useSyncExternalStore(
    subscribeWorkspaceReducedMotion, readWorkspaceReducedMotion, workspaceReducedMotionServerSnapshot
  )

  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    controlRef.current?.focus({ preventScroll: true })
  }, [open])

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const canvas = anchor?.closest(".workspace-layout-surface")
    if (!anchor || !canvas) return
    const measure = () => {
      const available = canvas.getBoundingClientRect().bottom - anchor.getBoundingClientRect().top - 8
      anchor.style.setProperty("--particle-navigation-room", `${Math.max(0, Math.floor(available))}px`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    if (anchor.parentElement) observer.observe(anchor.parentElement)
    measure()
    return () => observer.disconnect()
  }, [open])

  function close() {
    setOpen(false)
  }

  function navigate(id: string) {
    const anchor = anchorRef.current
    const width = anchor?.closest(".workspace-layout-surface")?.clientWidth ?? window.innerWidth
    const compact = width < COMPACT_CANVAS_WIDTH
    if (starterCards.some(card => card.id === id) || tools.some(tool => tool.id === id && id !== "organization-overview")) {
      if (focusDashboard?.([id]) && compact) close()
      return
    }
    if (id === "organization-overview" && onFocusOrganization) {
      if (onFocusOrganization() && compact) close()
      return
    }
    if (!onNavigate(id, compact ? anchor ?? undefined : undefined)) return
    markRead(id)
    if (compact) close()
  }

  return (
    <div
      ref={anchorRef}
      className={styles.anchor}
      data-workspace-canvas-occluder={open || undefined}
      onKeyDown={event => {
        if (event.key !== "Escape" || !open || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <motion.div
        layout={!reduced}
        initial={false}
        transition={{ layout: WORKSPACE_SURFACE_MOTION.spring }}
        style={{ borderRadius: open ? 24 : 999 }}
        className={styles.surface}
        data-workspace-particle-navigation
        data-state={open ? "open" : "closed"}
      >
        <motion.div
          aria-hidden
          className="canvas-glass canvas-planning-material pointer-events-none absolute inset-0 rounded-[inherit] border"
          initial={false}
          animate={{ opacity: open ? 1 : 0 }}
          transition={reduced ? { duration: 0 } : open
            ? WORKSPACE_SURFACE_MOTION.enterOpacity
            : WORKSPACE_SURFACE_MOTION.exitOpacity}
        />
        <motion.div layout={!reduced && "position"} className={styles.headerSlot}>
          {open ? (
            <header className={styles.header}>
              {workspaceName && <h2 className={styles.title} title={workspaceName}><Button type="button" variant="ghost" className="h-auto max-w-full truncate px-1 py-0 font-semibold" onClick={() => {
                if (!focusDashboard?.(sections.get(homeGroup.id)?.rows.map(row => row.id) ?? starterCards.map(card => card.id))) return
                if ((anchorRef.current?.parentElement?.closest(".workspace-layout-surface")?.clientWidth ?? Infinity) < COMPACT_CANVAS_WIDTH) close()
              }}>{workspaceName}</Button></h2>}
              <Button
                ref={controlRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close particles menu"
                className={styles.closeButton}
                onClick={close}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </header>
          ) : (
            <Button
              ref={controlRef}
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Menu"
              aria-description={unread.size ? "New or updated particles" : undefined}
              aria-expanded={false}
              aria-controls={listId}
              data-workspace-canvas-menu
              className="relative canvas-glass canvas-planning-material size-9 rounded-full border [@media(pointer:coarse)]:size-11"
              onClick={() => setOpen(true)}
            >
              {unread.size ? <SidebarMenuMobileBadgeCutout aria-hidden className="size-4" /> : <Menu aria-hidden className="size-4" />}
            </Button>
          )}
        </motion.div>
        <motion.nav layout={!reduced && "position"} id={listId} aria-label="Canvas particles" hidden={!open} className={styles.list}>
          {sections.size > 0 ? [...sections].map(([id, section]) => (
            <section key={id} aria-label={section.title || undefined}>
              {section.title && <Button type="button" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground"
                onClick={() => {
                  if (!focusDashboard?.(section.rows.map(row => row.id))) return
                  if ((anchorRef.current?.closest(".workspace-layout-surface")?.clientWidth ?? Infinity) < COMPACT_CANVAS_WIDTH) close()
                }}>{section.title}</Button>}
              <WorkspaceParticleNavigationList key={scope} scope={id ? scope + ":" + id : scope} rows={section.rows} activeId={activeId}
                unread={unread} navigate={navigate} reduced={reduced} />
            </section>
          )) : (
            <p className={styles.empty}>{loading ? "Loading particles…" : "No particles on this canvas."}</p>
          )}
        </motion.nav>
      </motion.div>
    </div>
  )
}
