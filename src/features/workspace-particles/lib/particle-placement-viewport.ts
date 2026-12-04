import { beginWorkspaceCameraIntent, captureWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { overlaps } from "@/lib/workspace-canvas/canvas-chat-geometry"
import { readWorkspaceCanvasSpace, workspaceFocusViewport } from "@/lib/workspace-canvas/focus-viewport"
import type { ReactFlowInstance, Rect, Viewport } from "@xyflow/react"
import type { Particle, ParticleGraph, ParticlePosition } from "../types"
import { PARTICLE_PLACEMENT_GAP, particleCreationPosition, particlePlacementBounds } from "./particle-creation-placement"

export type ParticlePlacementViewport = Pick<ReactFlowInstance, "setCenter" | "getZoom" | "getViewport" | "getNodes">

const activeReveals = new WeakMap<object, () => boolean>()
const frameSelector = "[data-workspace-canvas-flow-frame]"
const padding = 24

function unionBounds(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y))
  return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y }
}

/** The anchored composer moves with the scene. Measure its painted canvas footprint. */
export function readAnchoredChatBounds(flow: Pick<ParticlePlacementViewport, "getViewport">): Rect | undefined {
  const frame = document.querySelector(frameSelector)
  const chat = frame?.closest(".workspace-layout-surface")?.querySelector<HTMLElement>("[data-workspace-canvas-chat]")
  if (!frame || !chat || chat.closest('[hidden], [inert], [aria-hidden="true"]') || getComputedStyle(chat).visibility === "hidden") return
  const box = frame.getBoundingClientRect(), view = flow.getViewport()
  const planning = chat.querySelector("[data-workspace-chat-planning]")
  const rectangles = [chat, planning, chat.querySelector("[data-work-sidebar]")].flatMap(element => {
    const rect = element?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return []
    return [{ x: (rect.left - box.left - view.x) / view.zoom, y: (rect.top - box.top - view.y) / view.zoom, width: rect.width / view.zoom, height: rect.height / view.zoom }]
  })
  return rectangles.length ? unionBounds(rectangles) : undefined
}

function isVisible(target: Rect, viewport: Viewport, space: NonNullable<ReturnType<typeof readWorkspaceCanvasSpace>>) {
  const { zoom, x, y } = viewport
  const box = { x: target.x * zoom + x, y: target.y * zoom + y, width: target.width * zoom, height: target.height * zoom }
  return box.x >= padding && box.y >= padding && box.x + box.width <= space.frame.width - padding && box.y + box.height <= space.frame.height - padding &&
    space.obstacles.every(obstacle => !overlaps(box, obstacle, padding))
}

export function placeParticleBesideChat(flow: ParticlePlacementViewport | null, graph: ParticleGraph, particle: Particle, fromWork = false): ParticlePosition {
  const measurements = particlePlacementMeasurements(flow)
  const chat = flow && readAnchoredChatBounds(flow)
  if (!flow || !chat) return particleCreationPosition(graph, particle, undefined, measurements)

  const { width, height } = particlePlacementBounds(particle)
  const gap = PARTICLE_PLACEMENT_GAP
  const centerX = chat.x + (chat.width - width) / 2, centerY = chat.y + (chat.height - height) / 2
  const reserved = [...measurements, { id: "workspace-chat", ...chat }]
  if (fromWork) {
    return particleCreationPosition(graph, particle, undefined, reserved, { x: chat.x + chat.width + gap, y: chat.y })
  }
  const candidates = [
    { x: centerX, y: chat.y - height - gap },
    { x: chat.x + chat.width + gap, y: centerY },
    { x: chat.x - width - gap, y: centerY },
    { x: centerX, y: chat.y + chat.height + gap },
  ].map(origin => particleCreationPosition(graph, particle, undefined, reserved, origin))

  const space = readWorkspaceCanvasSpace(true), viewport = flow.getViewport()
  const distance = (point: ParticlePosition) => Math.hypot(point.x - centerX, point.y - centerY)
  const nearby = candidates.filter(position => space && isVisible({ ...position, width, height }, viewport, space))
  return (nearby.length ? nearby : candidates).sort((a, b) => distance(a) - distance(b))[0]!
}

