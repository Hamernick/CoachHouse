"use client"

import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { useCallback, type MutableRefObject } from "react"
import type { ReactFlowInstance } from "@xyflow/react"

import { WORKSPACE_CANVAS_V2_ZOOM_PUNCH_MS } from "./workspace-canvas-surface-v2-config"
import { resolveWorkspaceCanvasCameraDuration } from "../runtime/workspace-canvas-viewport-command"

export function useWorkspaceCanvasViewportControls(
  flowInstanceRef: MutableRefObject<ReactFlowInstance | null>
) {
  const handleZoomIn = useCallback(() => {
    if (flowInstanceRef.current) beginWorkspaceCameraIntent(flowInstanceRef.current)
    void flowInstanceRef.current?.zoomIn({
      duration: resolveWorkspaceCanvasCameraDuration(
        WORKSPACE_CANVAS_V2_ZOOM_PUNCH_MS
      ),
    })
  }, [flowInstanceRef])

  const handleZoomOut = useCallback(() => {
    if (flowInstanceRef.current) beginWorkspaceCameraIntent(flowInstanceRef.current)
    void flowInstanceRef.current?.zoomOut({
      duration: resolveWorkspaceCanvasCameraDuration(
        WORKSPACE_CANVAS_V2_ZOOM_PUNCH_MS
      ),
    })
  }, [flowInstanceRef])

  return {
    handleZoomIn,
    handleZoomOut,
  }
}
