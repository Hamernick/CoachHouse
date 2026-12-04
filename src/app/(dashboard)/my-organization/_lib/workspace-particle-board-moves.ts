import { boardCanvasPreset, boardCanvasResizeChoices } from "@/lib/workspace-canvas/particle-presets"
import { dashboardGridWidgetIdSchema } from "@/features/workspace-particles/dashboard-widgets"
import { workspaceToolIdSchema } from "@/features/workspace-particles/lib/workspace-tool-contract"
import { ParticleMutationError } from "@/features/workspace-particles/lib/authorized-mutation"
import type { ParticleBoardMove, ParticleBoardPlacement } from "@/features/workspace-particles/types"

import type { WorkspaceBoardState } from "../_components/workspace-board/workspace-board-types"
import { emptyDashboardLayout, groupFor, mergeDashboardLayouts, starterCards } from "../_components/workspace-board/workspace-dashboard-layout"
import { buildWorkspaceBoardStateWithPersistedNodePosition } from "./workspace-board-state-persistence"

function boardPlacement(state: WorkspaceBoardState, id: string, includeSize: boolean, sizeOnly: boolean): ParticleBoardPlacement | undefined {
  const starter = starterCards.find(card => card.id === id)
  if (starter) {
    const saved = state.dashboardLayout?.positions.find(card => card.id === id)
    if (saved?.hidden) return
    const { x, y } = saved ?? starter
    const savedSize = includeSize ? state.dashboardLayout?.widgetSizes?.find(card => card.id === id) : undefined
    return { id, position: { x, y }, at: saved?.at ?? 0,
      ...(saved?.resizeReturn && { resizeReturn: saved.resizeReturn }),
      ...(includeSize && dashboardGridWidgetIdSchema.safeParse(id).success && {
        widgetSize: { value: savedSize?.size ?? "original", at: savedSize?.at ?? 0 },
      }),
    }
  }
  const tool = workspaceToolIdSchema.safeParse(id)
  if (!tool.success || state.hiddenCardIds.includes(tool.data)) return
  const node = state.nodes.find(card => card.id === tool.data)
  // A managed source can change size in place. Its position still belongs to Board layout.
  if (node && (node.positionMode === "manual" || (sizeOnly && node.positionMode === "managed"))) return {
    id, position: { x: node.x, y: node.y },
    ...(node.positionMode === "managed" && { toolPositionMode: node.positionMode }),
    ...(node.resizeReturn && { resizeReturn: node.resizeReturn }),
    ...(includeSize && { toolSize: node.size }),
  }
}

export function readParticleBoardPlacements(state: WorkspaceBoardState, moves: readonly ParticleBoardMove[]) {
  return moves.flatMap(({ id, from, to, widgetSize }) => {
    const placement = boardPlacement(state, id, Boolean(widgetSize), Boolean(widgetSize && from.x === to.x && from.y === to.y))
    return placement ? [placement] : []
  })
}

/** Order each layout field above its own saved timestamps, including delayed board autosaves. */
function nextBoardStamp(entries: readonly { id: string; at: number }[], id: string, now: number) {
  const at = Math.max(now, ...entries.filter(card => card.id === id).map(card => Math.floor(card.at) + 1))
  if (!Number.isSafeInteger(at))
    throw new ParticleMutationError("conflict", "The Board change could not be reconciled. Refresh and try again.")
  return at
}

export function applyParticleBoardMoves(
  state: WorkspaceBoardState,
  moves: readonly ParticleBoardMove[],
  now: number,
  particleIds: readonly string[] = [],
) {
  const layout = state.dashboardLayout ?? emptyDashboardLayout
  const groupIds = new Set(moves.map(move => move.groupId))
  if (groupIds.has(null) && groupIds.size > 1)
    throw new ParticleMutationError("invalid", "A canvas resize must stay within one layout.")
  if (particleIds.some(id => !groupIds.has(groupFor(layout, id)?.id ?? null)))
    throw new ParticleMutationError("conflict", "A selected Particle changed groups. Refresh and try again.")
  const positions: typeof layout.positions = []
  const widgetSizes: NonNullable<typeof layout.widgetSizes> = []
  let next = state
  for (const { id, groupId, from, to, widgetSize, resizeReturn, expectedResizeReturn } of moves) {
    const starter = starterCards.find(card => card.id === id)
    const tool = workspaceToolIdSchema.safeParse(id)
    const sizeOnly = Boolean(widgetSize && from.x === to.x && from.y === to.y)
    if (!starter && (!tool.success || !Number.isInteger(to.x) || !Number.isInteger(to.y)))
      throw new ParticleMutationError("invalid", "Move a supported Board card using its existing position units.")
    const gridWidget = widgetSize ? dashboardGridWidgetIdSchema.safeParse(id) : undefined
    const toolSize = widgetSize && tool.success
      ? boardCanvasResizeChoices(id).find(choice => boardCanvasPreset(id, choice.value) === widgetSize.to)?.value
      : undefined
    if (widgetSize && !gridWidget?.success && !toolSize)
      throw new ParticleMutationError("invalid", "This particle does not support the requested size.")
    const current = boardPlacement(state, id, Boolean(widgetSize), sizeOnly)
    if ((groupFor(layout, id)?.id ?? null) !== groupId || !current ||
        (expectedResizeReturn && JSON.stringify(current.resizeReturn) !== JSON.stringify(expectedResizeReturn)) ||
        current.position.x !== from.x || current.position.y !== from.y ||
        (widgetSize && (current.toolSize ? boardCanvasPreset(id, current.toolSize) : current.widgetSize?.value) !== widgetSize.from))
      throw new ParticleMutationError("conflict", "A selected Board card changed. Refresh and try again.")

    if (tool.success) {
      if (!sizeOnly) next = buildWorkspaceBoardStateWithPersistedNodePosition({
        boardState: next, cardId: tool.data, ...to,
      })
      if (toolSize || resizeReturn) next = { ...next, nodes: next.nodes.map(node => node.id === id
        ? { ...node, ...(toolSize && { size: toolSize }), ...(resizeReturn && { resizeReturn }) } : node) }
    }
    if (starter && (from.x !== to.x || from.y !== to.y))
      positions.push({ id: starter.id, ...to, ...(resizeReturn && { resizeReturn }), at: nextBoardStamp(layout.positions, id, now) })
    if (widgetSize && gridWidget?.success)
      widgetSizes.push({ id: gridWidget.data, size: widgetSize.to, at: nextBoardStamp(layout.widgetSizes ?? [], id, now) })
  }
  if (!positions.length && !widgetSizes.length) return next
  const merged = mergeDashboardLayouts(layout, { memberships: [], positions, ...(widgetSizes.length ? { widgetSizes } : {}) })!
  return { ...next, dashboardLayout: {
    ...layout,
    ...(positions.length && { positions: merged.positions }),
    ...(widgetSizes.length && { widgetSizes: merged.widgetSizes }),
  } }
}
