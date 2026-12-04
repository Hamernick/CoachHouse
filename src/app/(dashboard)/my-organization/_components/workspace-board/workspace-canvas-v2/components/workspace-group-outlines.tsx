"use client"

import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import { useContext, useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { useNodes, useReactFlow, ViewportPortal, type Node, type Rect, type OnNodesChange } from "@xyflow/react"
import type { WorkspaceSelectionDragHandler } from "@/lib/workspace-canvas/drag-events"
import { MAGNETIC_PREVIEW_EVENT, type MagneticPreviewBounds, magneticNodeRect, union, measuredMagneticNodes, magneticDragObstacles, snapCanvasDrag, showMagneticPreview } from "@/lib/workspace-canvas/magnetic-drag"
import { useWorkspaceMagneticTargets } from "./use-workspace-magnetic-targets"
import { workspaceGroupFrameBounds } from "@/lib/workspace-canvas/group-frame"
import { WorkspaceGroupFrame } from "./workspace-group-frame"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { ParticleChatDestination, type CanvasChatParticle } from "@/components/workspace/work-composer-context"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { groupFor, groupMemberIds } from "../../workspace-dashboard-layout"
import { DashboardContext } from "./workspace-dashboard-context"

type PreviewMembers = (nodes: Node[] | null) => void

export function WorkspaceGroupOutlines({ nodes, sceneNodes = nodes, select, editable, onDragStop, onPreviewMembers }: {
  nodes: Node[]; sceneNodes?: Node[]; select: OnNodesChange; editable: boolean; onDragStop?: WorkspaceSelectionDragHandler; onPreviewMembers?: PreviewMembers
}) {
  // Subscribe to the projected canvas so frames follow their members during a drag.
  const liveNodes = useNodes()
  const { getNodesBounds } = useReactFlow()
  const groupForNode = useWorkspaceMagneticTargets()
  const { layout, update } = useContext(DashboardContext)
  const groups = useMemo(() => {
    const groups = new Map<string, { title: string; members: Node[] }>()
    for (const node of nodes) {
      if (node.hidden) continue
      const group = groupFor(layout, node.id)
      if (!group) continue
      const entry = groups.get(group.id) ?? { title: group.title, members: [] }
      entry.members.push(node)
      groups.set(group.id, entry)
    }
    return groups
  }, [nodes, layout])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const [placeholder, setPlaceholder] = useState<{ id: string; box: Rect } | null>(null)
  useEffect(() => {
    const canvas = layer?.closest(".react-flow")
    if (!canvas) return
    function preview(event: Event) {
      const id = canvas?.querySelector<HTMLElement>('[data-group-drop="ready"]')?.dataset.canvasParticleGroup
      const box = (event as CustomEvent<MagneticPreviewBounds | null>).detail
      setPlaceholder(id && box && !box.blocked ? { id, box } : null)
    }
    canvas.addEventListener(MAGNETIC_PREVIEW_EVENT, preview)
    return () => canvas.removeEventListener(MAGNETIC_PREVIEW_EVENT, preview)
  }, [layer])
  const [hovered, setHovered] = useState<string | null>(null)
  useEffect(() => {
    const canvas = layer?.closest(".react-flow")
    if (!layer || !canvas || !editable) return
    const frames = layer.children
    // Member nodes render above the group drag surface.
    function track(event: Event) {
      const pointer = event as globalThis.PointerEvent
      const target = pointer.target instanceof Element ? pointer.target : null
      const control = target?.closest<HTMLElement>("[data-canvas-particle-group]")
      if (control) return setHovered(control.dataset.canvasParticleGroup ?? null)
      if (target?.closest(".react-flow__panel")) return setHovered(null)
      const member = target?.closest<HTMLElement>(".react-flow__node")
      if (member?.dataset.id) return setHovered(groupFor(layout, member.dataset.id)?.id ?? null)
      for (const frame of frames) {
        const rect = frame.getBoundingClientRect()
        if (pointer.clientX >= rect.left && pointer.clientX <= rect.right && pointer.clientY >= rect.top && pointer.clientY <= rect.bottom) {
          setHovered(frame.getAttribute("data-canvas-particle-group"))
          return
        }
      }
      setHovered(null)
    }
    const clear = () => setHovered(null)
    canvas.addEventListener("pointermove", track, true)
    canvas.addEventListener("pointerleave", clear)
    return () => {
      canvas.removeEventListener("pointermove", track, true)
      canvas.removeEventListener("pointerleave", clear)
    }
  }, [editable, layer, layout])
  const live = new Map(liveNodes.map(node => [node.id, node]))
  return <ViewportPortal><div ref={setLayer} className="contents">{[...groups].map(([id, group]) => {
    const first = group.members[0]
    const delta = { x: (live.get(first.id)?.position.x ?? first.position.x) - first.position.x,
      y: (live.get(first.id)?.position.y ?? first.position.y) - first.position.y }
    const translating = group.members.every(node => {
      const position = live.get(node.id)?.position
      return position && position.x - node.position.x === delta.x && position.y - node.position.y === delta.y
    })
    const rects = group.members.flatMap(node => {
      const current = live.get(node.id)
      const projected = translating || (placeholder?.id === id && current?.className?.includes("workspace-group-reordering"))
      const rect = magneticNodeRect({ ...node, measured: current?.measured ?? node.measured,
        position: projected && current ? current.position : node.position })
      return rect ? [rect] : []
    })
    const membersBox = rects.length ? rects.reduce(union) : getNodesBounds(group.members)
    const slot = placeholder?.id === id ? placeholder.box : membersBox
    const x = Math.min(slot.x, membersBox.x), y = Math.min(slot.y, membersBox.y)
    const box = { x, y, width: Math.max(slot.x + slot.width, membersBox.x + membersBox.width) - x,
      height: Math.max(slot.y + slot.height, membersBox.y + membersBox.height) - y }
    const stored = layout.groupSizes?.find(size => size.id === id)
    const saved = translating && stored?.x != null && stored.y != null
      ? { ...stored, x: stored.x + delta.x, y: stored.y + delta.y } : stored
    const save = (rect: Rect) => update({ positions: [], memberships: [], groupSizes: [{ id, ...rect, at: Date.now() }] })
    const selectGroup = () => {
      const ids = new Set(group.members.map(node => node.id))
      select(liveNodes.filter(node => !!node.selected !== ids.has(node.id)).map(node => ({ type: "select", id: node.id, selected: ids.has(node.id) })))
    }
    return <WorkspaceGroupFrame key={id} id={id} title={group.title} bounds={box} editable={editable}
      hovered={hovered === id} selected={group.members.every(node => node.selected)}
      saved={saved}
      onSave={save}>
      {editable && renaming === id ? <GroupTitleInput title={group.title} finish={value => {
        setRenaming(null)
        if (value && value !== group.title) update({ positions: [], memberships: [], groupTitles: [{ id, title: value, at: Date.now() }] })
      }} /> : <GroupHandle save={save} groupForNode={groupForNode} sceneNodes={sceneNodes} title={group.title} members={group.members} bounds={workspaceGroupFrameBounds(box, saved)} movable={editable && group.members.every(node => node.draggable !== false)}
        change={select} onPreviewMembers={onPreviewMembers} onDragStop={onDragStop} selectGroup={selectGroup} />}
      <GroupActions title={group.title} members={group.members} selectGroup={selectGroup}
        rename={editable ? () => setRenaming(id) : undefined}
        ungroup={editable ? () => {
          const at = Date.now()
          update({ positions: [], memberships: groupMemberIds(layout, new Set([id])).map(id => ({ id, group: null, at })) })
        } : undefined} />
    </WorkspaceGroupFrame>
  })}</div></ViewportPortal>
}

function GroupActions({ title, members, selectGroup, rename, ungroup }: {
  title: string; members: Node[]; selectGroup: () => void; rename?: () => void; ungroup?: () => void
}) {
  const [open, setOpen] = useState(false)
  const openingRename = useRef(false)
  const destination = useContext(ParticleChatDestination)
  const selected = members.every(node => node.selected)
  function addToChat() {
    const add = destination?.current
    if (!add) return toast.error("Chat is unavailable in this workspace.")
    const particles: CanvasChatParticle[] = []
    const widgets: string[] = []
    for (const node of members) {
      if (particleBodyOf(node) === "workspace-particle") particles.push(node.data.particle as CanvasChatParticle)
      else widgets.push(typeof node.data.title === "string" ? node.data.title : node.ariaLabel ?? node.id)
    }
    const problem = add({ groupTitle: title, particles, widgets })
    if (problem) toast.error(problem)
  }
  return <div className={cn(
    "pointer-events-none absolute inset-x-0 top-0",
    // Keep only the buttons above React Flow's elevated selected nodes.
    selected && "[&>div]:z-auto [&>div>button]:z-[1050]"
  )}>
    <CanvasCornerActions title={`${title} group`} selected={selected} open={open}
      setOpen={setOpen} onAddToChat={addToChat} onCloseAutoFocus={event => {
        if (openingRename.current) {
          event.preventDefault()
          openingRename.current = false
          rename?.()
        }
      }}>
      <DropdownMenuItem onSelect={selectGroup}>Select group</DropdownMenuItem>
      {rename && <DropdownMenuItem onSelect={() => {
        openingRename.current = true
      }}>Rename</DropdownMenuItem>}
      {ungroup && <DropdownMenuItem onSelect={ungroup}>Ungroup</DropdownMenuItem>}
    </CanvasCornerActions>
  </div>
}

function GroupTitleInput({ title, finish }: { title: string; finish: (value?: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  function close(save: boolean, restoreFocus: boolean) {
    if (done.current) return
    done.current = true
    const frame = input.current?.closest("[data-canvas-particle-group]")
    finish(save ? input.current?.value.trim() : undefined)
    if (restoreFocus) requestAnimationFrame(() => frame?.querySelector<HTMLButtonElement>("[data-movable]")?.focus())
  }
  return <Input ref={input} aria-label="Group name" defaultValue={title} maxLength={180}
    className="nodrag nopan pointer-events-auto absolute bottom-full left-0 h-8 w-64 max-w-full bg-background"
    onPointerDown={event => event.stopPropagation()} onBlur={() => close(true, false)}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.nativeEvent.isComposing) return
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault()
        close(event.key === "Enter", true)
      }
    }} />
}

