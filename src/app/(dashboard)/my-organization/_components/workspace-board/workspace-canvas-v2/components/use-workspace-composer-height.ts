"use client"

import { useLayoutEffect, useMemo, useState } from "react"

import {
  WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT,
} from "./workspace-canvas-overlay-drawer-state"

// The collapsed detent includes the actual composer: wrapped input, errors and
// the bottom safe area must never push the send control below the sheet.
export function useWorkspaceComposerHeight(docked: boolean) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [height, setHeight] = useState(58)
  const [chrome, setChrome] = useState({ header: 8, total: 10, navigation: 42 })
  useLayoutEffect(() => {
    if (!element) return
    let target: Element = element
    const measure = () => {
      setHeight(Math.ceil(target.getBoundingClientRect().height))
      const style = getComputedStyle(element)
      const header =
        parseFloat(style.getPropertyValue("--workspace-dock-padding-top")) ||
        8
      const navigation = parseFloat(style.getPropertyValue("--workspace-navigation-height")) || 42
      setChrome((current) =>
        current.header === header && current.total === header + 2 && current.navigation === navigation
          ? current
          : { header, total: header + 2, navigation }
      )
    }
    const observer = new ResizeObserver(measure)
    // The dock wrapper uses display: contents. Observe the actual input surface,
    // including when the loading placeholder gives way to the editable form.
    const sync = () => {
      const next = docked ? element.querySelector("[data-managed-composer]") ?? element : element
      if (target !== next) observer.unobserve(target)
      target = next
      observer.observe(target)
      measure()
    }
    sync()
    const replacements = new MutationObserver(() => {
      if (target === element || !element.contains(target)) sync()
    })
    if (docked) replacements.observe(element, { childList: true, subtree: true })
    const pointer = window.matchMedia("(pointer: coarse)")
    pointer.addEventListener("change", measure)
    return () => {
      replacements.disconnect()
      observer.disconnect()
      pointer.removeEventListener("change", measure)
    }
  }, [element, docked])
  // Measure the input-mode-specific chrome; preserve the floating clearance.
  const composerPeek = `${chrome.total + 32 + height}px`
  const composerSnaps = useMemo(
    () => [
      composerPeek,
      WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT,
      WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT,
    ],
    [composerPeek]
  )
  return {
    chrome,
    composerRef: setElement,
    composerHeight: height,
    // Navigation is measured above the window; only the composer remains below.
    windowDockHeight: height + 2,
    composerPeek,
    composerSnaps,
  }
}
