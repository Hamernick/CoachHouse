"use client"

import { WorkspaceCanvasChat } from "./workspace-canvas-chat"
import styles from "./workspace-dock.module.css"

import { useRef, type ReactNode, type Ref, type SetStateAction } from "react"
import {
  WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT,
} from "./workspace-canvas-overlay-drawer-state"

export function WorkspaceDrawerComposer({
  children,
  desktop = false,
  docked,
  composerRef,
  activeSnapPoint,
  onSnapChange,
}: {
  docked: boolean
  desktop?: boolean
  children: ReactNode
  composerRef: Ref<HTMLDivElement>
  activeSnapPoint: number | string | null
  onSnapChange: (value: SetStateAction<number | string | null>) => void
}) {
  const priorSnap = useRef<number | string | null>(null)
  return (
    <div
      ref={composerRef}
      data-workspace-canvas-occluder
      className={desktop ? styles.composerShell : "shrink-0"}
      onFocusCapture={(event) => {
        if (desktop) return
        if (!(event.target instanceof HTMLTextAreaElement)) return
        if (!event.currentTarget.contains(event.relatedTarget))
          priorSnap.current = activeSnapPoint
        onSnapChange(WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT)
      }}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          !(event.target instanceof HTMLTextAreaElement)
        )
          return
        if (desktop) return
        event.stopPropagation()
        event.target.blur()
        onSnapChange(
          priorSnap.current ?? WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT
        )
      }}
    >
      <WorkspaceCanvasChat docked={docked}>{children}</WorkspaceCanvasChat>
    </div>
  )
}
