"use client"

import * as Runtime from "./workspace-canvas-surface-v2-runtime"

type TutorialSceneInput = Parameters<typeof Runtime.useWorkspaceCanvasTutorialScene>[0]

export function useWorkspaceCanvasSurfaceTutorialState(input: TutorialSceneInput) {
  const scene = Runtime.useWorkspaceCanvasTutorialScene(input)
  const measurements = Runtime.useWorkspaceTutorialMeasurements({
    tutorialSceneSignature: scene.tutorialSceneSignature,
  })
  const positions = Runtime.useWorkspaceTutorialCardPositionOverrides({
    tutorialActive: scene.tutorialActive,
    tutorialSceneSignature: scene.tutorialSceneSignature,
  })
  return { scene, measurements, positions }
}
