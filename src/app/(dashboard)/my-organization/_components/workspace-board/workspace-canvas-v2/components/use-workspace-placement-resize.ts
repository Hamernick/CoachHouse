import { useCallback, useContext, useState, type RefObject } from "react"
import type { ReactFlowInstance, XYPosition } from "@xyflow/react"
import { canvasResizeDisplacement, canvasResizeReturns, type CanvasResizeDisplacement } from "@/lib/workspace-canvas/resize-displacement"
import { canvasArrangementScene } from "@/lib/workspace-canvas/canvas-arrangement-scene"
import { resolveContainerResize } from "@/lib/workspace-canvas/canvas-resize-arrangement"
import { magneticNodeRect, measuredMagneticNodes } from "@/lib/workspace-canvas/magnetic-drag"
import { canvasPresetDimensions, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { DashboardContext } from "./workspace-dashboard-context"
import { groupFor } from "../../workspace-dashboard-layout"

type Placement = { x: number; y: number; size: ParticleSize; locked?: boolean; resizeReturn?: CanvasResizeDisplacement }
type Preview = { source: string; size: ParticleSize; positions: Map<string, XYPosition & { resizeReturn?: CanvasResizeDisplacement }> }

/** Plan only the placements that this writer can save together. All other owners and groups are obstacles. */
export function useWorkspacePlacementResize(flow: RefObject<ReactFlowInstance | null>, placements: ReadonlyMap<string, Placement>, movePeers = true) {
  const { layout } = useContext(DashboardContext)
  const [preview, setPreview] = useState<Preview | null>(null)
  const plan = useCallback((id: string, size: ParticleSize) => {
    const api = flow.current
    if (!api || !placements.has(id)) return null
    const group = (nodeId: string) => groupFor(layout, nodeId)?.id ?? null
    const groupId = group(id)
    const savedFrame = (groupId: string) => layout.groupSizes?.find(frame => frame.id === groupId)
    const { members, obstacles, capacity } = canvasArrangementScene(measuredMagneticNodes(api), groupId, {
      group, frame: savedFrame,
      bounds: node => {
        const measured = magneticNodeRect(node)
        const owned = placements.get(node.id)
        return owned && measured ? { x: owned.x, y: owned.y, ...canvasPresetDimensions(owned.size) } : measured
      },
      movable: node => (id === node.id || movePeers) && placements.has(node.id) && !placements.get(node.id)?.locked,
    })
    const source = members.find(item => item.id === id)
    if (!source?.movable) return null
    const anchor = placements.get(id)!
    const returns = canvasResizeReturns({ members, sourceId: id, groupId, anchor,
      placements: new Map([...placements].map(([key, item]) => [key, { position: item, resizeReturn: item.resizeReturn }])) })
    const result = resolveContainerResize({ members, obstacles, frame: capacity, returns,
      incoming: { ...source, bounds: { ...source.bounds, ...canvasPresetDimensions(size) } } }, Boolean(groupId && !savedFrame(groupId)))
    if (!result) return null
    const positions = new Map<string, XYPosition & { resizeReturn?: CanvasResizeDisplacement }>()
    for (const peer of result.placements) {
      const original = placements.get(peer.id)!
      positions.set(peer.id, { x: peer.bounds.x, y: peer.bounds.y,
        resizeReturn: canvasResizeDisplacement(id, groupId, anchor, original, peer.bounds, original.resizeReturn) })
    }
    return { source: id, size, positions }
  }, [flow, placements, layout, movePeers])
  const show = useCallback((id: string, size: ParticleSize | null) => {
    if (!size) { setPreview(null); return }
    const result = plan(id, size)
    setPreview(result)
    return Boolean(result)
  }, [plan])
  return { plan, preview, show }
}
