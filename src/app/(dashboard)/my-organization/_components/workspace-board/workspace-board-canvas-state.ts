"use client"

import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react"
import { toast } from "sonner"

import {
  clampWorkspaceCanvasTutorialStepIndex,
  isWorkspaceCanvasTutorialGatedStep,
  isWorkspaceCanvasTutorialFinalStep,
  resolveWorkspaceCanvasTutorialStep,
} from "@/features/workspace-canvas-tutorial"

import {
  resetWorkspaceCanvasTutorialAction,
  saveWorkspaceBoardStateAction,
} from "../../_lib/workspace-actions"
import { reconcileWorkspaceBoardSaveResult } from "../../_lib/workspace-board-state-persistence"
import {
  isBoardStateContentEqual,
  type WorkspaceCardFocusRequest,
} from "./workspace-board-canvas-helpers"
import {
  logWorkspaceBoardDebug,
  summarizeWorkspaceBoardVisibility,
} from "./workspace-board-debug"
import {
  applyWorkspaceTutorialSnapshot,
  buildRestartedWorkspaceTutorialBoardState,
} from "./workspace-board-onboarding-flow"
import { resolveWorkspaceJourneyGuideState } from "./workspace-board-journey"
import type {
  WorkspaceBoardAcceleratorState,
  WorkspaceBoardState,
  WorkspaceCollaborationInvite,
  WorkspaceSeedData,
} from "./workspace-board-types"

export function useWorkspaceBoardJourneyGuideState({
  seed,
  acceleratorState,
  acceleratorStepNodeVisible,
}: {
  seed: WorkspaceSeedData
  acceleratorState: WorkspaceBoardAcceleratorState
  acceleratorStepNodeVisible: boolean
}) {
  return useMemo(
    () =>
      resolveWorkspaceJourneyGuideState({
        seed,
        acceleratorState,
        acceleratorStepNodeVisible,
      }),
    [acceleratorState, acceleratorStepNodeVisible, seed]
  )
}

export function useWorkspaceRightRailCurrentUser(seed: WorkspaceSeedData) {
  return useMemo(
    () => ({
      id: seed.viewerId,
      name: seed.viewerName,
      avatarUrl: seed.viewerAvatarUrl,
    }),
    [seed.viewerAvatarUrl, seed.viewerId, seed.viewerName]
  )
}

export function buildPreviousWorkspaceTutorialFlowState(
  flowState: WorkspaceBoardState["onboardingFlow"]
) {
  const tutorialStepIndex = clampWorkspaceCanvasTutorialStepIndex(
    flowState.tutorialStepIndex - 1
  )
  const tutorialStep = resolveWorkspaceCanvasTutorialStep(tutorialStepIndex)
  const openedTutorialStepIds = isWorkspaceCanvasTutorialGatedStep(tutorialStep)
    ? flowState.openedTutorialStepIds.filter(
        (stepId) => stepId !== tutorialStep.id
      )
    : flowState.openedTutorialStepIds

  return {
    ...flowState,
    active: true,
    tutorialStepIndex,
    openedTutorialStepIds,
    updatedAt: new Date().toISOString(),
  }
}

export function buildOpenedWorkspaceTutorialFlowState(
  flowState: WorkspaceBoardState["onboardingFlow"]
) {
  const tutorialStepIndex = clampWorkspaceCanvasTutorialStepIndex(
    flowState.tutorialStepIndex
  )
  const currentStepId = resolveWorkspaceCanvasTutorialStep(tutorialStepIndex).id
  const openedTutorialStepIds = flowState.openedTutorialStepIds.includes(
    currentStepId
  )
    ? flowState.openedTutorialStepIds
    : [...flowState.openedTutorialStepIds, currentStepId]
  const acknowledgedTutorialStepIds =
    flowState.acknowledgedTutorialStepIds.includes(currentStepId)
      ? flowState.acknowledgedTutorialStepIds
      : [...flowState.acknowledgedTutorialStepIds, currentStepId]

  return {
    ...flowState,
    active: true,
    tutorialStepIndex,
    openedTutorialStepIds,
    acknowledgedTutorialStepIds,
    updatedAt: new Date().toISOString(),
  }
}

