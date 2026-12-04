"use client"
import { useCallback, useLayoutEffect, useRef } from "react"
import type { Particle } from "@/features/workspace-particles"
import {
  WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT,
  WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT,
} from "./workspace-canvas-overlay-drawer-state"

export function particleOpensFullscreen(particle: Particle | null | undefined, sharing: boolean) {
  return Boolean(particle && (sharing || (particle.type === "activity" && particle.data.widget?.kind === "data_view")))
}

export function useWorkspaceParticleDrawerRequest(
  id: string | null | undefined,
  key: number | undefined,
  onSnap: (value: number | string | null) => void,
  fullscreen = false
) {
  const retainOnClear = useRef(false)
  const previous = useRef<string | null>(null)
  useLayoutEffect(() => {
    const selection = `${id ?? ""}:${key ?? 0}`
    if (selection === previous.current) return
    previous.current = selection
    if (!key) return
    if (!id && retainOnClear.current) {
      retainOnClear.current = false
      return
    }
    retainOnClear.current = false
    const openSnap = fullscreen ? WORKSPACE_DATA_DRAWER_FULL_SNAP_POINT : WORKSPACE_DATA_DRAWER_DEFAULT_SNAP_POINT
    onSnap(id ? openSnap : WORKSPACE_DATA_DRAWER_COLLAPSED_SNAP_POINT)
  }, [id, key, onSnap, fullscreen])
  return useCallback(() => {
    retainOnClear.current = true
  }, [])
}
