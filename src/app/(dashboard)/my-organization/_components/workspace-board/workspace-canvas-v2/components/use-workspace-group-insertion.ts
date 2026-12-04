"use client"

import { useContext, useRef, useState } from "react"
import type { Node, XYPosition } from "@xyflow/react"
import { magneticNodeRect, showMagneticPreview, measuredMagneticNodes } from "@/lib/workspace-canvas/magnetic-drag"
import { groupInsertion } from "@/lib/workspace-canvas/group-insertion"
import { workspaceToolIdSchema, type ParticleLibraryDragRequest, type useParticleFlow } from "@/features/workspace-particles/client"
import { groupFor, starterCards } from "../../workspace-dashboard-layout"
import type { CardDimensions } from "../../workspace-board-layout-config"
import { DashboardContext } from "./workspace-dashboard-context"
import { groupFrameAtPoint } from "./workspace-group-drop"
import type { WorkspaceCanvasSurfaceV2ViewProps } from "./workspace-canvas-surface-v2-view-types"
import type { WorkspaceGroupArrangementController } from "./use-workspace-group-arrangement"

type Input = Pick<WorkspaceCanvasSurfaceV2ViewProps, "onPlaceWorkspaceTool"> & {
  toolDimensions: (id: Parameters<WorkspaceCanvasSurfaceV2ViewProps["onPlaceWorkspaceTool"]>[0]) => CardDimensions
  frame: HTMLElement | null
  sourceNodes: () => Node[]
  workspaceId: string
  canPlace: boolean
  arrangement?: WorkspaceGroupArrangementController
  particles: Pick<ReturnType<typeof useParticleFlow>, "flow" | "ids" | "move" | "editable">
}

