import { useEffect, useMemo, useRef, useState } from "react"

import {
  type WorkspaceCanvasTutorialPresentationMaskLayout,
  clampWorkspaceCanvasTutorialStepIndex,
  resolveWorkspaceCanvasTutorialVisibleCardIds,
} from "@/features/workspace-canvas-tutorial"

import type { WorkspaceBoardState } from "../../workspace-board-types"
import { type WorkspaceCardId } from "../../workspace-board-types"
import { useWorkspaceCanvasTutorialVisibility } from "./workspace-canvas-surface-v2-hooks"
import {
  resolveWorkspaceCanvasTutorialSceneBreakpoint,
  type WorkspaceCanvasTutorialSceneBreakpoint,
} from "./workspace-canvas-surface-v2-onboarding-scenes"
import {
  resolveWorkspaceCanvasTutorialRuntime,
  resolveWorkspaceCanvasTutorialSceneSignature,
} from "./workspace-canvas-surface-v2-tutorial-runtime"
import { resolveWorkspaceCanvasPresentationPlan } from "../runtime/workspace-canvas-presentation-engine"

function readViewportWidth() {
  return typeof window === "undefined" ? 1440 : window.innerWidth
}

function usePrefersReducedMotion() {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
    const updatePreference = () => {
      setPrefersReducedMotion(mediaQuery.matches)
    }

    updatePreference()
    mediaQuery.addEventListener("change", updatePreference)
    return () => mediaQuery.removeEventListener("change", updatePreference)
  }, [])

  return prefersReducedMotion
}

export function useWorkspaceCanvasTutorialScene({
  boardState,
  acceleratorModuleViewerOpen = false,
}: {
  boardState: WorkspaceBoardState
  onPrevious: () => void
  onNext: () => void
  acceleratorModuleViewerOpen?: boolean
}) {
  const [viewportWidth, setViewportWidth] = useState(readViewportWidth)
  const [tutorialLayoutAnimating, setTutorialLayoutAnimating] = useState(false)
  const previousSceneSignatureRef = useRef<string | null>(null)
  const previousStepIndexRef = useRef<number | null>(null)
  const previousBreakpointRef = useRef<WorkspaceCanvasTutorialSceneBreakpoint | null>(
    null,
  )
  const {
    tutorialActive,
    tutorialSelectedCardId,
    emptyStateMessage,
  } = useWorkspaceCanvasTutorialVisibility({
    boardState,
  })
  const prefersReducedMotion = usePrefersReducedMotion()
  const tutorialStepIndex = clampWorkspaceCanvasTutorialStepIndex(
    boardState.onboardingFlow.tutorialStepIndex,
  )
  const tutorialBreakpoint = useMemo<WorkspaceCanvasTutorialSceneBreakpoint>(
    () => resolveWorkspaceCanvasTutorialSceneBreakpoint(viewportWidth),
    [viewportWidth],
  )

  useEffect(() => {
    if (typeof window === "undefined") return

    const handleResize = () => {
      setViewportWidth(window.innerWidth)
    }

    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  useEffect(() => {
    if (!tutorialActive) {
      previousSceneSignatureRef.current = null
      previousStepIndexRef.current = null
      previousBreakpointRef.current = null
      setTutorialLayoutAnimating(false)
    }
  }, [tutorialActive])

  const tutorialSceneSignature = useMemo(
    () =>
      resolveWorkspaceCanvasTutorialSceneSignature({
        tutorialActive,
        tutorialStepIndex,
        openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
        breakpoint: tutorialBreakpoint,
      }),
    [
      boardState.onboardingFlow.openedTutorialStepIds,
      tutorialActive,
      tutorialBreakpoint,
      tutorialStepIndex,
    ],
  )
  const tutorialVisibleCardIds = useMemo(
    () =>
      resolveWorkspaceCanvasTutorialVisibleCardIds(
        tutorialStepIndex,
        boardState.onboardingFlow.openedTutorialStepIds,
      ) as WorkspaceCardId[],
    [
      boardState.onboardingFlow.openedTutorialStepIds,
      tutorialStepIndex,
    ],
  )

  const tutorialRuntime = useMemo(
    () => {
      if (!tutorialActive) {
        return null
      }

      return resolveWorkspaceCanvasTutorialRuntime({
        tutorialStepIndex,
        openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
        visibleCardIds: tutorialVisibleCardIds,
        existingNodes: boardState.nodes,
        breakpoint: tutorialBreakpoint,
        acceleratorModuleViewerOpen,
      })
    },
    [
      acceleratorModuleViewerOpen,
      boardState.nodes,
      boardState.onboardingFlow.openedTutorialStepIds,
      tutorialActive,
      tutorialBreakpoint,
      tutorialStepIndex,
      tutorialVisibleCardIds,
    ],
  )
  const tutorialTransitionPlan = useMemo(
    () =>
      resolveWorkspaceCanvasPresentationPlan({
        tutorialActive,
        previousStepIndex: previousStepIndexRef.current,
        tutorialStepIndex,
        openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
        prefersReducedMotion,
        tutorialNodeAttached: tutorialRuntime?.tutorialNodeAttached ?? false,
        tutorialSelectedCardId,
        visibleCardIds: tutorialVisibleCardIds,
      }),
    [
      boardState.onboardingFlow.openedTutorialStepIds,
      prefersReducedMotion,
      tutorialActive,
      tutorialRuntime?.tutorialNodeAttached,
      tutorialSelectedCardId,
      tutorialStepIndex,
      tutorialVisibleCardIds,
    ],
  )

  useEffect(() => {
    if (!tutorialActive || !tutorialSceneSignature) return

    const previousSignature = previousSceneSignatureRef.current

    previousSceneSignatureRef.current = tutorialSceneSignature
    previousStepIndexRef.current = tutorialStepIndex
    previousBreakpointRef.current = tutorialBreakpoint

    if (!previousSignature || previousSignature === tutorialSceneSignature) {
      return
    }

    setTutorialLayoutAnimating(false)
    return
  }, [
    tutorialActive,
    tutorialBreakpoint,
    tutorialSceneSignature,
    tutorialStepIndex,
    tutorialTransitionPlan,
  ])

  return {
    tutorialActive,
    tutorialSelectedCardId,
    tutorialNodeData: null,
    tutorialEdgeTargetId: tutorialRuntime?.tutorialEdgeTargetCardId ?? null,
    tutorialSceneCardPositionOverrides:
      tutorialRuntime?.cardPositionOverrides ?? null,
    tutorialScenePrimaryCardId: tutorialRuntime?.primaryCardId ?? null,
    tutorialSceneGuideGap: tutorialRuntime?.guideGap ?? 0,
    tutorialSceneBreakpoint: tutorialBreakpoint,
    tutorialSceneCameraViewport: tutorialRuntime?.cameraViewport
      ? {
          ...tutorialRuntime.cameraViewport,
          delayMs: tutorialTransitionPlan.cameraDelayMs,
          duration:
            tutorialTransitionPlan.cameraDurationMs > 0
              ? tutorialTransitionPlan.cameraDurationMs
              : tutorialRuntime.cameraViewport.duration,
        }
      : null,
    tutorialSceneNodeIds: tutorialRuntime?.sceneNodeIds ?? [],
    tutorialPresentationMaskLayout: null as WorkspaceCanvasTutorialPresentationMaskLayout | null,
    tutorialSceneSignature,
    tutorialLayoutAnimating,
    emptyStateMessage,
  }
}
