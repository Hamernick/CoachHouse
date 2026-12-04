import { dashboardGridWidgetIdSchema, dashboardWidgetIdSchema } from "@/features/workspace-particles/dashboard-widgets"

import { mergeDashboardLayouts, type DashboardLayout } from "./workspace-dashboard-layout"
import type { ConfirmedBoardPlacements } from "./workspace-canvas-v2/components/workspace-dashboard-context"
import type { WorkspaceBoardState } from "./workspace-board-types"

export function applyConfirmedGroupPlacements(
  state: WorkspaceBoardState,
  placements: ConfirmedBoardPlacements,
  priorSaved?: WorkspaceBoardState,
) {
  const positions: DashboardLayout["positions"] = []
  const widgetSizes: NonNullable<DashboardLayout["widgetSizes"]> = []
  const tools = new Map(placements.filter(placement => placement.at === undefined && !placement.widgetSize)
    .map(placement => [placement.id, placement]))
  for (const { id, position, at, widgetSize, resizeReturn } of placements) {
    const gridWidget = dashboardGridWidgetIdSchema.safeParse(id)
    if (gridWidget.success && widgetSize &&
        (state.dashboardLayout?.widgetSizes?.find(entry => entry.id === id)?.at ?? -Infinity) < widgetSize.at) {
      widgetSizes.push({ id: gridWidget.data, size: widgetSize.value, at: widgetSize.at })
    }
    const widget = dashboardWidgetIdSchema.safeParse(id)
    if (!widget.success || at === undefined) continue
    const current = state.dashboardLayout?.positions.find(entry => entry.id === id)
    if (current && current.at >= at) continue
    positions.push({ ...current, id: widget.data, ...position, at, resizeReturn })
  }

  let nodesChanged = false
  const nodes = tools.size ? state.nodes.map(node => {
    const confirmed = tools.get(node.id)
    if (!confirmed) return node
    const prior = priorSaved?.nodes.find(entry => entry.id === node.id)
    const acceptPosition = !priorSaved || (prior?.x === node.x && prior.y === node.y && prior.positionMode === node.positionMode)
    const size = confirmed.toolSize && (!priorSaved || prior?.size === node.size) ? confirmed.toolSize : node.size
    const position = acceptPosition ? confirmed.position : node
    const positionMode = acceptPosition ? confirmed.toolPositionMode ?? "manual" : node.positionMode
    const resizeReturn = acceptPosition ? confirmed.resizeReturn : node.resizeReturn
    if (resizeReturn === node.resizeReturn && node.x === position.x && node.y === position.y && node.positionMode === positionMode && node.size === size) return node
    nodesChanged = true
    return { ...node, x: position.x, y: position.y, size, positionMode, resizeReturn }
  }) : state.nodes

  if (!positions.length && !widgetSizes.length && !nodesChanged) return state
  return {
    ...state,
    nodes,
    ...((positions.length || widgetSizes.length) > 0 && {
      dashboardLayout: mergeDashboardLayouts(state.dashboardLayout, {
        memberships: [], positions, ...(widgetSizes.length ? { widgetSizes } : {}),
      }),
    }),
  }
}
