"use client"

import { canvasMoveSlot } from "@/lib/workspace-canvas/canvas-move-arrangement"
import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import { useCallback, useContext, useEffect, useRef, useState, type RefObject } from "react"
import type { Node, OnNodeDrag, OnNodesChange, ReactFlowInstance, Rect, XYPosition } from "@xyflow/react"
import type { WorkspaceSelectionDragHandler } from "@/lib/workspace-canvas/drag-events"
import { nativeWorkspaceDragEvent } from "@/lib/workspace-canvas/drag-events"
import { magneticNodeRect, union, measuredMagneticNodes, magneticDragObstacles, snapCanvasDrag, showMagneticPreview } from "@/lib/workspace-canvas/magnetic-drag"
import { useWorkspaceMagneticTargets } from "./use-workspace-magnetic-targets"
import type { WorkspaceGroupArrangementController, WorkspaceGroupArrangementPreview } from "./use-workspace-group-arrangement"

import { DashboardContext } from "./workspace-dashboard-context"
import { groupFor } from "../../workspace-dashboard-layout"
import { createGroupDropHover } from "./workspace-group-drop"

import { CANVAS_FILE_DROP, canvasLibraryEntry, findCanvasFileDrop } from "./workspace-canvas-file-drop"
import { groupInsertion } from "@/lib/workspace-canvas/group-insertion"

type Drag = {
  fileId?: string
  fileTarget?: HTMLElement
  frames: Map<string, Rect>
  sourcePeers?: NonNullable<ReturnType<typeof magneticNodeRect>>[]
  groupsAtStart: Map<string, { group: string; position: XYPosition }>
  pointer?: XYPosition
  hover?: ReturnType<typeof createGroupDropHover>
  sourceGroup?: string
  raw: Node[]
  scene?: { source: Node[]; groups: ReturnType<typeof useWorkspaceMagneticTargets>; base: Node[]; byId: Map<string, Node>; obstacles: Rect[] }
  paint?: number
  pointerEvent?: Parameters<OnNodeDrag>[0]
  groupSlot?: string
  arrangement?: WorkspaceGroupArrangementPreview
  canvas: Element | null
  animatedPeers: Set<string>
  origins: Map<string, Node>
  destination: Node[]
  cancelled: boolean
}

type Inputs = {
  nodes: Node[]
  flow: RefObject<ReactFlowInstance | null>
  enabled: boolean
  frame?: HTMLElement | null
  arrangement?: WorkspaceGroupArrangementController
  commitInsertion?: (id: string, group: { id: string; title: string }, placed: Node[]) => Promise<boolean>
  onParticleDragStart?: () => void
  onNodesChange: OnNodesChange
  onNodeDragStop: OnNodeDrag
  onSelectionDragStop: WorkspaceSelectionDragHandler
}

const draggableTypes = new Set(["workspace-particle", "workspaceDashboard", "workspace", "workspace-person", "dashboardDocument"])

function isWithinSourceGroup(drag: Drag) {
  const bounds = drag.sourceGroup && drag.frames.get(drag.sourceGroup)
  const point = drag.pointer
  return Boolean(drag.raw.length === 1 &&
    drag.sourcePeers?.length && bounds && point &&
    point.x >= bounds.x && point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y && point.y <= bounds.y + bounds.height)
}

function updateFileDropTarget(drag: Drag, event: Parameters<OnNodeDrag>[0]) {
  const fileTarget = drag.fileId && findCanvasFileDrop(drag.canvas, event, drag.fileId) || undefined
  if (drag.fileTarget !== fileTarget) {
    drag.fileTarget?.removeAttribute("data-library-drag-over")
    drag.fileTarget = fileTarget
    fileTarget?.setAttribute("data-library-drag-over", "true")
  }
  return fileTarget
}

