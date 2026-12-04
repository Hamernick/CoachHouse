import { canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { isWorkspaceCardAutoHeight, resolveCardDimensions } from "@/lib/workspace-canvas/board-particle-size"
export { CARD_DIMENSIONS, CARD_DIMENSION_OVERRIDES, DEFAULT_CARD_SIZES, isWorkspaceCardAutoHeight, resolveCardDimensions, type CardDimensions } from "@/lib/workspace-canvas/board-particle-size"
import { resolveWorkspaceDefaultHiddenCardIds } from "@/lib/workspace-card-policy"
import type {
  WorkspaceCardId,
  WorkspaceCardSize,
  WorkspaceLayoutPreset,
} from "./workspace-board-types"

export type WorkspaceCardNodeStyle = {
  width: number
  height?: number
  minHeight?: number
}

export const DASHBOARD_GRID_ROWS: WorkspaceCardId[][] = [
  ["organization-overview", "programs", "roadmap", "calendar"],
  ["accelerator", "deck", "brand-kit", "economic-engine"],
  ["communications", "atlas", "fiscal-sponsorship"],
]

const CALENDAR_FOCUSED_GRID_ROWS: WorkspaceCardId[][] = [
  ["organization-overview", "programs", "calendar", "accelerator"],
  ["roadmap", "deck", "communications", "economic-engine"],
  ["brand-kit", "atlas", "fiscal-sponsorship"],
]

const COMMUNICATIONS_FOCUSED_GRID_ROWS: WorkspaceCardId[][] = [
  ["organization-overview", "programs", "communications", "accelerator"],
  ["roadmap", "deck", "calendar", "economic-engine"],
  ["brand-kit", "atlas", "fiscal-sponsorship"],
]

export const PRESET_GRID_ROWS: Record<
  WorkspaceLayoutPreset,
  WorkspaceCardId[][]
> = {
  balanced: DASHBOARD_GRID_ROWS,
  "calendar-focused": CALENDAR_FOCUSED_GRID_ROWS,
  "communications-focused": COMMUNICATIONS_FOCUSED_GRID_ROWS,
}

export const DASHBOARD_GRID_GAP_X = 32
export const DASHBOARD_GRID_GAP_Y = 32
export const DASHBOARD_GRID_MARGIN_X = 72
export const DASHBOARD_GRID_MARGIN_Y = 72

export const DEFAULT_HIDDEN_CARD_IDS: WorkspaceCardId[] = [
  ...resolveWorkspaceDefaultHiddenCardIds(),
]

export const AUTO_LAYOUT_SNAP = 8

export function resolveWorkspaceCardNodeStyle(
  size: WorkspaceCardSize,
  cardId?: WorkspaceCardId,
  preset?: Parameters<typeof canvasPresetDimensions>[0],
): WorkspaceCardNodeStyle {
  if (preset) return canvasPresetDimensions(preset)

  const dimensions = resolveCardDimensions(size, cardId)

  if (isWorkspaceCardAutoHeight(cardId)) {
    return {
      width: dimensions.width,
    }
  }

  return {
    width: dimensions.width,
    height: dimensions.height,
    minHeight: dimensions.height,
  }
}

export function resolveWorkspaceCardHeightModeClassName(
  cardId?: WorkspaceCardId
) {
  return isWorkspaceCardAutoHeight(cardId) ? "h-auto" : "h-full"
}

export function resolveWorkspaceCardCanvasShellStyle({
  size,
  cardId,
  isCanvasFullscreen = false,
}: {
  size: WorkspaceCardSize
  cardId?: WorkspaceCardId
  isCanvasFullscreen?: boolean
}) {
  const canvasNodeStyle = resolveWorkspaceCardNodeStyle(size, cardId)

  if (isCanvasFullscreen || isWorkspaceCardAutoHeight(cardId)) {
    return undefined
  }

  return {
    minHeight: canvasNodeStyle.minHeight,
    height: canvasNodeStyle.height,
  }
}

export function resolveWorkspaceCardCanvasShellClassName({
  cardId,
  isCanvasFullscreen = false,
}: {
  size: WorkspaceCardSize
  cardId?: WorkspaceCardId
  isCanvasFullscreen?: boolean
}) {
  if (isCanvasFullscreen) {
    return "h-full w-full max-w-none rounded-none border-0 shadow-none"
  }

  return resolveWorkspaceCardHeightModeClassName(cardId)
}

export function roundToSnap(value: number) {
  return Math.round(value / AUTO_LAYOUT_SNAP) * AUTO_LAYOUT_SNAP
}