export function useWorkspaceBoardTutorialNavigation({
  currentTutorialStepIndex,
  setBoardState,
  onCompleteTutorial,
  onRestart,
}: {
  currentTutorialStepIndex: number
  setBoardState: Dispatch<SetStateAction<WorkspaceBoardState>>
  onCompleteTutorial: () => void
  onRestart?: () => void
}) {
  const handleTutorialPrevious = useCallback(() => {
    setBoardState((previous) =>
      applyWorkspaceTutorialSnapshot(previous, {
        ...buildPreviousWorkspaceTutorialFlowState(previous.onboardingFlow),
      })
    )
  }, [setBoardState])

  const handleTutorialNext = useCallback(() => {
    if (isWorkspaceCanvasTutorialFinalStep(currentTutorialStepIndex)) {
      onCompleteTutorial()
      return
    }

    setBoardState((previous) => {
      const stepIndex = clampWorkspaceCanvasTutorialStepIndex(
        previous.onboardingFlow.tutorialStepIndex
      )
      const currentStepId = resolveWorkspaceCanvasTutorialStep(stepIndex).id
      const acknowledgedTutorialStepIds =
        previous.onboardingFlow.acknowledgedTutorialStepIds.includes(
          currentStepId
        )
          ? previous.onboardingFlow.acknowledgedTutorialStepIds
          : [
              ...previous.onboardingFlow.acknowledgedTutorialStepIds,
              currentStepId,
            ]

      return applyWorkspaceTutorialSnapshot(previous, {
        ...previous.onboardingFlow,
        active: true,
        tutorialStepIndex: clampWorkspaceCanvasTutorialStepIndex(stepIndex + 1),
        acknowledgedTutorialStepIds,
        updatedAt: new Date().toISOString(),
      })
    })
  }, [currentTutorialStepIndex, onCompleteTutorial, setBoardState])

  const handleTutorialShortcutOpened = useCallback(() => {
    setBoardState((previous) => {
      const stepIndex = clampWorkspaceCanvasTutorialStepIndex(
        previous.onboardingFlow.tutorialStepIndex
      )
      const currentStepId = resolveWorkspaceCanvasTutorialStep(stepIndex).id

      if (
        previous.onboardingFlow.openedTutorialStepIds.includes(currentStepId)
      ) {
        return previous
      }

      return applyWorkspaceTutorialSnapshot(previous, {
        ...buildOpenedWorkspaceTutorialFlowState(previous.onboardingFlow),
      })
    })
  }, [setBoardState])

  const handleTutorialRestart = useCallback(() => {
    let restartedBoardState: WorkspaceBoardState | null = null
    setBoardState((previous) => {
      restartedBoardState = buildRestartedWorkspaceTutorialBoardState(previous)
      return restartedBoardState
    })
    onRestart?.()
    if (restartedBoardState) {
      void saveWorkspaceBoardStateAction(restartedBoardState)
    }
    void resetWorkspaceCanvasTutorialAction()
  }, [onRestart, setBoardState])

  return {
    handleTutorialPrevious,
    handleTutorialNext,
    handleTutorialShortcutOpened,
    handleTutorialRestart,
  }
}