/** Keep a placed branch visible at the current zoom when it fits. */
export function revealChatPlacement(flow: ParticlePlacementViewport, particles: readonly Particle[], root = particles[0]) {
  if (!root || !particles.length) return
  const space = readWorkspaceCanvasSpace(true)
  if (!space) return revealParticlePlacement(flow, root)
  const viewport = flow.getViewport()
  const group = unionBounds(particles.map(particle => particlePlacementBounds(particle, true)))
  if (isVisible(group, viewport, space)) return
  const rootBounds = particlePlacementBounds(root, true)
  const docked = document.querySelector(frameSelector)?.closest(".workspace-layout-surface")?.querySelector("[data-workspace-chat-docked][data-workspace-canvas-chat]")
  const chat = !docked && readAnchoredChatBounds(flow)
  const withChat = chat ? workspaceFocusViewport(space.frame, unionBounds([group, chat]), space.obstacles, viewport.zoom) : null
  const groupView = workspaceFocusViewport(space.frame, group, space.obstacles, viewport.zoom)
  const rootView = workspaceFocusViewport(space.frame, rootBounds, space.obstacles, viewport.zoom)
  const keepsZoom = (view: Viewport | null | undefined) => view?.zoom === viewport.zoom
  const target = docked ? groupView ?? rootView : keepsZoom(withChat) ? withChat : keepsZoom(groupView) ? groupView : keepsZoom(rootView) ? rootView : rootView ?? groupView
  if (!target) return
  beginWorkspaceCameraIntent(flow)
  return flow.setCenter((space.frame.width / 2 - target.x) / target.zoom, (space.frame.height / 2 - target.y) / target.zoom, {
    zoom: target.zoom,
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260,
    ease: t => t * t * (3 - 2 * t), interpolate: "linear",
  }).catch(() => undefined)
}

/** Reveal a new location only when it lies outside the current canvas view. */
export function revealParticlePlacement(flow: ParticlePlacementViewport | null, particle: Particle) {
  if (!flow) return
  const bounds = particlePlacementBounds(particle)
  const canvas = document.querySelector(frameSelector)?.getBoundingClientRect()
  const viewport = flow.getViewport()
  const x = bounds.x * viewport.zoom + viewport.x
  const y = bounds.y * viewport.zoom + viewport.y
  if (!activeReveals.get(flow)?.() && canvas && x >= 32 && y >= 32 && x + bounds.width * viewport.zoom <= canvas.width - 32 && y + bounds.height * viewport.zoom <= canvas.height - 96) return
  const ticket = beginWorkspaceCameraIntent(flow)
  activeReveals.set(flow, ticket)
  const settled = () => { if (activeReveals.get(flow) === ticket) activeReveals.delete(flow) }
  void flow.setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, {
    zoom: Math.min(1, flow.getZoom()),
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 240,
    ease: t => t * t * (3 - 2 * t), interpolate: "linear",
  }).then(settled, settled)
}

export function particlePlacementMeasurements(flow: Pick<ReactFlowInstance, "getNodes"> | null) {
  return (flow?.getNodes() ?? []).flatMap(node => node.measured?.width && node.measured.height
    ? [{ id: node.id, ...node.position, width: node.measured.width, height: node.measured.height }] : [])
}


/** Capture before saving/uploading so a late success cannot move a newer view. */
export function prepareParticlePlacementReveal(ref: { readonly current: ParticlePlacementViewport | null }, fromChat = false) {
  const canvas = ref.current
  const isCurrent = canvas ? captureWorkspaceCameraIntent(canvas) : () => false
  return (particle: Particle) => {
    if (!canvas || ref.current !== canvas || !isCurrent()) return
    if (fromChat) revealChatPlacement(canvas, [particle])
    else revealParticlePlacement(canvas, particle)
  }
}

/** Capture the click before Save. A later pan or navigation owns the camera. */
export function prepareTablePlacementCenter(flow: Pick<ReactFlowInstance, "getViewport" | "setViewport">) {
  const current = captureWorkspaceCameraIntent(flow)
  const origin = flow.getViewport()
  const frame = document.querySelector<HTMLElement>(frameSelector)
  return (particle: Particle) => {
    const latest = flow.getViewport()
    if (!frame?.isConnected || !current() || origin.x !== latest.x || origin.y !== latest.y || origin.zoom !== latest.zoom) return
    const ownsCamera = beginWorkspaceCameraIntent(flow)
    const maxZoom = latest.zoom
    const started = performance.now()
    async function centerWhenMounted(first: boolean) {
      if (!frame?.isConnected || !ownsCamera()) return
      const space = readWorkspaceCanvasSpace(true)
      if (!space) return
      const node = frame.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(particle.id)}"]`)
      const box = node?.getBoundingClientRect()
      const measured = box && box.width > 0 && box.height > 0
      const view = flow.getViewport()
      const frameBox = frame.getBoundingClientRect()
      const bounds = measured ? {
        x: (box.left - frameBox.left - view.x) / view.zoom,
        y: (box.top - frameBox.top - view.y) / view.zoom,
        width: box.width / view.zoom, height: box.height / view.zoom,
      } : particlePlacementBounds(particle)
      if (measured || first) {
        const target = workspaceFocusViewport(space.frame, bounds, space.obstacles, maxZoom) ??
          workspaceFocusViewport(space.frame, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, width: 1, height: 1 }, space.obstacles, 0.2)
        if (!target) return
        await flow.setViewport(target, { duration: measured && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 240 : 0 }).catch(() => false)
      }
      // Offscreen nodes are virtualized. The first move mounts the card; use its
      // painted size for final centering without interrupting a newer camera intent.
      if (!measured && ownsCamera() && performance.now() - started < 2000)
        requestAnimationFrame(() => { void centerWhenMounted(false) })
    }
    requestAnimationFrame(() => { void centerWhenMounted(true) })
  }
}
