"use client"

import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject, type MouseEvent } from "react"
import { type Node, type NodeChange, type ReactFlowInstance, type Viewport } from "@xyflow/react"
import { Group, Ungroup } from "lucide-react"
import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { viewportShowsParticle } from "@/lib/workspace-canvas/focus-viewport"
import { useWorkspacePlacementResize } from "./use-workspace-placement-resize"
import { workspaceGroupFrameBounds } from "@/lib/workspace-canvas/group-frame"
import { toast } from "@/lib/toast"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { createCanvasActionMenuRegistry } from "@/components/workspace/canvas-action-menu-registry"
import { groupMemberIds, groupFor, homeGroup, starterCards } from "../../workspace-dashboard-layout"
import { dashboardGridWidgetIdSchema, dashboardWidgetDimensions, dashboardPreset, type DashboardFilesSize } from "@/features/workspace-particles/dashboard-widgets"
import type { ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import type { ParticleLibraryTool } from "@/features/workspace-particles/client"
import { DashboardContext, useDashboardPlacement } from "./workspace-dashboard-context"
import { readWorkspaceReducedMotion } from "./workspace-content-window-motion"
import { WorkspaceDashboardParticle, type DashboardCardData } from "./workspace-dashboard-particle"
import type { createWorkspaceGroupArrangementBridge } from "./use-workspace-group-arrangement"

export const starterIds = starterCards.map(card => card.id as string)


function dashboardFrame(frame: HTMLElement) {
  const height = frame.clientHeight
  const composer = frame.parentElement?.querySelector('[aria-label="Chat composer"]')?.getBoundingClientRect()
  const available = Math.max(height / 2, Math.min(height, (composer?.top ?? Infinity) - frame.getBoundingClientRect().top))
  const navigation = frame.parentElement?.querySelector('[data-workspace-particle-navigation][data-state="open"]')
  const inset = frame.clientWidth >= 640 && navigation
    ? Math.max(0, navigation.getBoundingClientRect().right - frame.getBoundingClientRect().left + 8) : 0
  const width = frame.clientWidth - inset
  return { available, inset, width }
}

export function useWorkspaceDashboard({ flow, enabled, editable, ready, initialViewport, scopeKey, frame, data, arrangement, toolIds = [] }: {
  flow: RefObject<ReactFlowInstance | null>; enabled: boolean; editable: boolean; ready: boolean; initialViewport?: Viewport | null
  arrangement?: Pick<ReturnType<typeof createWorkspaceGroupArrangementBridge>, "resizeWidget" | "previewWidget">
  toolIds?: readonly string[]; scopeKey: string; frame: HTMLElement | null; data: Record<DashboardCardData["title"], DashboardCardData>
}) {
  const { layout, update } = useContext(DashboardContext)
  const [selected, setSelected] = useState<string[]>([])
  const [drag, setDrag] = useState<Record<string, { x: number; y: number }>>({})
  const [menus] = useState(createCanvasActionMenuRegistry)
  const visited = useRef("")
  const place = useDashboardPlacement()
  const visible = useMemo(() => starterCards.filter(card => !layout.positions.find(entry => entry.id === card.id)?.hidden), [layout.positions])
  const placements = useMemo(() => new Map(visible.map(card => {
    const stored = layout.positions.find(item => item.id === card.id)
    return [card.id, { x: stored?.x ?? card.x, y: stored?.y ?? card.y, resizeReturn: stored?.resizeReturn,
      size: dashboardPreset(card.id, layout.widgetSizes?.find(item => item.id === card.id)?.size) }] as const
  })), [visible, layout.positions, layout.widgetSizes])
  const { plan: boardResize, preview: boardPreview, show: showBoardResize } = useWorkspacePlacementResize(flow, placements)
  const tools = useMemo<ParticleLibraryTool[]>(() => enabled ? starterCards.map(card => ({
    id: card.id, title: card.title, subtitle: "", visible: visible.includes(card),
    preview: <WorkspaceDashboardParticle data={data[card.title]} />,
    drag: { kind: "dashboard", workspaceId: data[card.title].scope.organizationId, id: card.id },
    onPlace: show => { if (editable) place(card, show) },
  })) : [], [data, editable, enabled, place, visible])
  const setFileGrid = useCallback((density: DashboardFilesSize) => {
    if (!editable) return
    update({ positions: [], memberships: [], filesSize: { ...density, at: Date.now() } })
  }, [editable, update])
  const resizeWidget = useCallback((card: typeof starterCards[number], size: ParticleSize) => {
    if (!editable) return
    const id = dashboardGridWidgetIdSchema.safeParse(card.id)
    const api = flow.current
    if (!id.success || !api) return
    const source = api.getNode(id.data)
    if (!source || source.hidden) return
    const dimensions = dashboardWidgetDimensions(card, size)
    const groupedResize = arrangement?.resizeWidget(source, size, dimensions)
    if (groupedResize) {
      void groupedResize.catch(() => toast.error("Could not save the new particle size."))
      return
    }
    if (dashboardPreset(card.id, layout.widgetSizes?.find(entry => entry.id === card.id)?.size) === size) return
    const plan = boardResize(card.id, size)
    if (!plan) {
      toast.error("There isn’t room for this size here.")
      return
    }
    const at = Math.max(Date.now(), ...layout.positions.map(p => p.at + 1), ...layout.widgetSizes?.map(p => p.at + 1) ?? [])
    const positions = starterCards.flatMap(peer => {
      const point = plan.positions.get(peer.id)
      return point ? [{ id: peer.id, ...point, at }] : []
    })
    update({ positions, memberships: [], widgetSizes: [{ id: id.data, size, at }] })
  }, [arrangement, boardResize, editable, flow, layout, update])
  const nodes = useMemo<Node[]>(() => enabled ? visible.map(card => {
    const content = data[card.title]
    const widgetSize = dashboardPreset(card.id, layout.widgetSizes?.find(entry => entry.id === card.id)?.size)
    const dimensions = dashboardWidgetDimensions(card, widgetSize)
    const { width, height } = dimensions
    return {
      id: card.id, type: "workspaceDashboard", className: content.title === "Files" ? "workspace-files-grid-node" : undefined, width, height, measured: { width, height },
      position: boardPreview?.positions.get(card.id) ?? drag[card.id] ?? layout.positions.find(position => position.id === card.id) ?? { x: card.x, y: card.y },
      data: { ...content, onRemove: editable ? () => place(card, false) : undefined,
        widgetSize, onSizePreview: editable ? (size: ParticleSize | null) => arrangement?.previewWidget(card.id, size) ?? showBoardResize(card.id, size) : undefined,
        onSize: editable ? (size: ParticleSize) => resizeWidget(card, size) : undefined,
        ...(content.title === "Files" && { size: dimensions, density: layout.filesSize, onDensityChange: editable ? setFileGrid : undefined }),
      },
      selected: selected.includes(card.id), draggable: editable, connectable: false, ariaLabel: card.title,
    }
  }) : [], [enabled, arrangement, boardPreview, showBoardResize, data, visible, selected, drag, layout.positions, layout.widgetSizes, editable, layout.filesSize, setFileGrid, place, resizeWidget])

  function changes(batch: NodeChange[]) {
    const positions = []
    for (const change of batch) {
      if (change.type === "select") setSelected(old => change.selected ? [...new Set([...old, change.id])] : old.filter(id => id !== change.id))
      if (change.type !== "position" || !change.position || !editable) continue
      const { id, position } = change
      if (change.dragging) setDrag(old => ({ ...old, [id]: position }))
      else {
        const card = starterCards.find(card => card.id === id)
        if (card) positions.push({ id: card.id, ...position, at: Date.now() })
        setDrag(old => { const next = { ...old }; delete next[id]; return next })
      }
    }
    if (positions.length) update({ memberships: [], positions })
  }

  const focus = useCallback((ids: readonly string[], animate = true) => {
    const api = flow.current
    if (!frame || !api) return false
    const targets = api.getNodes().filter(node => !node.hidden && ids.includes(node.id))
    if (!targets.length) return false
    const bounds = api.getNodesBounds(targets)
    const group = groupFor(layout, targets[0].id)
    const size = layout.groupSizes?.find(entry => entry.id === group?.id)
    if (group && targets.every(node => groupFor(layout, node.id)?.id === group.id) &&
        api.getNodes().every(node => node.hidden || groupFor(layout, node.id)?.id !== group.id || ids.includes(node.id))) {
      Object.assign(bounds, workspaceGroupFrameBounds(bounds, size))
    }
    const { available, inset, width } = dashboardFrame(frame)
    const zoom = Math.max(0.2, Math.min(1, (width - 48) / Math.max(1, bounds.width), (available - 48) / Math.max(1, bounds.height)))
    const centeredOn = (target: typeof bounds) => ({
      zoom, x: inset + width / 2 - (target.x + target.width / 2) * zoom,
      y: available / 2 - (target.y + target.height / 2) * zoom,
    })
    let viewport = centeredOn(bounds)
    // At minimum zoom, a widely spaced Home group can surround an empty screen.
    const screen = { x: inset, y: 0, width, height: available }
    if (!animate && !targets.some(node => viewportShowsParticle(viewport, screen, api.getNodesBounds([node])))) {
      viewport = centeredOn(api.getNodesBounds([targets[0]]))
    }
    beginWorkspaceCameraIntent(api)
    void api.setViewport(viewport, { duration: animate && !readWorkspaceReducedMotion() ? 260 : 0 })
    return true
  }, [flow, frame, layout])
  useEffect(() => {
    if (!enabled || !ready || !frame || initialViewport === undefined || visited.current === scopeKey) return
    const id = requestAnimationFrame(() => {
      const api = flow.current
      if (!api || !frame.clientWidth || !frame.clientHeight) return
      const visible = api.getNodes().filter(node => !node.hidden)
      if (!visible.length) return
      if (initialViewport) {
        const { width, available, inset } = dashboardFrame(frame)
        const screen = { x: inset, y: 0, width, height: available }
        if (visible.some(node => viewportShowsParticle(initialViewport, screen, api.getNodesBounds([node])))) {
          visited.current = scopeKey
          beginWorkspaceCameraIntent(api)
          void api.setViewport(initialViewport, { duration: 0 })
          return
        }
      }
      const members = visible.filter(node => groupFor(layout, node.id)?.id === homeGroup.id)
      const starters = visible.filter(node => starterIds.includes(node.id))
      const targets = members.length ? members : starters.length ? starters : visible.slice(0, 1)
      if (focus(targets.map(node => node.id), false)) visited.current = scopeKey
    })
    return () => cancelAnimationFrame(id)
  }, [enabled, ready, frame, initialViewport, scopeKey, focus, flow, layout, nodes])

  function context(event: Pick<MouseEvent, "target" | "preventDefault">, targets: Node[]) {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, a, [contenteditable="true"], [role="menu"], [role="dialog"], [data-particle-assignment-rail]')) return
    const id = target?.closest<HTMLElement>(".react-flow__node")?.dataset.id
    const menu = id ? menus.get(id) : targets.map(node => menus.get(node.id)).find(item => item?.openOnCanvas)
    if (!menu?.openOnCanvas) return
    event.preventDefault()
    menu.openOnCanvas()
  }

  function groupActions(anchorId: string) {
    const api = flow.current
    const anchor = api?.getNode(anchorId)
    if (!api || !anchor || !enabled || !editable) return null
    const targets = anchor.selected ? api.getNodes().filter(node => node.selected) : [anchor]
    if (!targets.length || !targets.every(node => !node.hidden && (starterIds.includes(node.id) ||
      particleBodyOf(node) === "workspace-particle" || toolIds.includes(node.id)))) return null
    const ids = targets.map(node => node.id)
    const memberships = ids.map(id => groupFor(layout, id))
    const knownIds = [...new Set([...starterIds, ...layout.memberships.map(entry => entry.id)])]
    const first = memberships[0]?.id
    const wholeGroup = first && memberships.every(group => group?.id === first) &&
      knownIds.filter(id => groupFor(layout, id)?.id === first).length === ids.length
    const canGroup = ids.length > 1 && !wholeGroup
    const canUngroup = memberships.some(Boolean)
    if (!canGroup && !canUngroup) return null
    function apply(ungroup: boolean) {
      const affected = new Set(memberships.map(group => group?.id).filter(Boolean))
      const members = ungroup ? groupMemberIds(layout, affected) : ids
      const titles = new Set(knownIds.map(id => groupFor(layout, id)?.title))
      let number = 1
      while (titles.has(`Group ${number}`)) number++
      const group = ungroup ? null : { id: crypto.randomUUID(), title: `Group ${number}` }
      const at = Date.now()
      const next = members.map(id => ({ id, group, at }))
      if (!ungroup) {
        for (const groupId of affected) {
          const remaining = knownIds.filter(id => groupFor(layout, id)?.id === groupId && !ids.includes(id))
          if (remaining.length === 1) next.push({ id: remaining[0], group: null, at })
        }
      }
      update({ positions: [], memberships: next })
    }
    return <>
      <DropdownMenuSeparator />
      {canGroup && <DropdownMenuItem onSelect={() => apply(false)}><Group aria-hidden />Group</DropdownMenuItem>}
      {canUngroup && <DropdownMenuItem onSelect={() => apply(true)}><Ungroup aria-hidden />Ungroup</DropdownMenuItem>}
    </>
  }
  return { nodes, tools, changes, focus, menus, groupActions, context }
}