export function useWorkspaceMagneticDrag({
  nodes, flow, enabled, frame, arrangement, commitInsertion, onParticleDragStart, onNodesChange, onNodeDragStop, onSelectionDragStop,
}: Inputs) {
  const { layout, update } = useContext(DashboardContext)
  const active = useRef<Drag | null>(null)
  const consumed = useRef<Event | null>(null)
  const pendingArrangement = useRef<Map<string, XYPosition> | null>(null)
  const [positions, setPositions] = useState<Map<string, XYPosition> | null>(null)
  const groupForNode = useWorkspaceMagneticTargets()
  const previewMembers = useCallback((members: Node[] | null) => {
    setPositions(members ? new Map(members.map(node => [node.id, node.position])) : null)
  }, [])

  function paint(drag: Drag) {
    if (drag.pointerEvent) trackTargets(drag, drag.pointerEvent)
    drag.pointerEvent = undefined
    project(drag)
  }
  const currentPaint = useRef(paint)
  currentPaint.current = paint
  function requestProjection(drag: Drag) {
    if (drag.paint !== undefined || drag.cancelled) return
    drag.paint = requestAnimationFrame(() => {
      drag.paint = undefined
      if (active.current === drag && !drag.cancelled) currentPaint.current(drag)
    })
  }

  function cancel() {
    const drag = active.current
    if (pendingArrangement.current) {
      const pending = pendingArrangement.current
      pendingArrangement.current = null
      setPositions(current => current === pending ? null : current)
    }
    if (!drag) return
    if (drag.paint !== undefined) cancelAnimationFrame(drag.paint)
    drag.hover?.clear()
    drag.fileTarget?.removeAttribute("data-library-drag-over")
    drag.cancelled = true
    showMagneticPreview(drag.canvas, null)
    setPositions(null)
  }

  useEffect(() => {
    if (!enabled) {
      cancel()
      return
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !active.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    const cancelGesture = () => { if (active.current) cancel() }
    window.addEventListener("keydown", escape, true)
    window.addEventListener("blur", cancelGesture)
    window.addEventListener("touchcancel", cancelGesture, true)
    return () => {
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("blur", cancelGesture)
      window.removeEventListener("touchcancel", cancelGesture, true)
      if (active.current?.paint !== undefined) cancelAnimationFrame(active.current.paint)
      active.current?.fileTarget?.removeAttribute("data-library-drag-over")
      active.current?.hover?.clear()
      if (active.current) showMagneticPreview(active.current.canvas, null)
    }
  }, [enabled])

  const start: OnNodeDrag = (event, _node, moved) => {
    if (active.current || pendingArrangement.current) cancel()
    active.current = null
    const viewer = moved.length === 1 && particleBodyOf(moved[0]) === "dashboardDocument"
    if (!viewer && (!enabled || !moved.length || !moved.every(node => draggableTypes.has(particleBodyOf(node) ?? "")))) return
    if (moved.some(node => particleBodyOf(node) === "workspace-particle")) onParticleDragStart?.()
    const target = event.target instanceof Element ? event.target : null
    const drag: Drag = {
      groupsAtStart: new Map(nodes.flatMap(node => {
        const group = groupForNode(node.id)?.id
        return group && !node.hidden ? [[node.id, { group, position: { ...node.position } }] as const] : []
      })),
      fileId: moved.length === 1 ? canvasLibraryEntry(moved[0]) : undefined,
      frames: new Map(),
      raw: [],
      canvas: target?.closest(".react-flow") ?? frame?.querySelector(".react-flow") ?? null,
      animatedPeers: new Set(),
      origins: new Map(moved.map(node => [node.id, node])),
      destination: [],
      cancelled: false,
    }
    const base = sceneFor(drag).base
    const affected = new Set(moved.map(node => groupForNode(node.id)?.id))
    for (const node of base) {
      const group = groupForNode(node.id)
      const rect = group && affected.has(group.id) && magneticNodeRect(node)
      if (!group || !rect) continue
      const prior = drag.frames.get(group.id)
      drag.frames.set(group.id, prior ? union(prior, rect) : rect)
    }
    for (const [id, bounds] of drag.frames) {
      const member = moved.find(node => groupForNode(node.id)?.id === id)!
      drag.frames.set(id, groupForNode(member.id)!.frame(bounds))
    }
    active.current = drag
    if (moved.length === 1) {
      drag.sourceGroup = groupForNode(moved[0].id)?.id
      if (drag.sourceGroup && flow.current) {
        drag.sourcePeers = base.flatMap(node => {
          const rect = node.id !== moved[0].id && groupForNode(node.id)?.id === drag.sourceGroup && magneticNodeRect(node)
          return rect ? [rect] : []
        })
      }
      drag.hover = createGroupDropHover(drag.canvas, () => requestProjection(drag))
    }
  }

  // React Flow publishes coordinates before the drag-stop callback. Keep those
  // writes local until release so Escape cannot overwrite the saved layout.
  const changes: OnNodesChange = batch => {
    const drag = active.current
    const api = flow.current
    if (!drag || !api) return onNodesChange(batch)
    const other = batch.filter(change => change.type !== "position" || !drag.origins.has(change.id))
    if (other.length) {
      if (other.some(change => change.type !== "select")) drag.scene = undefined
      onNodesChange(other)
    }
    const moving = new Map<string, XYPosition>()
    let ended = false
    for (const change of batch) {
      if (change.type !== "position" || !drag.origins.has(change.id)) continue
      if (change.dragging !== undefined && change.position) moving.set(change.id, change.position)
      ended ||= change.dragging === false
    }
    if (ended) {
      // XYFlow ends an aborted multitouch drag without invoking drag-stop.
      queueMicrotask(() => {
        if (active.current !== drag) return
        cancel()
        active.current = null
      })
    }
    if (!moving.size || drag.cancelled) return
    const { byId } = sceneFor(drag)
    const previous = new Map(drag.raw.map(node => [node.id, node.position]))
    drag.raw = Array.from(drag.origins.keys()).flatMap(id => {
      const node = byId.get(id)
      return node ? [{ ...node, position: moving.get(id) ?? previous.get(id) ?? node.position }] : []
    })
    requestProjection(drag)
  }

  function sceneFor(drag: Drag) {
    if (drag.scene?.source === nodes && drag.scene.groups === groupForNode) return drag.scene
    const measured = flow.current ? measuredMagneticNodes(flow.current) : nodes
    const originals = new Map(nodes.map(node => [node.id, node.position]))
    // Ignore transient preview positions when building stationary obstacles.
    const base = measured.map(node => ({ ...node, position: originals.get(node.id) ?? node.position }))
    const obstacles = magneticDragObstacles(base, Array.from(drag.origins.values()), groupForNode)
    return drag.scene = { source: nodes, groups: groupForNode, base, byId: new Map(base.map(node => [node.id, node])), obstacles }
  }

  function project(drag: Drag) {
    const moved = drag.raw
    if (!flow.current || !moved.length) return
    drag.arrangement = undefined
    drag.groupSlot = undefined
    if (drag.fileTarget) {
      drag.destination = moved
      setPositions(new Map(moved.map(node => [node.id, node.position])))
      showMagneticPreview(drag.canvas, null)
      return
    }
    const target = drag.hover?.ready
    const preview = new Map(moved.map(node => [node.id, node.position]))
    const inSourceGroup = isWithinSourceGroup(drag)
    const sameSurface = drag.sourceGroup ? inSourceGroup && (!target || target === drag.sourceGroup) : !target
    if (arrangement && moved.length === 1 && sameSurface) {
      const arranged = arrangement.resolve(moved[0], "grid")
      if (arranged === null) {
        drag.destination = []
        if (target) drag.hover?.invalid(true)
        setPositions(preview)
        const bounds = magneticNodeRect(moved[0])
        const frame = drag.sourceGroup ? drag.frames.get(drag.sourceGroup) : undefined
        showMagneticPreview(drag.canvas, bounds && canvasMoveSlot(bounds, frame), true)
        return
      }
      const movingBounds = arranged?.groupId === (drag.sourceGroup ?? null) && magneticNodeRect(moved[0])
      if (arranged && movingBounds) {
        drag.arrangement = arranged
        drag.groupSlot = undefined
        if (target) drag.hover?.invalid(false)
        const position = {
          x: moved[0].position.x + arranged.slot.x - movingBounds.x,
          y: moved[0].position.y + arranged.slot.y - movingBounds.y,
        }
        const peers = arranged.placements.filter(item => item.id !== moved[0].id)
        drag.destination = [{ ...moved[0], position }, ...peers]
        for (const peer of peers) {
          drag.animatedPeers.add(peer.id)
          preview.set(peer.id, peer.position)
        }
        setPositions(preview)
        showMagneticPreview(drag.canvas, arranged.slot)
        return
      }
    }
    const { base, obstacles } = sceneFor(drag)
    const plan = target && drag.pointer && groupInsertion(moved[0], base, id => groupForNode(id)?.id === target, drag.pointer, layout.groupSizes?.find(size => size.id === target))
    drag.groupSlot = target
    if (target) {
      drag.hover?.invalid(!plan)
      drag.destination = []
      if (plan) {
        const rect = magneticNodeRect(moved[0])!
        const position = { x: moved[0].position.x + plan.slot.x - rect.x, y: moved[0].position.y + plan.slot.y - rect.y }
        drag.destination = [{ ...moved[0], position }, ...plan.placements]
        for (const peer of plan.placements) {
          drag.animatedPeers.add(peer.id)
          preview.set(peer.id, peer.position)
        }
      }
      setPositions(preview)
      showMagneticPreview(drag.canvas, plan ? plan.slot : null)
      return
    }
    setPositions(preview)
    const sourceFrame = inSourceGroup && drag.sourceGroup ? drag.frames.get(drag.sourceGroup) : undefined
    const snap = snapCanvasDrag(moved, obstacles, undefined, sourceFrame)
    drag.destination = snap && !snap.blocked ? moved.map(node => ({
      ...node, position: { x: node.position.x + snap.dx, y: node.position.y + snap.dy },
    })) : []
    showMagneticPreview(drag.canvas, snap?.bounds ?? null, snap?.blocked)
  }

  function trackTargets(drag: Drag, event: Parameters<OnNodeDrag>[0]) {
    const point = "changedTouches" in event ? event.changedTouches[0] : event
    if (point) drag.pointer = flow.current?.screenToFlowPosition({ x: point.clientX, y: point.clientY })
    const fileTarget = updateFileDropTarget(drag, event)
    if (fileTarget || particleBodyOf(drag.raw[0]) === "dashboardDocument") { drag.hover?.clear(); return }
    const pointer = drag.pointer
    const overPeer = pointer && drag.sourcePeers?.some(box => pointer.x >= box.x && pointer.x <= box.x + box.width &&
      pointer.y >= box.y && pointer.y <= box.y + box.height)
    drag.hover?.move(event, overPeer ? undefined : drag.sourceGroup)
    if (drag.origins.has("organization-overview") || (overPeer && drag.hover?.candidate === drag.sourceGroup)) drag.hover?.armCurrent()
  }

  const trackGroup: OnNodeDrag = event => {
    const drag = active.current
    if (!drag || drag.cancelled) return
    drag.pointerEvent = event
    requestProjection(drag)
  }

  const stop: OnNodeDrag = (event, node, moved) => {
    const drag = active.current
    if (!drag) return onNodeDragStop(event, node, moved)
    if (drag.paint !== undefined) cancelAnimationFrame(drag.paint)
    // Pointer-up can arrive between paints. Resolve against current measured geometry.
    drag.scene = undefined
    if (!drag.cancelled) {
      // XYFlow supplies the final positions even when the last move never painted.
      drag.raw = moved.filter(item => drag.origins.has(item.id))
      trackTargets(drag, event)
      project(drag)
    }
    const target = drag.hover?.ready
    drag.hover?.clear()
    consumed.current = event
    active.current = null
    setPositions(null)
    showMagneticPreview(drag.canvas, null)
    drag.fileTarget?.removeAttribute("data-library-drag-over")
    if (drag.cancelled || (!enabled && particleBodyOf(node) !== "dashboardDocument")) return
    // A collaborator may move, lock, or remove a member while the pointer is down.
    const members = nodes.filter(item => drag.origins.has(item.id))
    if (members.length !== drag.origins.size || members.some(item => {
      const origin = drag.origins.get(item.id)!.position
      return groupForNode(item.id)?.id !== drag.groupsAtStart.get(item.id)?.group || item.hidden || item.draggable === false || item.position.x !== origin.x || item.position.y !== origin.y
    })) return
    if (drag.fileTarget && drag.fileId) {
      drag.fileTarget.dispatchEvent(new CustomEvent(CANVAS_FILE_DROP, { cancelable: true, detail: { id: drag.fileId, commit: true } }))
      return
    }
    if (!drag.destination.length) return
    function saveFrames() {
      if (!drag) return
      const groupSizes = [...drag.frames].map(([id, frame]) => {
        const peers = [...drag.groupsAtStart].filter(([, peer]) => peer.group === id)
        const whole = !drag.groupSlot && peers.every(([key]) => drag.origins.has(key))
        const placed = whole && drag.destination.find(node => node.id === peers[0]?.[0])
        const dx = placed ? placed.position.x - peers[0][1].position.x : 0
        const dy = placed ? placed.position.y - peers[0][1].position.y : 0
        return { ...frame, id, x: frame.x + dx, y: frame.y + dy, at: Date.now() }
      })
      if (groupSizes.length) update({ positions: [], memberships: [], groupSizes })
    }
    const destinationGroup = drag.arrangement?.groupId ?? drag.groupSlot
    const peers = destinationGroup ? nodes.filter(item => !item.hidden && groupForNode(item.id)?.id === destinationGroup) : []
    if (destinationGroup) {
      if ((!drag.arrangement && target !== destinationGroup) || groupFor(layout, members[0].id)?.id !== drag.sourceGroup) return
      const originalPeers = [...drag.groupsAtStart.values()].filter(item => item.group === destinationGroup)
      if (peers.length !== originalPeers.length || peers.some(peer => {
        const previous = drag.groupsAtStart.get(peer.id)
        return !previous || previous.group !== destinationGroup || previous.position.x !== peer.position.x || previous.position.y !== peer.position.y
      })) return
    }
    if (drag.arrangement) {
      const originalPositions = new Map(nodes.map(item => [item.id, item.position]))
      const changed = drag.destination.filter(item => {
        const origin = originalPositions.get(item.id)
        return origin && (origin.x !== item.position.x || origin.y !== item.position.y)
      })
      if (!changed.length) return
      const pending = new Map(changed.map(item => [item.id, item.position]))
      pendingArrangement.current = pending
      setPositions(pending)
      const clearPending = () => {
        if (pendingArrangement.current !== pending) return
        pendingArrangement.current = null
        setPositions(current => current === pending ? null : current)
      }
      void drag.arrangement.commit().then(clearPending, clearPending)
      return
    }
    if (destinationGroup) {
      const anchor = peers[0]
      const group = anchor && groupFor(layout, anchor.id)
      if (!group) return
      if (commitInsertion) {
        void commitInsertion(members[0].id, group, drag.destination).then(ok => { if (ok) saveFrames() })
        return
      }
      update({ memberships: [{ id: members[0].id, group, at: Date.now() }], positions: [] })
    }
    saveFrames()
    const placed = drag.destination.map(item => ({ ...item, dragging: false }))
    onNodesChange(placed.map(item => ({ id: item.id, type: "position", position: item.position, dragging: false })))
    if (placed.length > 1) onSelectionDragStop(event, placed)
    else onNodeDragStop(event, placed[0], placed)
  }

  const stopSelection: WorkspaceSelectionDragHandler = (event, moved) => {
    // XYFlow dispatches node-stop and selection-stop for a selection box drag.
    if (consumed.current !== nativeWorkspaceDragEvent(event)) onSelectionDragStop(event, moved)
  }

  return {
    previewMembers,
    nodes: positions ? nodes.map(node => {
      const position = positions.get(node.id)
      const animate = active.current?.animatedPeers.has(node.id) || (position && positions === pendingArrangement.current)
      if (!position && !animate) return node
      return {
        ...node, position: position ?? node.position, dragging: !!position && positions !== pendingArrangement.current,
        className: animate ? (node.className ?? "") + " workspace-group-reordering" : node.className,
      }
    }) : nodes,
    onNodesChange: changes,
    onNodeDragStart: start,
    onNodeDrag: trackGroup,
    onNodeDragStop: stop,
    onSelectionDragStop: stopSelection,
  }
}