export function usePersistWorkspaceBoardState({
  nodePositionSavePendingRef,
  allowEditing,
  boardState,
  lastPersistedBoardContentRef,
  persistRequestIdRef,
  setBoardState,
}: {
  nodePositionSavePendingRef: MutableRefObject<boolean>
  allowEditing: boolean
  boardState: WorkspaceBoardState
  lastPersistedBoardContentRef: MutableRefObject<WorkspaceBoardState>
  persistRequestIdRef: MutableRefObject<number>
  setBoardState: Dispatch<SetStateAction<WorkspaceBoardState>>
}) {
  const waiters = useRef(new Set<(ready: boolean) => void>())
  const failed = useRef<WorkspaceBoardState | null>(null)
  const settle = useCallback((ready: boolean) => {
    for (const finish of waiters.current) finish(ready)
    waiters.current.clear()
  }, [])
  const waitForBoardPlacements = useCallback(() => {
    if (!allowEditing || failed.current === boardState) return Promise.resolve(false)
    if (!nodePositionSavePendingRef.current && isBoardStateContentEqual(boardState, lastPersistedBoardContentRef.current)) return Promise.resolve(true)
    return new Promise<boolean>(resolve => waiters.current.add(resolve))
  }, [allowEditing, boardState, lastPersistedBoardContentRef, nodePositionSavePendingRef])
  useEffect(() => () => settle(false), [settle])
  useEffect(() => {
    if (!allowEditing) { settle(false); return }
    if (
      isBoardStateContentEqual(boardState, lastPersistedBoardContentRef.current)
    ) {
      if (!nodePositionSavePendingRef.current) settle(true)
      return
    }

    const requestId = persistRequestIdRef.current + 1
    persistRequestIdRef.current = requestId
    logWorkspaceBoardDebug("persist_board_state_scheduled", {
      requestId,
      ...summarizeWorkspaceBoardVisibility(boardState),
    })
    let current = true
    const timer = window.setTimeout(() => {
      if (nodePositionSavePendingRef.current || isBoardStateContentEqual(boardState, lastPersistedBoardContentRef.current)) return
      void (async () => {
        logWorkspaceBoardDebug("persist_board_state_start", {
          requestId,
          ...summarizeWorkspaceBoardVisibility(boardState),
        })
        const response = await saveWorkspaceBoardStateAction(boardState)
          .catch(() => ({ error: "Unable to save workspace layout." }))
        if (!current) return
        if (!("ok" in response)) {
          failed.current = boardState
          settle(false)
          logWorkspaceBoardDebug("persist_board_state_error", {
            requestId,
            error: response.error,
          })
          toast.error("Workspace changes could not be saved.", {
            id: "workspace-board-save-error",
            description: "Your changes remain here. Retry when ready.",
            action: {
              label: "Retry",
              onClick: () => { if (current) setBoardState((previous) => ({ ...previous })) },
            },
          })
          return
        }
        if (persistRequestIdRef.current !== requestId) return
        toast.dismiss("workspace-board-save-error")
        logWorkspaceBoardDebug("persist_board_state_success", {
          requestId,
          responseUpdatedAt: response.boardState.updatedAt,
          ...summarizeWorkspaceBoardVisibility(response.boardState),
        })
        // React can replay state updaters. Compare and publish the same confirmed
        // field references each time so an acknowledged save stays clean.
        const confirmed = reconcileWorkspaceBoardSaveResult({
          current: boardState,
          persisted: response.boardState,
        })
        lastPersistedBoardContentRef.current = confirmed
        setBoardState(previous => isBoardStateContentEqual(previous, boardState)
          ? { ...previous, nodes: confirmed.nodes, dashboardLayout: confirmed.dashboardLayout,
              particles: confirmed.particles, particleGraph: confirmed.particleGraph,
              forwardCompatibility: confirmed.forwardCompatibility, updatedAt: confirmed.updatedAt }
          : previous)
      })()
    }, 550)

    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [
    allowEditing,
    boardState,
    lastPersistedBoardContentRef,
    persistRequestIdRef,
    nodePositionSavePendingRef,
    setBoardState,
    settle,
  ])
  return waitForBoardPlacements
}

export type WorkspaceRightRailCurrentUser = ReturnType<
  typeof useWorkspaceRightRailCurrentUser
>
export type WorkspaceBoardInvitesState = WorkspaceCollaborationInvite[]
export type WorkspaceBoardFocusRequest = WorkspaceCardFocusRequest
