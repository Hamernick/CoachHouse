"use client"


import { useWorkspaceCanvasAcceleratorRuntime } from "./workspace-canvas-surface-v2-accelerator-runtime"
import { useWorkspaceAcceleratorTutorialActionComplete } from "./workspace-canvas-surface-v2-accelerator-tutorial"
import type { WorkspaceCanvasSurfaceV2Props } from "./workspace-canvas-surface-v2-types"
import {
  useWorkspaceAcceleratorTutorialCallout,
  useWorkspaceAcceleratorTutorialInteractionPolicy,
} from "./workspace-canvas-surface-v2-support"
import type { WorkspaceBoardState } from "../../workspace-board-types"

export function useWorkspaceCanvasSurfaceAcceleratorState({
  boardState,
  tutorialActive,
  onOpenAcceleratorStepNode,
  onCloseAcceleratorStepNode,
  onTutorialNext,
  onTutorialShortcutOpened,
}: {
  boardState: WorkspaceBoardState
  tutorialActive: boolean
  onOpenAcceleratorStepNode: WorkspaceCanvasSurfaceV2Props["onOpenAcceleratorStepNode"]
  onCloseAcceleratorStepNode: WorkspaceCanvasSurfaceV2Props["onCloseAcceleratorStepNode"]
  onTutorialNext: WorkspaceCanvasSurfaceV2Props["onTutorialNext"]
  onTutorialShortcutOpened: WorkspaceCanvasSurfaceV2Props["onTutorialShortcutOpened"]
}) {
  const acceleratorTutorialCallout = useWorkspaceAcceleratorTutorialCallout({
    tutorialActive: boardState.onboardingFlow.active,
    tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
    openedTutorialStepIds: boardState.onboardingFlow.openedTutorialStepIds,
  })
  const {
    acceleratorRuntimeSnapshot,
    handleAcceleratorRuntimeChange,
    handleAcceleratorRuntimeActionsChange,
    handleOpenStepNode,
    handleHideStepNode,
  } = useWorkspaceCanvasAcceleratorRuntime({
    activeStepId: boardState.accelerator.activeStepId,
    onOpenAcceleratorStepNode,
    onCloseAcceleratorStepNode,
    tutorialCallout: acceleratorTutorialCallout,
    onTutorialActionComplete: onTutorialShortcutOpened,
  })
  const handleAcceleratorTutorialActionComplete =
    useWorkspaceAcceleratorTutorialActionComplete({
      onTutorialNext,
      onTutorialShortcutOpened,
    })
  const acceleratorTutorialInteractionPolicy =
    useWorkspaceAcceleratorTutorialInteractionPolicy({
      tutorialActive,
      tutorialStepIndex: boardState.onboardingFlow.tutorialStepIndex,
      acceleratorRuntimeSnapshot,
    })

  return {
    acceleratorRuntimeSnapshot,
    acceleratorTutorialCallout,
    acceleratorTutorialInteractionPolicy,
    handleAcceleratorRuntimeActionsChange,
    handleAcceleratorRuntimeChange,
    handleAcceleratorTutorialActionComplete,
    handleHideStepNode,
    handleOpenStepNode,
  }
}