type Gesture = {
  pointer: number
  x: number
  y: number
  zoom: number
  members: Node[]
  bounds: Rect
  moved: boolean
  scene?: { source: Node[]; groups: ReturnType<typeof useWorkspaceMagneticTargets>; obstacles: Rect[] }
  paint?: number
  sample?: PointerEvent<HTMLButtonElement>
  target: HTMLButtonElement
  cleanup: () => void
}

function translateMembers(members: Node[], dx: number, dy: number) {
  return members.map(node => ({
    ...node,
    position: { x: node.position.x + dx, y: node.position.y + dy },
  }))
}

function GroupHandle({ save, title, members, bounds, groupForNode, sceneNodes, movable, change, selectGroup, onDragStop, onPreviewMembers }: {
  save: (rect: Rect) => void
  groupForNode: ReturnType<typeof useWorkspaceMagneticTargets>
  sceneNodes: Node[]
  title: string; members: Node[]; bounds: Rect; movable: boolean; change: OnNodesChange
  selectGroup: () => void; onDragStop?: WorkspaceSelectionDragHandler; onPreviewMembers?: PreviewMembers
}) {
  const flow = useReactFlow()
  const gesture = useRef<Gesture | null>(null)
  useEffect(() => () => gesture.current?.cleanup(), [])

  const currentMove = useRef(move)
  currentMove.current = move
  function requestMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current
    if (!drag || event.pointerId !== drag.pointer) return
    drag.sample = event
    if (drag.paint !== undefined) return
    drag.paint = requestAnimationFrame(() => {
      drag.paint = undefined
      if (gesture.current === drag && drag.sample) currentMove.current(drag.sample, false)
    })
  }

  function cancel() {
    const start = gesture.current
    if (!start) return
    gesture.current = null
    start.cleanup()
    if (start.target.hasPointerCapture(start.pointer)) start.target.releasePointerCapture(start.pointer)
  }

  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (!movable || !event.isPrimary || event.button !== 0 || gesture.current) return
    event.stopPropagation()
    const target = event.currentTarget
    const controller = new AbortController()
    target.ownerDocument.addEventListener("keydown", key => {
      if (key.key !== "Escape") return
      key.preventDefault()
      key.stopPropagation()
      cancel()
    }, { capture: true, signal: controller.signal })
    target.ownerDocument.defaultView?.addEventListener("blur", cancel, { signal: controller.signal })
    target.setPointerCapture(event.pointerId)
    const start: Gesture = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY, zoom: flow.getZoom(),
      members, bounds, moved: false, target,
      cleanup: () => {
        controller.abort()
        if (start.paint !== undefined) cancelAnimationFrame(start.paint)
        onPreviewMembers?.(null)
        showMagneticPreview(target, null)
      },
    }
    gesture.current = start
    selectGroup()
  }

  function move(event: PointerEvent<HTMLButtonElement>, final: boolean) {
    const start = gesture.current
    if (!start || start.pointer !== event.pointerId) return
    if (!movable) {
      cancel()
      return
    }
    const dx = (event.clientX - start.x) / start.zoom
    const dy = (event.clientY - start.y) / start.zoom
    if (final) {
      gesture.current = null
      start.cleanup()
    }
    if (!start.moved && Math.hypot(dx, dy) * start.zoom < 4) return
    start.moved = true
    const moved = translateMembers(start.members, dx, dy)
    const movingBox = { ...start.bounds, x: start.bounds.x + dx, y: start.bounds.y + dy }
    if (final || start.scene?.source !== sceneNodes || start.scene.groups !== groupForNode) {
      start.scene = { source: sceneNodes, groups: groupForNode,
        obstacles: magneticDragObstacles(measuredMagneticNodes(flow), moved, groupForNode) }
    }
    const snap = snapCanvasDrag(moved, start.scene.obstacles, movingBox)
    if (final) {
      if (snap && !snap.blocked) commit(translateMembers(moved, snap.dx, snap.dy))
    } else {
      showMagneticPreview(start.target, snap?.bounds ?? null, snap?.blocked)
      onPreviewMembers?.(moved)
    }

    function commit(nodes: Node[]) {
      // Membership and positions can change remotely during the local preview.
      if (!start || members.length !== start.members.length) return
      const origins = new Map(start.members.map(node => [node.id, node.position]))
      if (members.some(member => {
        const origin = origins.get(member.id)
        return !origin || member.position.x !== origin.x || member.position.y !== origin.y
      })) return
      const dx = nodes[0].position.x - start.members[0].position.x
      const dy = nodes[0].position.y - start.members[0].position.y
      save({ ...start.bounds, x: start.bounds.x + dx, y: start.bounds.y + dy })
      change(nodes.map(node => ({ id: node.id, type: "position", position: node.position, dragging: false })))
      onDragStop?.(event.nativeEvent, nodes)
    }
  }
  // The button stays in normal flow so its negative-z hit area is anchored to the frame, behind member nodes.
  return <Button variant="ghost" type="button" size="sm"
    className="nodrag nopan pointer-events-auto flex -mt-8 h-8 max-w-full justify-start touch-none select-none text-muted-foreground data-[movable=true]:before:absolute data-[movable=true]:before:inset-0 data-[movable=true]:before:-z-10 data-[movable=true]:before:rounded-3xl data-[movable=true]:cursor-grab data-[movable=true]:active:cursor-grabbing"
    data-movable={movable} aria-label={`Select ${title} group`} title={movable ? `Drag to move ${title}` : title}
    onClick={event => { if (!movable || event.detail === 0) selectGroup() }}
    onPointerDown={begin}
    onPointerMove={requestMove}
    onPointerUp={event => move(event, true)}
    onPointerCancel={event => { if (event.pointerId === gesture.current?.pointer) cancel() }}
    onLostPointerCapture={event => { if (event.pointerId === gesture.current?.pointer) cancel() }}
  >{title}</Button>
}
