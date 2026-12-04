"use client"

import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MutableRefObject,
} from "react"
import type { OnMoveEnd, ReactFlowInstance } from "@xyflow/react"

import {
  normalizeWorkspaceCanvasViewportPreference,
  patchWorkspaceBoardUiPreferences,
  readWorkspaceBoardUiPreferences,
  type WorkspaceBoardUiPreferenceScope,
  type WorkspaceCanvasViewportPreference,
  WORKSPACE_CANVAS_VIEWPORT_LAYOUT_VERSION,
} from "../../workspace-board-ui-preferences"

type WorkspaceCanvasViewportPreferenceState = {
  loaded: boolean
  viewport: WorkspaceCanvasViewportPreference | null
}

export function useWorkspaceCanvasViewportPreferences({
  flowInstanceRef,
  isFlowReady,
  restoreOnMount = true,
  orgId,
  workspaceCanvasId,
  tutorialActive,
  viewerId,
}: {
  flowInstanceRef: MutableRefObject<ReactFlowInstance | null>
  isFlowReady: boolean
  restoreOnMount?: boolean
  orgId: string
  workspaceCanvasId?: string
  tutorialActive: boolean
  viewerId: string
}) {
  const uiPreferencesScope = useMemo<WorkspaceBoardUiPreferenceScope>(
    () => ({
      orgId,
      viewerId,
      workspaceCanvasId,
    }),
    [orgId, viewerId, workspaceCanvasId]
  )
  const [canvasViewportPreferenceState, setCanvasViewportPreferenceState] =
    useState<WorkspaceCanvasViewportPreferenceState>({
      loaded: false,
      viewport: null,
    })
  const [viewportZoom, setViewportZoom] = useState(1)

  useEffect(() => {
    const preferences = readWorkspaceBoardUiPreferences(uiPreferencesScope)
    const layoutMatches =
      preferences.canvasViewportLayoutVersion ===
      WORKSPACE_CANVAS_VIEWPORT_LAYOUT_VERSION
    const canvasViewport = layoutMatches ? preferences.canvasViewport : null
    if (canvasViewport) {
      setViewportZoom(canvasViewport.zoom)
    }
    if (!layoutMatches) {
      patchWorkspaceBoardUiPreferences(uiPreferencesScope, {
        canvasViewport: null,
        canvasViewportLayoutVersion: WORKSPACE_CANVAS_VIEWPORT_LAYOUT_VERSION,
      })
    }
    setCanvasViewportPreferenceState({
      loaded: true,
      viewport: canvasViewport,
    })
  }, [uiPreferencesScope])

  useEffect(() => {
    if (!restoreOnMount || !canvasViewportPreferenceState.loaded) return
    if (!canvasViewportPreferenceState.viewport) return
    if (tutorialActive) return
    if (!isFlowReady) return
    const flowInstance = flowInstanceRef.current
    if (!flowInstance) return

    beginWorkspaceCameraIntent(flowInstance)
    void flowInstance.setViewport(canvasViewportPreferenceState.viewport, {
      duration: 0,
    })
  }, [
    canvasViewportPreferenceState.loaded,
    canvasViewportPreferenceState.viewport,
    flowInstanceRef,
    isFlowReady,
    restoreOnMount,
    tutorialActive,
  ])

  const handleCanvasMoveEnd = useCallback<OnMoveEnd>(
    (_event, viewport) => {
      setViewportZoom(viewport.zoom)
      if (!canvasViewportPreferenceState.loaded) return
      if (tutorialActive) return
      const canvasViewport =
        normalizeWorkspaceCanvasViewportPreference(viewport)
      if (!canvasViewport) return

      patchWorkspaceBoardUiPreferences(uiPreferencesScope, {
        canvasViewport,
        canvasViewportLayoutVersion: WORKSPACE_CANVAS_VIEWPORT_LAYOUT_VERSION,
      })
    },
    [canvasViewportPreferenceState.loaded, tutorialActive, uiPreferencesScope]
  )

  return {
    handleCanvasMoveEnd,
    initialViewport: canvasViewportPreferenceState.loaded ? canvasViewportPreferenceState.viewport : undefined,
    viewportZoom,
    suppressInitialFit:
      !canvasViewportPreferenceState.loaded ||
      (!tutorialActive && canvasViewportPreferenceState.viewport !== null),
    uiPreferencesScope,
  }
}
