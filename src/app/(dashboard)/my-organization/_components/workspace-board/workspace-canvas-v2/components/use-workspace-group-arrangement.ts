"use client"

import type { WorkspaceCardSize } from "../../workspace-board-types"
import { boardCanvasPreset, canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import { useContext, useLayoutEffect, useMemo, useRef, useState, type ContextType } from "react"
import type { Node, Rect, XYPosition } from "@xyflow/react"

import type { useParticleFlow } from "@/features/workspace-particles/client"
import type { Particle, ParticleBoardMove, ParticleOperation } from "@/features/workspace-particles/types"
import {
  dashboardGridWidgetIdSchema,
  dashboardWidgetIdSchema,
  type DashboardFilesSize,
  type DashboardWidgetSize,
} from "@/features/workspace-particles/dashboard-widgets"
import { canonicalFormWidget, canonicalNoteWidget } from "@/features/workspace-particles/lib/particle-command"
import { workspaceToolIdSchema } from "@/features/workspace-particles/lib/workspace-tool-contract"
import { withParticleAssignmentBounds } from "@/features/workspace-particles/lib/particle-assignment-geometry"
import { particleCardOperation } from "@/features/workspace-particles/lib/particle-card-actions"
import { particleFamilyDimensions, resolvedParticleSize, type ParticleSize } from "@/features/workspace-particles/lib/particle-size"
import {
  groupArrangementSlot,
  resolveGroupArrangement,
  type GroupArrangementMember,
} from "@/lib/workspace-canvas/group-arrangement"
import { canvasArrangementScene } from "@/lib/workspace-canvas/canvas-arrangement-scene"
import { canvasMoveSlot, resolveCanvasMoveArrangement } from "@/lib/workspace-canvas/canvas-move-arrangement"
import { canvasResizeDisplacement, canvasResizeReturns, type CanvasResizeDisplacement } from "@/lib/workspace-canvas/resize-displacement"
import { resolveContainerResize } from "@/lib/workspace-canvas/canvas-resize-arrangement"
import { workspaceGroupFrameBounds } from "@/lib/workspace-canvas/group-frame"
import { magneticNodeRect, showMagneticPreview, union } from "@/lib/workspace-canvas/magnetic-drag"
import { toast } from "@/lib/toast"

import { homeGroup, starterCards } from "../../workspace-dashboard-layout"
import { DashboardContext } from "./workspace-dashboard-context"

export type WorkspaceGroupArrangementPreview = {
  groupId: string | null
  slot: Rect
  placements: Node[]
  commit: (revalidate?: boolean) => Promise<boolean>
  signature: string
}

export type WorkspaceGroupArrangementController = {
  previewWidget?: PreviewWidget
  resizeWidget?: ResizeWidget
  resolve: (node: Node, anchor: "grid" | "fixed") => WorkspaceGroupArrangementPreview | null | undefined
}

type GroupSizeChange = { kind: "particle"; size: ParticleSize } |
  { kind: "widget"; from: DashboardWidgetSize; to: DashboardWidgetSize }

type PreviewWidget = (id: string, size: ParticleSize | null) => boolean | undefined

type ResizeWidget = (node: Node, size: DashboardWidgetSize, dimensions: DashboardFilesSize) => Promise<boolean> | undefined

export function createWorkspaceGroupArrangementBridge() {
  let controller: (WorkspaceGroupArrangementController & { resizeWidget: ResizeWidget; previewWidget: PreviewWidget }) | undefined
  return {
    resolve: (node: Node, anchor: "grid" | "fixed") => controller?.resolve(node, anchor),
    resizeWidget: ((node, size, dimensions) => controller?.resizeWidget(node, size, dimensions)) satisfies ResizeWidget,
    previewWidget: ((id, size) => controller?.previewWidget(id, size)) satisfies PreviewWidget,
    register(next: NonNullable<typeof controller>) {
      controller = next
      return () => {
        if (controller === next) controller = undefined
      }
    },
  }
}

type Flow = Pick<ReturnType<typeof useParticleFlow>,
  "commitBatch" | "editable" | "flow" | "flushGroupPlacement" | "getCurrentGraph" | "groupResize" | "memberships">
type GroupGeometry = {
  graph: NonNullable<ReturnType<Flow["getCurrentGraph"]>>
  layout: ContextType<typeof DashboardContext>["layout"]
  scene: Node[]
  subject: string
  anchor: "grid" | "fixed"
  isResize: boolean
  canMoveBoard: boolean
  boardEligibility?: (legacyId?: string) => boolean
  records: ReadonlyMap<string, Particle>
  members: GroupArrangementMember[]
  obstacles: Rect[]
  capacity?: Rect
}
type PreviewCache = { geometry: GroupGeometry; key: string; preview: WorkspaceGroupArrangementPreview | null | undefined }

function canArrangeNative(node: Node, particle?: Particle) {
  return particleBodyOf(node) === "workspace-particle" && particle &&
    !particle.locked && !particle.canvasHidden && !canonicalNoteWidget(particle) && !canonicalFormWidget(particle) &&
    particle.position.x === node.position.x && particle.position.y === node.position.y
}

function isBoardPlacement(node: Node) {
  return (particleBodyOf(node) === "workspaceDashboard" && dashboardWidgetIdSchema.safeParse(node.id).success) ||
    (particleBodyOf(node) === "workspace" && workspaceToolIdSchema.safeParse(node.id).success)
}

export function useWorkspaceGroupArrangement({ bridge, particles, nodes, frame, enabled }: {
  bridge: ReturnType<typeof createWorkspaceGroupArrangementBridge>
  particles: Flow
  nodes: Node[]
  frame: HTMLElement | null
  enabled: boolean
}) {
  const { layout, boardNodes, canCommitBoardPlacements, canArrangeBoardPlacements = canCommitBoardPlacements, waitForBoardPlacements } = useContext(DashboardContext)
  const latest = useRef({ particles, layout, enabled, canCommitBoardPlacements, waitForBoardPlacements })
  latest.current = { particles, layout, enabled, canCommitBoardPlacements, waitForBoardPlacements }
  const [positions, setPositions] = useState<Map<string, XYPosition> | null>(null)
  const resizing = useRef<{ id: string; size: ParticleSize; preview: WorkspaceGroupArrangementPreview } | null>(null)
  const [savingWidget, setSavingWidget] = useState<{ id: string; size: ParticleSize } | null>(null)
  const savingPreview = useRef<WorkspaceGroupArrangementPreview | null>(null)
  const widgetSave = useRef<Promise<boolean> | null>(null)
  const cache = useRef<PreviewCache | null>(null)
  const nodeById = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  const savedReturns = useMemo(() => new Map<string, CanvasResizeDisplacement | undefined>([
    ...layout.positions.map(item => [item.id, item.resizeReturn] as const),
    ...boardNodes?.map(item => [item.id, item.resizeReturn] as const) ?? [],
  ]), [layout.positions, boardNodes])
  const groupById = useMemo(() => {
    const ids = new Map<string, string | null>(starterCards.map(card => [card.id, homeGroup.id]))
    // As in groupFor, the first stored membership takes precedence over the default.
    for (let i = layout.memberships.length - 1; i >= 0; i--) {
      const entry = layout.memberships[i]
      ids.set(entry.id, entry.group?.id ?? null)
    }
    return ids
  }, [layout.memberships])

  function resolve(node: Node, anchor: "grid" | "fixed", sizeChange?: GroupSizeChange): WorkspaceGroupArrangementPreview | null | undefined {
    const particleSize = sizeChange?.kind === "particle" ? sizeChange.size : undefined
    const widgetSize = sizeChange?.kind === "widget" ? sizeChange : undefined
    const graph = particles.getCurrentGraph()
    const groupId = groupById.get(node.id) ?? null
    const isResize = Boolean(sizeChange)
    const source = nodeById.get(node.id)
    if (!enabled || !particles.editable || !graph || !source ||
        node.draggable === false || source.hidden) return
    const canMoveBoard = Boolean(canArrangeBoardPlacements?.())
    const storedSource = widgetSize && boardNodes?.find(item => item.id === source.id)
    const managedResize = Boolean(storedSource && storedSource.positionMode !== "manual" &&
      storedSource.x === source.position.x && storedSource.y === source.position.y)
    const canArrangeBoard = (item: Node) => canMoveBoard && isBoardPlacement(item) &&
      (particleBodyOf(item) !== "workspace" || (managedResize && item.id === source.id) || Boolean(canArrangeBoardPlacements?.(item.id)))

    const api = particles.flow.current
    if (!api) return
    const measured = (item: Node) => api.getInternalNode(item.id)?.measured ?? item.measured
    const previous = cache.current
    const existing = previous?.geometry
    let geometry = existing
    if (!geometry || geometry.isResize !== isResize || geometry.graph !== graph || geometry.layout !== layout ||
        geometry.scene !== nodes || geometry.subject !== node.id || geometry.anchor !== anchor ||
        geometry.canMoveBoard !== canMoveBoard || geometry.boardEligibility !== canArrangeBoardPlacements) {
      const records = new Map(graph.particles.map(particle => [particle.id, particle]))
      const record = records.get(node.id)
      const sourceOnly = Boolean(particleSize && record && !record.locked && !record.canvasHidden &&
        (canonicalNoteWidget(record) || canonicalFormWidget(record)))
      if (!(sourceOnly || canArrangeNative(source, record) || (!particleSize && canArrangeBoard(source)))) return

      const { members, obstacles, capacity } = canvasArrangementScene(nodes, groupId, {
        group: id => groupById.get(id) ?? null,
        frame: id => layout.groupSizes?.find(group => group.id === id),
        movable: item => sourceOnly ? item.id === source.id : Boolean(canArrangeNative(item, records.get(item.id)) || canArrangeBoard(item)),
        bounds: item => {
          const originalSize = particleSize && item.id === node.id && record
            ? withParticleAssignmentBounds(record, particleFamilyDimensions(record, resolvedParticleSize(record)),
              particles.memberships.has(item.id))
            : isBoardPlacement(item) && item.width && item.height ? { width: item.width, height: item.height } : measured(item)
          return magneticNodeRect({ ...item, measured: originalSize })
        },
      })
      if (!members.some(member => member.id === node.id && member.movable)) return
      geometry = { graph, layout, scene: nodes, subject: node.id, anchor, isResize, canMoveBoard,
        boardEligibility: canArrangeBoardPlacements, records, members, obstacles, capacity }
    }
    const { records, members, obstacles, capacity } = geometry
    const record = records.get(node.id)
    const requested = magneticNodeRect({ ...node, measured: sizeChange && node.measured ? node.measured : measured(node) })
    if (!requested) return
    const slot = isResize ? requested : capacity ? groupArrangementSlot(capacity, requested, anchor) : canvasMoveSlot(requested)
    if (!slot) return null

    const key = JSON.stringify([sizeChange, slot.x, slot.y, slot.width, slot.height])
    if (previous?.geometry === geometry && previous.key === key) return previous.preview
    const incoming = { id: node.id, bounds: requested, movable: true }
    const storedReceipt = (id: string) => records.get(id)?.resizeReturn ?? savedReturns.get(id)
    const returns = isResize ? canvasResizeReturns({
      sourceId: node.id, groupId, anchor: source.position, members,
      placements: new Map(members.map(({ id }) => [id, { position: nodeById.get(id)!.position, resizeReturn: storedReceipt(id) }])),
    }) : []
    const plan = isResize
      ? resolveContainerResize({ frame: capacity, members, obstacles, incoming, returns },
        Boolean(groupId && !layout.groupSizes?.some(group => group.id === groupId)))
      : capacity ? resolveGroupArrangement({ frame: capacity, members, obstacles, anchor, incoming })
      : resolveCanvasMoveArrangement({ members, obstacles, incoming })
    cache.current = { geometry, key, preview: null }
    if (!plan || plan.placements.length >= 250) {
      cache.current.preview = null
      return cache.current.preview
    }

    // Source-backed Notes and Forms use their authorized single-placement writer.
    if (particleSize && (canonicalNoteWidget(record) || canonicalFormWidget(record))) {
      cache.current.preview = undefined
      return
    }

    // A graph-only save must also preserve the frame of groups with no saved frame yet.
    if (!isResize && capacity) {
      const displaced = new Map(plan.placements.map(item => [item.id, item.bounds]))
      const bounds = members.map(item => item.id === node.id ? plan.slot : displaced.get(item.id) ?? item.bounds)
      const nextFrame = workspaceGroupFrameBounds(bounds.reduce(union), layout.groupSizes?.find(group => group.id === groupId))
      if (nextFrame.x !== capacity.x || nextFrame.y !== capacity.y ||
          nextFrame.width !== capacity.width || nextFrame.height !== capacity.height) return null
    }

    const memberBounds = new Map(members.map(member => [member.id, member.bounds]))
    function project(id: string, bounds: Rect) {
      const item = nodeById.get(id)!
      const original = memberBounds.get(id)!
      return { ...item, position: { x: item.position.x + (bounds.x - original.x), y: item.position.y + (bounds.y - original.y) } }
    }
    const peers = plan.placements.map(placement => project(placement.id, placement.bounds))
    const placements = sizeChange ? peers : [project(node.id, plan.slot), ...peers]
    const moved: Extract<ParticleOperation, { kind: "move_particles" }>["positions"] = []
    const boardMoves: ParticleBoardMove[] = []
    if (widgetSize) {
      const position = { x: source.position.x, y: source.position.y }
      boardMoves.push({
        id: source.id, groupId, from: position, to: position,
        widgetSize: { from: widgetSize.from, to: widgetSize.to },
      })
    }
    for (const item of placements) {
      const from = nodeById.get(item.id)!.position
      const to = item.position
      if (from.x === to.x && from.y === to.y) continue
      const previous = particleBodyOf(item) === "workspace-particle" ? records.get(item.id) : undefined
      const priorReceipt = storedReceipt(item.id)
      const resizeReturn = isResize ? canvasResizeDisplacement(node.id, groupId, source.position, from, to, priorReceipt) : undefined
      if (previous) {
        moved.push({ id: item.id, expectedRevision: previous.revision, position: to, ...(resizeReturn && { resizeReturn }) })
      } else {
        if (particleBodyOf(item) === "workspace" && (!Number.isInteger(to.x) || !Number.isInteger(to.y))) return null
        boardMoves.push({ id: item.id, groupId, from: { x: from.x, y: from.y }, to, ...(resizeReturn && { resizeReturn }),
          ...(isResize && priorReceipt && { expectedResizeReturn: priorReceipt }) })
      }
    }
    const preview: WorkspaceGroupArrangementPreview = {
      groupId,
      slot: plan.slot,
      placements,
      signature: JSON.stringify([source.position.x, source.position.y, record?.revision, sizeChange, groupId, plan.slot, moved, boardMoves]),
      commit: async (revalidate = true) => {
        if (revalidate && !particleSize && !(await latest.current.particles.flushGroupPlacement())) return false
        const wait = latest.current.waitForBoardPlacements
        if (revalidate && boardMoves.length && wait && !await wait()) return false
        const current = latest.current
        const freshGraph = current.particles.getCurrentGraph()
        if (!current.enabled || !current.particles.editable || freshGraph?.workspaceId !== graph.workspaceId) return false
        if (revalidate || current.layout !== layout || freshGraph.revision !== graph.revision) {
          if (revalidate) {
            const refreshed = handlers.current.resolve(node, anchor, sizeChange)
            if (refreshed?.signature === preview.signature) return refreshed.commit(false)
          }
          toast.error("The canvas changed during this gesture. Try again.")
          return false
        }
        if (boardMoves.some(move => !current.canCommitBoardPlacements?.(
          workspaceToolIdSchema.safeParse(move.id).success && !(managedResize && move.id === source.id && move.widgetSize) ? move.id : undefined
        ))) {
          toast.error("The Board changed during this gesture. Try again.")
          return false
        }
        const resize = particleSize && record ? particleCardOperation(record, `family_${particleSize}`, () => crypto.randomUUID(),
          new Date().toISOString()) : null
        if (particleSize && !resize) return false

        const operations = resize ? [resize] : []
        if (moved.length) operations.push({ kind: "move_particles", mode: "manual", positions: moved })
        if (!operations.length && !boardMoves.length) return true
        return Boolean(await current.particles.commitBatch({
          id: crypto.randomUUID(), workspaceId: graph.workspaceId,
          baseRevision: graph.revision, requireExactRevision: true, operations,
          ...(boardMoves.length ? { boardMoves } : {}),
        }))
      },
    }
    cache.current.preview = preview
    return preview
  }

  function resize(id: string, size: ParticleSize) {
    const node = nodeById.get(id)
    const particle = particles.getCurrentGraph()?.particles.find(item => item.id === id)
    if (!node || !particle || particle.size === size) return
    const measured = withParticleAssignmentBounds(particle, particleFamilyDimensions(particle, size),
      particles.memberships.has(id))
    return resolve({ ...node, measured }, "fixed", { kind: "particle", size })
  }

  function widgetPlan(node: Node, size: DashboardWidgetSize, dimensions: DashboardFilesSize) {
    const body = particleBodyOf(node)
    const from = body === "workspace" ? boardCanvasPreset(node.id, node.data.size as WorkspaceCardSize)
      : body === "workspaceDashboard" && dashboardGridWidgetIdSchema.safeParse(node.id).success
        ? layout.widgetSizes?.find(entry => entry.id === node.id)?.size ?? "original" : null
    if (!from) return
    if (size === from) return
    return resolve({ ...node, measured: dimensions }, "fixed", { kind: "widget", from, to: size })
  }

  function previewWidget(id: string, size: ParticleSize | null) {
    if (!size) {
      if (resizing.current?.id === id && resizing.current.preview !== savingPreview.current) clearResize()
      if (!resizing.current) cache.current = null
      return
    }
    const node = nodeById.get(id)
    if (!node) return
    const preview = widgetPlan(node, size, canvasPresetDimensions(size))
    if (!preview) {
      clearResize()
      return preview === null ? false : undefined
    }
    resizing.current = { id, size, preview }
    setPositions(new Map(preview.placements.map(item => [item.id, item.position])))
    return true
  }

  const resizeWidget: ResizeWidget = (node, size, dimensions) => {
    if (widgetSave.current) {
      const previous = widgetSave.current
      const workspaceId = particles.getCurrentGraph()?.workspaceId
      return previous.then(async saved => {
        if (!saved) return false
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        if (!workspaceId || latest.current.particles.getCurrentGraph()?.workspaceId !== workspaceId) return false
        return handlers.current.resizeWidget(node, size, dimensions) ?? false
      })
    }
    const active = resizing.current
    const preview = active?.id === node.id && active.size === size ? active.preview : widgetPlan(node, size, dimensions)
    if (preview === null) {
      toast.error("There isn’t enough room for this size here.")
      return Promise.resolve(false)
    }
    if (!preview) return
    savingPreview.current = preview
    if (size !== "original" && particleBodyOf(node) === "workspaceDashboard") {
      setSavingWidget({ id: node.id, size })
      if (active?.preview !== preview) {
        resizing.current = { id: node.id, size, preview }
        setPositions(new Map(preview.placements.map(item => [item.id, item.position])))
      }
    }
    const job = preview.commit().then(saved => {
      if (!saved) toast.error("The new size could not be saved.", { id: "workspace-size-save" })
      return saved
    }).finally(() => {
      if (widgetSave.current === job) widgetSave.current = null
      if (savingPreview.current === preview) {
        savingPreview.current = null
        setSavingWidget(null)
        cache.current = null
      }
      if (resizing.current?.preview === preview) clearResize()
    })
    widgetSave.current = job
    return job
  }

  function previewResize(id: string, size: ParticleSize) {
    const preview = resize(id, size)
    if (preview && resizing.current?.preview === preview) return true
    resizing.current = preview ? { id, size, preview } : null
    setPositions(preview ? new Map(preview.placements.map(node => [node.id, node.position])) : null)
    showMagneticPreview(frame?.querySelector(".react-flow") ?? null, preview?.slot ?? null)
    return preview === null ? false : preview ? true : undefined
  }

  function clearResize() {
    if (!resizing.current) return
    resizing.current = null
    setPositions(null)
    showMagneticPreview(frame?.querySelector(".react-flow") ?? null, null)
  }

  const handlers = useRef({ resolve, resizeWidget, previewWidget, previewResize, clearResize, resize })
  handlers.current = { resolve, resizeWidget, previewWidget, previewResize, clearResize, resize }
  const groupResizeRef = particles.groupResize
  useLayoutEffect(() => {
    const unregister = bridge.register({
      resolve: (node, anchor) => handlers.current.resolve(node, anchor),
      previewWidget: (id, size) => handlers.current.previewWidget(id, size),
      resizeWidget: (node, size, dimensions) => handlers.current.resizeWidget(node, size, dimensions),
    })
    const groupResize = {
      preview: (id: string, size: ParticleSize) => handlers.current.previewResize(id, size),
      clear: () => handlers.current.clearResize(),
      commit: (id: string, size: ParticleSize) => {
        const active = resizing.current
        const plan = active?.id === id && active.size === size ? active.preview : handlers.current.resize(id, size)
        if (plan === null) {
          toast.error("There isn’t room for this size here.")
          return Promise.resolve(false)
        }
        return plan?.commit()
      },
    }
    groupResizeRef.current = groupResize
    return () => {
      unregister()
      if (groupResizeRef.current === groupResize) groupResizeRef.current = null
    }
  }, [bridge, groupResizeRef])

  return { positions, savingWidget }
}
