"use client"

import { boardCanvasPreset, canvasPresetDimensions, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { toast } from "@/lib/toast"
import { useWorkspacePlacementResize } from "./use-workspace-placement-resize"
import type { WorkspaceBoardNodeData } from "../../workspace-board-node-types"
import { resolveCardDimensions } from "../../workspace-board-layout-config"
import { starterCards } from "../../workspace-dashboard-layout"
import { useDashboardPlacement } from "./workspace-dashboard-context"
import { useMemo, type DragEvent, type ClipboardEvent } from "react"
import {
  PARTICLE_DRAG_MIME,
  readParticleDrag,
  workspaceToolIdSchema,
  type useParticleFlow,
  type ParticleLibraryDragRequest,
  resolveLibraryImageParticle,
} from "@/features/workspace-particles/client"
import type { WorkspaceCanvasSurfaceV2ViewProps } from "./workspace-canvas-surface-v2-view-types"
import { buildWorkspaceToolLibrary } from "./workspace-tool-library"

import type { Node } from "@xyflow/react"
import { useWorkspaceGroupInsertion } from "./use-workspace-group-insertion"
import type { WorkspaceGroupArrangementController } from "./use-workspace-group-arrangement"

type Input = Pick<
  WorkspaceCanvasSurfaceV2ViewProps,
  | "nodes"
  | "hiddenToolIds"
  | "onPlaceWorkspaceTool"
  | "libraryCardData"
  | "allowEditing"
  | "tutorialActive"
> & { particles: ReturnType<typeof useParticleFlow>; workspaceId: string; frame: HTMLElement | null; sourceNodes: () => Node[]; arrangement?: WorkspaceGroupArrangementController }

export function useWorkspaceParticleLibrary({
  frame, sourceNodes, arrangement,
  nodes,
  particles,
  workspaceId,
  hiddenToolIds,
  onPlaceWorkspaceTool,
  libraryCardData,
  allowEditing,
  tutorialActive,
}: Input) {
  const placeDashboard = useDashboardPlacement()
  const canPlace = allowEditing && !tutorialActive
  const insertion = useWorkspaceGroupInsertion({ particles, frame, sourceNodes, onPlaceWorkspaceTool, toolDimensions: id => {
    const data = libraryCardData[id]
    return data.canvasPreset ? canvasPresetDimensions(data.canvasPreset) : resolveCardDimensions(data.size, id)
  }, workspaceId, canPlace, arrangement })
  const tools = useMemo(
    () =>
      buildWorkspaceToolLibrary({
        workspaceId,
        cardData: libraryCardData,
        hiddenIds: hiddenToolIds,
        onPlace: (id, visible) => {
          if (canPlace) {
            const canvas = document
              .querySelector("[data-workspace-canvas-flow-frame]")
              ?.getBoundingClientRect()
            const position =
              visible && canvas && particles.flow.current
                ? particles.flow.current.screenToFlowPosition({
                    x: canvas.left + canvas.width / 2 - 140,
                    y: canvas.top + 80,
                  })
                : undefined
            onPlaceWorkspaceTool(id, visible, position)
          }
        },
      }),
    [
      workspaceId,
      libraryCardData,
      hiddenToolIds,
      onPlaceWorkspaceTool,
      canPlace,
      particles.flow,
    ]
  )
  const boardPlacements = useMemo(() => new Map(nodes.flatMap(node => {
    const tool = workspaceToolIdSchema.safeParse(node.id)
    const size = tool.success && libraryCardData[tool.data].canvasPreset
    return size ? [[node.id, { ...node.position, size }] as const] : []
  })), [nodes, libraryCardData])
  // Managed Board positions have a size-only writer. Its peers must remain fixed.
  const { plan: planManagedResize } = useWorkspacePlacementResize(particles.flow, boardPlacements, false)
  const libraryNodes = useMemo(
    () =>
      nodes.map((node) => {
        const parsed = workspaceToolIdSchema.safeParse(node.id)
        if (!parsed.success || !("cardId" in node.data)) return node
        const id = parsed.data
        const data = libraryCardData[id]
        const resize: WorkspaceBoardNodeData["onSizeChange"] = (cardId, next) => {
          const preset = boardCanvasPreset(id, next)
          const api = particles.flow.current
          if (!canPlace || !api || !preset || preset === data.canvasPreset) return
          const source = api.getNode(id)
          if (!source || source.hidden) return
          const dimensions = canvasPresetDimensions(preset)
          const groupedResize = arrangement?.resizeWidget?.(source, preset, dimensions)
          if (groupedResize) {
            void groupedResize.catch(() => toast.error("Could not resize the particle. Try again."))
            return
          }
          if (!planManagedResize(id, preset)) {
            toast.error("This size overlaps a fixed canvas item or group boundary.")
            return
          }
          data.onSizeChange(cardId, next)
        }
        const preview = (size: ParticleSize | null) => {
          const valid = arrangement?.previewWidget?.(id, size)
          return valid ?? (size ? Boolean(planManagedResize(id, size)) : undefined)
        }
        return {
          ...node,
          data: {
            ...node.data,
            ...(data.canvasPreset && { onSizeChange: resize, onCanvasSizePreview: preview }),
            onReturnToLibrary: canPlace
              ? () => onPlaceWorkspaceTool(id, false)
              : undefined,
          },
        }
      }),
    [nodes, canPlace, onPlaceWorkspaceTool, libraryCardData, particles.flow, arrangement, planManagedResize]
  )
  return {
    tools, ...insertion,
    nodes: libraryNodes,
    async placeDragged(
      request: ParticleLibraryDragRequest,
      screenPosition: { x: number; y: number },
      pointer = screenPosition
    ) {
      if (!canPlace || !particles.editable || !particles.flow.current)
        return false
      const position =
        particles.flow.current.screenToFlowPosition(screenPosition)
      if (request.kind === "preset") {
        if (request.particle.workspaceId !== workspaceId) return false
        const prepared = await resolveLibraryImageParticle(request.particle)
        return particles.controls.create(
          prepared.type,
          prepared.title,
          prepared,
          { position, inspect: false }
        )
      }
      if (request.drag.workspaceId !== workspaceId) return false
      if (request.drag.kind === "dashboard") {
        const card = starterCards.find(card => card.id === request.drag.id)
        if (card) placeDashboard(card, true, position)
        return Boolean(card)
      }
      if (request.drag.kind === "tool") {
        return insertion.dropTool(request.drag.id, screenPosition, pointer)
      }
      return particles.setPlacement(request.drag.id, true, position)
    },
    dragOver(event: DragEvent<HTMLDivElement>) {
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
        event.dataTransfer.dropEffect =
          canPlace && particles.editable && !particles.images.pending
            ? "copy"
            : "none"
        return true
      }
      if (!event.dataTransfer.types.includes(PARTICLE_DRAG_MIME)) return false
      event.preventDefault()
      event.dataTransfer.dropEffect = canPlace ? "move" : "none"
      return true
    },
    drop(event: DragEvent<HTMLDivElement>) {
      if (event.dataTransfer.files.length) {
        event.preventDefault()
        event.stopPropagation()
        if (canPlace && particles.editable && particles.flow.current)
          void particles.images.upload(
            Array.from(event.dataTransfer.files),
            particles.flow.current.screenToFlowPosition({
              x: event.clientX,
              y: event.clientY,
            })
          )
        return true
      }
      if (!event.dataTransfer.types.includes(PARTICLE_DRAG_MIME)) return false
      event.preventDefault()
      event.stopPropagation()
      if (!canPlace || !particles.flow.current) return true
      const payload = readParticleDrag(
        event.dataTransfer.getData(PARTICLE_DRAG_MIME),
        workspaceId
      )
      if (!payload) return true
      const position = particles.flow.current.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })
      if (payload.kind === "dashboard") {
        const card = starterCards.find(card => card.id === payload.id)
        if (card) placeDashboard(card, true, position)
      } else if (payload.kind === "tool")
        void insertion.dropTool(payload.id, { x: event.clientX, y: event.clientY })
      else void particles.setPlacement(payload.id, true, position)
      return true
    },
    paste(event: ClipboardEvent<HTMLDivElement>) {
      if (
        event.target instanceof Element &&
        event.target.closest(
          "input, textarea, [contenteditable=true], [role=textbox]"
        )
      )
        return
      const files = Array.from(event.clipboardData.files)
      if (!files.length) return
      event.preventDefault()
      if (canPlace && particles.editable) void particles.images.upload(files)
    },
  }
}
