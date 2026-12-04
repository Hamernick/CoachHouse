import { canvasDefaultPreset, canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"

export const PERSON_PARTICLE_DIMENSIONS = canvasPresetDimensions(canvasDefaultPreset("person"))
export const PLAN_STEP_DIMENSIONS = { width: 260, height: 136 } as const

export const WORKSPACE_ONTOLOGY_GROUP_NODE_SIZE = {
  width: 300,
  height: 112,
} as const

export const WORKSPACE_ONTOLOGY_LEAF_NODE_SIZE = {
  width: 280,
  height: 112,
} as const

export const WORKSPACE_ONTOLOGY_SUMMARY_NODE_SIZE = {
  width: 260,
  height: 92,
} as const

export const WORKSPACE_ONTOLOGY_LIST_NODE_WIDTH = 320
