"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react"
import type { Edge, EdgeMouseHandler, Node, NodeChange, ReactFlowInstance, Rect, XYPosition } from "@xyflow/react"
import { z } from "zod"
import { canvasResizeDisplacementSchema } from "@/lib/workspace-canvas/resize-displacement"
import { Unlink } from "lucide-react"
import { CanvasContextMenu } from "@/components/ui/canvas-context-menu"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { useWorkspaceFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"
import { useDashboardSharedImages, type ImageCanvas } from "./use-dashboard-shared-images"
import { documentParticleKind } from "@/lib/workspace-canvas/particle-placement"
import { canvasDefaultPreset, canvasPresetDimensions, PARTICLE_SIZE_NAMES, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { particlePlacementBounds } from "@/features/workspace-particles/lib/particle-creation-placement"
import { toast } from "@/lib/toast"
import { overlaps } from "@/lib/workspace-canvas/canvas-chat-geometry"
import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { magneticNodeRect, measuredMagneticNodes } from "@/lib/workspace-canvas/magnetic-drag"
import { useWorkspacePlacementResize } from "./use-workspace-placement-resize"
import { readWorkspaceReducedMotion } from "./workspace-content-window-motion"

const prefix = "dashboard-document:"
const source = "dashboard-files"
type Size = { width: number; height: number }
const gap = 32
const placesSchema = z.array(z.object({
  resizeReturn: canvasResizeDisplacementSchema.optional(), size: z.enum(PARTICLE_SIZE_NAMES).optional(), id: z.string(), x: z.number().finite(), y: z.number().finite(), open: z.boolean(), linked: z.boolean(),
}))
type Places = z.infer<typeof placesSchema>
const emptyPlaces: Places = []
export const isDashboardDocument = (id: string) => id.startsWith(prefix)

function readPlaces(key: string): Places {
  try { return placesSchema.parse(JSON.parse(localStorage.getItem(key) ?? "[]")) }
  catch { return [] }
}

function beside(origin: Rect, obstacles: Rect[], size: Size): XYPosition {
  const candidates = obstacles.flatMap(rect => [
    { x: rect.x + rect.width + gap, y: origin.y }, { x: rect.x - gap - size.width, y: origin.y },
    { x: origin.x, y: rect.y + rect.height + gap }, { x: origin.x, y: rect.y - gap - size.height },
    { x: rect.x + rect.width + gap, y: rect.y }, { x: rect.x, y: rect.y + rect.height + gap },
  ])
  const distance = (point: XYPosition) => Math.hypot(point.x + size.width / 2 - origin.x - origin.width / 2,
    point.y + size.height / 2 - origin.y - origin.height / 2)
  const free = candidates.filter(point => obstacles.every(rect => !overlaps({ ...point, ...size }, rect, gap)))
  // Prefer the right-hand rail exit when the group's outer padding leaves space nearby.
  const right = free.filter(point => point.y === origin.y && point.x >= origin.x + origin.width &&
    point.x <= origin.x + origin.width + size.width / 2).sort((a, b) => a.x - b.x)[0]
  return right ?? free.sort((a, b) => distance(a) - distance(b))[0]
}

async function reveal(api: ReactFlowInstance, frame: HTMLElement, position: XYPosition, size: Size) {
  const bounds = frame.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const composer = frame.parentElement?.querySelector('[aria-label="Chat composer"]')?.getBoundingClientRect()
  const bottom = composer && composer.top > bounds.top ? Math.min(bounds.height, composer.top - bounds.top) : bounds.height
  const sidebar = frame.parentElement?.querySelector('[data-workspace-particle-navigation][data-state="open"]')
  const left = bounds.width >= 640 && sidebar ? Math.max(0, sidebar.getBoundingClientRect().right - bounds.left) : 0
  const top = 56
  const width = Math.max(1, bounds.width - left)
  const height = Math.max(1, bottom - top)
  const zoom = Math.min(1, Math.max(0.2, Math.min((width - 32) / size.width, (height - 32) / size.height)))
  const isCurrent = beginWorkspaceCameraIntent(api)
  await api.setViewport({
    zoom,
    x: left + width / 2 - (position.x + size.width / 2) * zoom,
    y: top + height / 2 - (position.y + size.height / 2) * zoom,
  }, { interpolate: "linear", duration: readWorkspaceReducedMotion() ? 0 : 260 })
  return isCurrent
}

export function useDashboardDocumentViewers(scope: { organizationId: string; userId: string; workspaceCanvasId?: string | null },
  flow: RefObject<ReactFlowInstance | null>, frame: HTMLElement | null, editable: boolean, enabled: boolean, canvas?: ImageCanvas) {
  const openImage = useDashboardSharedImages(scope, canvas)
  const library = useWorkspaceFileLibrary(scope)
  const key = "workspace:files:viewers:" + JSON.stringify([scope.userId, scope.organizationId, scope.workspaceCanvasId ?? "default"])
  const [stored, setStored] = useState<{ key: string; places: Places }>({ key: "", places: [] })
  const places = stored.key === key ? stored.places : emptyPlaces
  useEffect(() => { setStored({ key, places: readPlaces(key) }) }, [key])
  const [dragging, setDragging] = useState<Record<string, XYPosition>>({})
  const triggers = useRef(new Map<string, HTMLButtonElement>())
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  // Keep an open editor mounted during library revalidation. Its own read
  // and access-change subscription remain authoritative for note contents.
  const cachedNotes = useRef<{ key: string; items: Map<string, LibraryItem> }>({ key, items: new Map() })
  useEffect(() => {
    if (cachedNotes.current.key !== key || !library.loading) cachedNotes.current = { key, items: new Map() }
    for (const file of library.items) if (file.note) cachedNotes.current.items.set(file.id, file)
  }, [key, library.items, library.loading])
  const save = useCallback((next: Places) => {
    setStored({ key, places: next })
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Session layout remains available. */ }
  }, [key])
  const open = useCallback((item: LibraryItem, trigger?: HTMLButtonElement) => {
    const api = flow.current
    if (!api || !frame || !enabled) return
    const origin = api.getNode(source)
    if (!origin) return
    const from = api.getNodesBounds([origin])
    const obstacles = measuredMagneticNodes(api).flatMap(node => magneticNodeRect(node) ?? [])
    for (const el of frame.querySelectorAll("[data-canvas-particle-group]")) {
      const r = el.getBoundingClientRect()
      obstacles.push({ ...api.screenToFlowPosition({ x: r.left, y: r.top }), width: r.width / api.getZoom(), height: r.height / api.getZoom() })
    }
    if (item.fileType === "image") {
      const thumb = trigger?.closest("[data-dashboard-file-id]")?.querySelector("img")
      void openImage(item, image => beside(from, [from, ...obstacles], particlePlacementBounds(image)) ?? {
        x: from.x + from.width + gap, y: from.y,
      }, thumb).then(placed => {
        if (placed && frame.isConnected && flow.current === api)
          void reveal(api, frame, placed.position, particlePlacementBounds(placed))
      })
      return
    }
    const current = places.find(place => place.id === item.id)
    const bounds = canvasPresetDimensions(current?.size ?? canvasDefaultPreset(documentParticleKind(item)))
    const position = current ?? beside(from, [from, ...obstacles], bounds) ?? { x: from.x + from.width + gap, y: from.y }
    const place = current ?? { id: item.id, x: position.x, y: position.y, open: true, linked: true }
    if (!current?.open) save([...places.filter(p => p.id !== item.id), { ...place, open: true }])
    if (trigger) triggers.current.set(item.id, trigger)
    const previousFocus = document.activeElement
    void reveal(api, frame, place, bounds).then(isCurrent => requestAnimationFrame(() => {
      if (!isCurrent?.() || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return
      frame.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(prefix + item.id)}"] header[tabindex], .react-flow__node[data-id="${CSS.escape(prefix + item.id)}"] header h3[tabindex]`)?.focus({ preventScroll: true })
    }))
  }, [enabled, flow, frame, openImage, places, save])
  const close = useCallback((id: string) => {
    save(places.map(place => place.id === id ? { ...place, open: false } : place))
    const trigger = triggers.current.get(id)
    requestAnimationFrame(() => {
      const tile = trigger?.isConnected ? trigger : frame?.querySelector<HTMLElement>(`[data-dashboard-file-id="${CSS.escape(id)}"] button`)
      tile?.focus({ preventScroll: true })
    })
  }, [frame, places, save])
  async function disconnect(id: string) {
    setMenu(null)
    if (!isDashboardDocument(id)) {
      const particle = canvas?.getCurrentGraph()?.particles.find(item => item.id === id)
      if (canvas?.editable && particle?.type === "activity" && particle.data.filesImageLinked) {
        if (!await canvas.edit({ ...particle, data: { ...particle.data, filesImageLinked: false } }))
          toast.error("Could not disconnect this image.")
      }
      return
    }
    id = id.slice(prefix.length)
    save(places.map(place => place.id === id ? { ...place, linked: false } : place))
  }
  const owned = useMemo(() => new Map(places.filter(place => place.open).map(place =>
    [prefix + place.id, { ...place, size: place.size ?? canvasDefaultPreset("document") }])), [places])
  const { plan, preview, show } = useWorkspacePlacementResize(flow, owned)
  const resizeViewer = useCallback((id: string, size: ParticleSize) => {
    const result = plan(id, size)
    if (!result) { toast.error("This size overlaps a fixed canvas item or group boundary."); return }
    save(places.map(place => {
      const key = prefix + place.id
      const position = result.positions.get(key)
      if (position) return { ...place, ...position }
      return key === id ? { ...place, size } : place
    }))
  }, [places, plan, save])
  const viewers = useMemo(() => {
    const nodes: Node[] = []
    const edges: Edge[] = []
    for (const place of enabled ? places : []) {
      if (!place.open) continue
      const item = library.items.find(file => file.id === place.id) ?? (library.loading && !library.failed && cachedNotes.current.key === key
        ? cachedNotes.current.items.get(place.id) : undefined)
      if (!item || item.fileType === "image") continue
      const id = prefix + place.id
      const size = place.size ?? canvasDefaultPreset(documentParticleKind(item))
      const dimensions = canvasPresetDimensions(preview?.source === id ? preview.size : size)
      // Preserve React Flow's measured handles when it culls an offscreen viewer.
      nodes.push({ id, type: "dashboardDocument", position: dragging[id] ?? preview?.positions.get(id) ?? { x: place.x, y: place.y }, ...dimensions, measured: dimensions,
        ariaLabel: item.name, draggable: true, dragHandle: ".dashboard-document-drag", connectable: false, deletable: false,
        data: { item, organizationId: scope.organizationId, editable, size,
          onSize: editable ? (next: ParticleSize) => resizeViewer(id, next) : undefined,
          onSizePreview: editable ? (next: ParticleSize | null) => show(id, next) : undefined,
          onClose: () => close(item.id) } })
      if (place.linked) edges.push({ id, source, target: id, sourceHandle: "files-out", targetHandle: "in",
        type: "workspace-particle", ariaLabel: `Files to ${item.name}`, deletable: false, style: { stroke: "var(--muted-foreground)", strokeWidth: 2 } })
    }
    return { nodes, edges }
  }, [enabled, places, dragging, library.items, library.loading, library.failed, key, editable, scope.organizationId, close, resizeViewer, show, preview])
  const graphParticles = canvas?.graph?.particles
  const edges = useMemo(() => {
    const edges = [...viewers.edges]
    for (const particle of enabled ? graphParticles ?? [] : []) {
      if (particle.canvasHidden || particle.type !== "activity" || !particle.data.filesImageLinked) continue
      edges.push({ id: prefix + particle.id, source, target: particle.id, sourceHandle: "files-out", targetHandle: "in",
        type: "workspace-particle", ariaLabel: `Files to ${particle.title}`, deletable: false, style: { stroke: "var(--muted-foreground)", strokeWidth: 2 } })
    }
    return edges
  }, [enabled, graphParticles, viewers.edges])
  const { nodes } = viewers
  function changes(batch: NodeChange[]) {
    const moved = new Map<string, XYPosition>()
    const updates: Record<string, XYPosition> = {}
    for (const change of batch) {
      if (change.type !== "position" || !change.position) continue
      if (change.dragging) updates[change.id] = change.position
      else moved.set(change.id, change.position)
    }
    if (!moved.size && !Object.keys(updates).length) return
    setDragging(old => {
      const next = { ...old, ...updates }
      for (const id of moved.keys()) delete next[id]
      return next
    })
    if (moved.size) save(places.map(place => {
      const position = moved.get(prefix + place.id)
      return position && (place.x !== position.x || place.y !== position.y)
        ? { ...place, ...position, resizeReturn: undefined } : place
    }))
  }
  const connectionMenu: EdgeMouseHandler = (event, edge) => {
    event.preventDefault()
    event.stopPropagation()
    if (!isDashboardDocument(edge.target) && !canvas?.editable) return
    setMenu({ id: edge.target, x: event.clientX, y: event.clientY })
  }
  return { library, nodes, edges, hasNote: nodes.some(node => (node.data.item as LibraryItem).note), changes, open, connectionMenu, menu: menu && <CanvasContextMenu {...menu}
    items={[{ label: "Disconnect this link", icon: <Unlink /> }]} onClose={() => setMenu(null)} onSelect={() => disconnect(menu.id)} /> }
}
