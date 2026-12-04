"use client"

import { useCallback, useLayoutEffect, useState, type RefObject, type SetStateAction } from "react"
import type { WorkspaceCanvasDrawerTab } from "./workspace-canvas-overlay-drawer-tabs"
import { resolveWorkspaceContentWindowGeometry } from "./workspace-content-window-geometry"
import {
  isWorkspaceDataDrawerFullscreenSnapPoint,
  WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT,
} from "./workspace-canvas-overlay-drawer-state"

export function useWorkspaceContentWindow({
  enabled,
  tab,
  canvasWidth,
  canvasHeight,
  dockHeight,
  activeSnapPoint,
  onSnap,
  leaveParticle,
  navigationRef,
  tabsListRef,
}: {
  enabled: boolean
  tab?: WorkspaceCanvasDrawerTab
  canvasWidth: number
  canvasHeight: number
  dockHeight: number
  activeSnapPoint: number | string | null
  onSnap: (snap: SetStateAction<number | string | null>) => void
  leaveParticle: (onAccepted?: () => void) => boolean
  navigationRef: RefObject<HTMLDivElement | null>
  tabsListRef: RefObject<HTMLDivElement | null>
}) {
  const [{ topInset, organizationTopInset }, setNavigationInsets] = useState<{ topInset: number; organizationTopInset?: number }>({ topInset: 8 })
  useLayoutEffect(() => {
    if (!enabled) return
    const navigation = navigationRef.current
    const surface = navigation?.closest<HTMLElement>(".workspace-layout-surface")
    if (!navigation || !surface) return
    const organization = navigation.querySelector<HTMLElement>("[data-workspace-organization-trigger]")
    const measure = () => {
      const bounds = navigation.getBoundingClientRect()
      const organizationBounds = organization?.getBoundingClientRect()
      // Keep the last visible measurement while fullscreen hides navigation.
      if (!bounds.height && !organizationBounds?.height) return
      const bottom = Math.max(bounds.bottom, organizationBounds?.bottom ?? 0) - surface.getBoundingClientRect().top
      const nextTop = Math.max(8, Math.ceil(bottom) + 8)
      const nextOrganizationTop = getComputedStyle(navigation).getPropertyValue("--workspace-rail-joined").trim() === "1" ? nextTop : undefined
      setNavigationInsets(previous => previous.topInset === nextTop && previous.organizationTopInset === nextOrganizationTop
        ? previous : { topInset: nextTop, organizationTopInset: nextOrganizationTop })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(navigation)
    if (organization) observer.observe(organization)
    observer.observe(surface)
    return () => observer.disconnect()
  }, [enabled, canvasWidth, canvasHeight, activeSnapPoint, navigationRef])
  const maximized = isWorkspaceDataDrawerFullscreenSnapPoint(activeSnapPoint)
  const geometry = enabled
    ? resolveWorkspaceContentWindowGeometry({
        canvasWidth,
        canvasHeight,
        dockHeight,
        topInset,
        organizationTopInset,
        maximized,
        tab,
      })
    : null
  const getNavigationTrigger = useCallback(() => {
    const list = tabsListRef.current
    const accelerator = tab === "accelerator" ? navigationRef.current?.closest(".workspace-layout-surface")
      ?.querySelector<HTMLButtonElement>('[data-managed-composer] button[data-setup-guide-tab="accelerator"]') : null
    return accelerator ?? list?.querySelector<HTMLButtonElement>('[role="tab"][data-state="active"]') ??
      list?.parentElement?.querySelector<HTMLButtonElement>(
        "[data-workspace-data-drawer-fullscreen-trigger]"
      )
  }, [tab, navigationRef, tabsListRef])
  const getAnchorRect = useCallback(() => {
    const organization = document.querySelector<HTMLElement>(
      '[data-workspace-organization-trigger][data-state="active"]'
    )
    return (getNavigationTrigger() ?? organization)?.getBoundingClientRect() ?? null
  }, [getNavigationTrigger])
  const onMinimize = () => {
    onSnap(WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT)
    // The accepted destination owns return focus; never focus hidden content.
    requestAnimationFrame(() => {
      const organization = document.querySelector<HTMLButtonElement>(
        '[data-workspace-organization-trigger][data-state="active"]'
      )
      const returnTarget = getNavigationTrigger() ?? organization ?? document.querySelector<HTMLButtonElement>(
        '[data-workspace-composer-action][aria-label="Add Particle"]'
      ) ?? Array.from(
        document.querySelectorAll<HTMLButtonElement>('[data-sidebar="trigger"]')
      ).find((button) => button.getBoundingClientRect().width > 0)
      returnTarget?.focus({ preventScroll: true })
    })
  }
  return {
    geometry,
    topInset,
    organizationTopInset,
    resolvePreferredGeometry: (preferredWidth: number) => enabled
      ? resolveWorkspaceContentWindowGeometry({ canvasWidth, canvasHeight, dockHeight, topInset, organizationTopInset, maximized, tab, preferredWidth })
      : null,
    presentation: tab === "organization" ? "sidebar" as const : "window" as const,
    getAnchorRect,
    maximized,
    onMinimize,
    onClose: () => {
      if (leaveParticle(onMinimize)) onMinimize()
    },
    onToggleMaximize: () =>
      onSnap(
        maximized
          ? WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT
          : WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT
      ),
  }
}