export function useWorkspaceGroupInsertion({ particles, frame, sourceNodes, onPlaceWorkspaceTool, toolDimensions, workspaceId, canPlace, arrangement }: Input) {
  const { layout, update } = useContext(DashboardContext)
  const [displaced, setDisplaced] = useState<Map<string, XYPosition> | null>(null)
  const previewFrame = useRef<HTMLElement | null>(null)
  function resolveTool(id: Parameters<typeof onPlaceWorkspaceTool>[0], screen: XYPosition, pointer: XYPosition) {
    const api = particles.flow.current
    const outline = groupFrameAtPoint(frame, pointer)
    const target = outline?.dataset.canvasParticleGroup
    if (!api || !outline || !target) return null
    const sources = new Map(sourceNodes().map(node => [node.id, node.position]))
    const scene = measuredMagneticNodes(api).map(node => ({ ...node, position: sources.get(node.id) ?? node.position }))
    const belongs = (nodeId: string) => groupFor(layout, nodeId)?.id === target
    const member = scene.find(node => !node.hidden && belongs(node.id))
    const group = member && groupFor(layout, member.id)
    const moving = { id, data: {}, position: api.screenToFlowPosition(screen),
      ...toolDimensions(id), measured: scene.find(node => node.id === id && !node.hidden)?.measured }
    const plan = group && groupInsertion(moving, scene, belongs, api.screenToFlowPosition(pointer), layout.groupSizes?.find(size => size.id === target))
    return { group, outline, plan }
  }
  function previewTool(request: ParticleLibraryDragRequest | null, pointer?: XYPosition) {
    const active = request?.kind === "existing" && request.drag.kind === "tool" && pointer && canPlace &&
      request.drag.workspaceId === workspaceId ? resolveTool(request.drag.id, pointer, pointer) : null
    if (!active && !previewFrame.current) return
    previewFrame.current?.removeAttribute("data-group-drop")
    previewFrame.current = active?.outline ?? null
    if (active) active.outline.dataset.groupDrop = active.plan ? "ready" : "invalid"
    setDisplaced(active?.plan ? new Map(active.plan.placements.map(node => [node.id, node.position])) : null)
    showMagneticPreview(frame?.querySelector(".react-flow") ?? null, active?.plan?.slot ?? null)
  }
  async function dropTool(id: Parameters<typeof onPlaceWorkspaceTool>[0], screen: XYPosition, pointer = screen) {
    const api = particles.flow.current
    if (!api) return false
    const result = resolveTool(id, screen, pointer)
    previewTool(null)
    if (result) {
      const { group, plan } = result
      if (!group || !plan) return false
      return commitInsertion(id, group, [...plan.placements, { id, position: { x: plan.slot.x, y: plan.slot.y }, data: {} }])
    }
    onPlaceWorkspaceTool(id, true, api.screenToFlowPosition(screen))
    return true
  }
  async function commitInsertion(id: string, group: { id: string; title: string }, placed: Node[]) {
    if (!canPlace || placed.some(node => !particles.ids.has(node.id) &&
      !starterCards.some(card => card.id === node.id) && !workspaceToolIdSchema.safeParse(node.id).success)) return false
    const at = Date.now()
    const positions = placed.flatMap(node => {
      const starter = starterCards.find(card => card.id === node.id)
      return starter ? [{ id: starter.id, ...node.position, at }] : []
    })
    const particlesToMove = placed.filter(node => particles.ids.has(node.id))
    if (particlesToMove.length && !await particles.move(particlesToMove)) return false
    for (const node of placed) {
      const tool = workspaceToolIdSchema.safeParse(node.id)
      if (tool.success) onPlaceWorkspaceTool(tool.data, true, node.position)
    }
    update({ memberships: [{ id, group, at }], positions })
    return true
  }

  function keyboardInsert(id: string, key: string) {
    const api = particles.flow.current
    if (!canPlace || !particles.editable || !api) return false
    const scene = measuredMagneticNodes(api)
    const moving = scene.find(node => node.id === id)
    const rect = moving && magneticNodeRect(moving)
    if (!moving || !rect || moving.draggable === false ||
      !(particles.ids.has(id) || starterCards.some(card => card.id === id) || workspaceToolIdSchema.safeParse(id).success)) return false
    const horizontal = key === "ArrowLeft" || key === "ArrowRight"
    const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1
    const source = groupFor(layout, id)
    const candidates = scene.flatMap(node => {
      const group = groupFor(layout, node.id)
      const box = magneticNodeRect(node)
      if (node.id === id || !box || !group || (source && source.id !== group.id)) return []
      const dx = box.x + box.width / 2 - rect.x - rect.width / 2
      const dy = box.y + box.height / 2 - rect.y - rect.height / 2
      if (sign * (horizontal ? dx : dy) <= 0) return []
      return [{ group, box, score: Math.hypot(dx, dy) + Math.abs(horizontal ? dy : dx) }]
    }).sort((a, b) => a.score - b.score)
    const target = candidates[0]
    if (!target) return false
    const { box, group } = target
    if (arrangement && source?.id === group.id) {
      const position = {
        x: moving.position.x + box.x - rect.x,
        y: moving.position.y + box.y - rect.y,
      }
      const preview = arrangement.resolve({ ...moving, position }, "grid")
      if (preview?.groupId === group.id) {
        void preview.commit()
        return true
      }
    }
    const point = { x: box.x + box.width * (horizontal ? 0.5 + sign * 0.49 : 0.5),
      y: box.y + box.height * (horizontal ? 0.5 : 0.5 + sign * 0.49) }
    const plan = groupInsertion(moving, scene, nodeId => groupFor(layout, nodeId)?.id === group.id, point,
      layout.groupSizes?.find(size => size.id === group.id))
    if (plan) void commitInsertion(id, group, [...plan.placements, { ...moving, position: {
      x: moving.position.x + plan.slot.x - rect.x, y: moving.position.y + plan.slot.y - rect.y,
    } }])
    return true
  }
  return { dropTool, previewTool, displaced, keyboardInsert, commitInsertion }
}
