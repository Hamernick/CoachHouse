"use client"

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useReactFlow, useViewport } from "@xyflow/react"
import { motion, useReducedMotion } from "motion/react"
import ArrowUpIcon from "lucide-react/dist/esm/icons/arrow-up"
import { Button } from "@/components/ui/button"
import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { CHAT_RETURN_CONTROL, CHAT_RETURN_FOOTPRINT, GAP, free, isChatAway, resolveChatReturnDock, safeTransition, visibleFraction, type Point, type Rect } from "@/lib/workspace-canvas/canvas-chat-geometry"

export const WorkspaceCanvasChatContext = createContext(false)

/** Anchors the non-draggable composer in canvas space; owns no prompts or persistence. */
export function WorkspaceCanvasChat({ children }: { children: ReactNode }) {
  const enabled = useContext(WorkspaceCanvasChatContext)
  return enabled ? <AnchoredChat>{children}</AnchoredChat> : children
}

const obstacleSelector = '[data-planning-sidebar], [data-workspace-top-navigation], [data-workspace-canvas-viewport-controls], [data-workspace-content-window][aria-hidden="false"]'
const CANVAS_CHAT_SCALE = 1.5
const DESKTOP_RETURN_ZOOM = 1 / CANVAS_CHAT_SCALE
const DESKTOP_CHAT_WIDTH = 768

function AnchoredChat({ children }: { children: ReactNode }) {
  const chat = useRef<HTMLDivElement>(null)
  const flow = useReactFlow()
  const viewport = useViewport()
  const reduced = useReducedMotion()
  const [surface, setSurface] = useState<HTMLElement | null>(null)
  const [size, setSize] = useState<Point>({ x: 0, y: 0 })
  const [touch, setTouch] = useState(false)
  const [anchor, setAnchor] = useState<Point | null>(null)
  const [chatKit, setChatKit] = useState(false)
  const [navigationBottom, setNavigationBottom] = useState(56)
  const [height, setHeight] = useState(72)
  const [planningHeight, setPlanningHeight] = useState(0)
  const [composerHeight, setComposerHeight] = useState(44)
  const [obstacles, setObstacles] = useState<Rect[]>([])
  const [intro, setIntro] = useState(true)
  const [away, setAway] = useState(false)
  const [offscreen, setOffscreen] = useState(false)
  const [returning, setReturning] = useState(false)
  const [notice, setNotice] = useState("")
  const [returnDock, setReturnDock] = useState<{ point: Point; previous: Point | null; perimeter: boolean } | null>(null)
  const [returnHovered, setReturnHovered] = useState(false)
  const [returnFocused, setReturnFocused] = useState(false)
  const returnVersion = useRef(0)
  const returnZoom = touch ? 1 : DESKTOP_RETURN_ZOOM
  const compactChatKit = touch && chatKit
  const chatScale = compactChatKit ? 1 : CANVAS_CHAT_SCALE
  const returnScale = returnZoom * chatScale
  const widthScale = chatKit && !touch ? CANVAS_CHAT_SCALE : returnScale
  const width = Math.min(touch ? 700 : DESKTOP_CHAT_WIDTH, Math.max(240, size.x - (compactChatKit ? 32 : 100)) / widthScale)
  const renderedZoom = viewport.zoom * chatScale
  const projected = anchor ? { x: anchor.x * viewport.zoom + viewport.x, y: anchor.y * viewport.zoom + viewport.y } : { x: size.x / 2, y: size.y * .45 }
  const planningReserve = planningHeight > 0 ? planningHeight + 12 : 0
  const homeAtZoom = (zoom: number) => ({ x: size.x / 2, y: size.y - 64 - (36 + planningReserve) * zoom * chatScale })
  const home = homeAtZoom(viewport.zoom)
  const target = intro ? { x: size.x / 2, y: size.y * .45 } : home
  const awayDistance = Math.hypot(projected.x - target.x, projected.y - target.y)
  const paintedWidth = width * renderedZoom
  const paintedHeight = height * renderedZoom
  const inline = { x: projected.x + paintedWidth / 2 + CHAT_RETURN_FOOTPRINT.width / 2 + GAP, y: projected.y }
  const fraction = visibleFraction({ x: projected.x - paintedWidth / 2, y: projected.y + 36 * renderedZoom - paintedHeight, width: paintedWidth, height: paintedHeight }, size)
  const expandedReturn = returnHovered || returnFocused

  useLayoutEffect(() => {
    setSurface(chat.current?.closest<HTMLElement>(".workspace-layout-surface") ?? null)
  }, [])

  useLayoutEffect(() => {
    if (!surface) return
    const pointer = window.matchMedia("(pointer: coarse)")
    const measurePointer = () => setTouch(pointer.matches)
    pointer.addEventListener("change", measurePointer)
    measurePointer()
    let frame = 0
    let observedPlanning: HTMLElement | null = null
    const measure = () => {
      const bounds = surface.getBoundingClientRect()
      const nextSize = { x: bounds.width, y: bounds.height }
      setSize(old => old.x === nextSize.x && old.y === nextSize.y ? old : nextSize)
      setHeight(chat.current?.offsetHeight ?? 72)
      setChatKit(Boolean(chat.current?.querySelector("[data-workspace-chatkit]")))
      const navigation = surface.querySelector("[data-workspace-top-navigation]")
      setNavigationBottom(navigation ? Math.ceil(navigation.getBoundingClientRect().bottom - bounds.top) + GAP : 56)
      const planning = chat.current?.querySelector<HTMLElement>("[data-workspace-chat-planning]") ?? null
      if (planning !== observedPlanning) {
        if (observedPlanning) resize.unobserve(observedPlanning)
        if (planning) resize.observe(planning)
        observedPlanning = planning
      }
      setPlanningHeight(planning?.offsetHeight ?? 0)
      setComposerHeight(chat.current?.querySelector<HTMLElement>('[aria-label="Plan an objective or search Particles"]')?.closest("form")?.offsetHeight ?? 44)
      const next = [...surface.querySelectorAll<HTMLElement>(obstacleSelector)].filter(el => !el.closest('[aria-hidden="true"]') && getComputedStyle(el).visibility !== "hidden").map(el => {
        const rect = el.getBoundingClientRect()
        return { x: rect.x - bounds.x, y: rect.y - bounds.y, width: rect.width, height: rect.height }
      }).filter(rect => rect.width > 0 && rect.height > 0)
      setObstacles(old => JSON.stringify(old) === JSON.stringify(next) ? old : next)
    }
    const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    const resize = new ResizeObserver(queue)
    resize.observe(surface)
    if (chat.current) resize.observe(chat.current)
    const mutation = new MutationObserver(records => {
      // Absolute planning feeds can mount without resizing the composer.
      if (records.some(record => (record.type === "childList" && chat.current?.contains(record.target)) || !(record.target instanceof Element) || (!record.target.closest('[data-workspace-canvas-chat], [data-canvas-chat-return], .react-flow__viewport')))) queue()
    })
    mutation.observe(surface, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class", "aria-hidden", "data-state"] })
    measure()
    return () => {
      pointer.removeEventListener("change", measurePointer)
      resize.disconnect(); mutation.disconnect(); cancelAnimationFrame(frame)
    }
  }, [surface])

  useEffect(() => {
    setAway(old => isChatAway(old, awayDistance))
  }, [awayDistance])

  useEffect(() => {
    if (!surface || !flow.viewportInitialized || !size.x) return
    // The native transcript may load after the canvas anchor. Keep a panned canvas in place.
    if (anchor && !(chatKit && intro && !isChatAway(false, awayDistance))) return
    const bounds = surface.getBoundingClientRect()
    const nativeChat = chat.current?.querySelector("[data-workspace-chatkit]")
    const initialY = nativeChat ? home.y : size.y * .45
    if (nativeChat) setIntro(false)
    setAnchor(flow.screenToFlowPosition({ x: bounds.x + size.x / 2, y: bounds.y + initialY }))
  }, [anchor, surface, flow, size, chatKit, intro, awayDistance, home.y])

  useEffect(() => {
    setOffscreen(old => fraction < (old ? .4 : .2) || !free({ x: inline.x, y: inline.y }, size, obstacles, old ? 18 : GAP, CHAT_RETURN_FOOTPRINT))
  }, [fraction, inline.x, inline.y, size, obstacles])

  useLayoutEffect(() => {
    if (!away || !anchor || !surface) {
      setReturnDock(null)
      setReturnHovered(false)
      setReturnFocused(false)
      return
    }
    setReturnDock(current => {
      const perimeter = Boolean(current?.perimeter || offscreen || !free({ x: inline.x, y: inline.y }, size, obstacles, GAP, CHAT_RETURN_FOOTPRINT))
      const held = current && (current.perimeter || returnHovered || returnFocused) ? current.point : null
      const point = resolveChatReturnDock(held, { x: inline.x, y: inline.y }, { x: projected.x, y: projected.y }, size, obstacles, perimeter)
      if ((!point && !current) || (point && current && point.x === current.point.x && point.y === current.point.y && perimeter === current.perimeter)) return current
      return point ? { point, previous: current?.point ?? null, perimeter } : null
    })
  }, [away, anchor, surface, inline.x, inline.y, projected.x, projected.y, size, obstacles, offscreen, returnHovered, returnFocused])

  useEffect(() => {
    if (!surface || !returning) return
    const cancel = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".react-flow")) return
      returnVersion.current += 1
      setReturning(false)
      beginWorkspaceCameraIntent(flow)
      void flow.setViewport(flow.getViewport(), { duration: 0 })
    }
    surface.addEventListener("pointerdown", cancel, true)
    surface.addEventListener("wheel", cancel, true)
    return () => { surface.removeEventListener("pointerdown", cancel, true); surface.removeEventListener("wheel", cancel, true) }
  }, [surface, flow, returning])

  const recenter = async (returnToChat: boolean) => {
    if (!anchor) return
    setIntro(false)
    setReturning(true)
    const version = ++returnVersion.current
    const current = beginWorkspaceCameraIntent(flow)
    const zoom = returnToChat ? returnZoom : flow.getViewport().zoom
    const home = homeAtZoom(zoom)
    try {
      await flow.setViewport({ x: home.x - anchor.x * zoom, y: home.y - anchor.y * zoom, zoom }, { duration: reduced ? 0 : 360 })
      if (version !== returnVersion.current || !current()) return
      setNotice("Returned to chat")
      if (returnToChat && chat.current) {
        const native = chat.current.querySelector<HTMLElement & { focusComposer?: () => Promise<void> }>("openai-chatkit")
        const toggle = chat.current.querySelector<HTMLButtonElement>("[data-chatkit-disclosure]")
        if (native?.getClientRects().length && native.focusComposer) {
          await native.focusComposer().catch(() => toggle?.focus({ preventScroll: true }))
        } else {
          const editor = Array.from(chat.current.querySelectorAll<HTMLElement>('[contenteditable="true"], textarea')).find(el => el.getClientRects().length)
          const control = editor ?? toggle
          control?.focus({ preventScroll: true })
        }
      }
    } finally { if (version === returnVersion.current) setReturning(false) }
  }

  const returnButton = away && anchor && returnDock && surface ? createPortal(
    <motion.div data-canvas-chat-return="true" className="pointer-events-none absolute top-0 left-0 z-30"
      style={{ width: CHAT_RETURN_FOOTPRINT.width, height: CHAT_RETURN_FOOTPRINT.height, "--return-compact": `${CHAT_RETURN_CONTROL.compact}px`, "--return-touch": `${CHAT_RETURN_CONTROL.touch}px` } as CSSProperties}
      initial={false} animate={{ x: returnDock.point.x - CHAT_RETURN_FOOTPRINT.width / 2, y: returnDock.point.y - CHAT_RETURN_FOOTPRINT.height / 2 }}
      transition={{ duration: returnDock.perimeter && !reduced && safeTransition(returnDock.previous, returnDock.point, obstacles, CHAT_RETURN_FOOTPRINT) ? .12 : 0 }}>
      <div data-canvas-chat-return-control data-expanded={expandedReturn}
        className="pointer-events-auto absolute top-1/2 h-[var(--return-size)] w-full -translate-y-1/2 [--return-size:var(--return-compact)] transition-[clip-path] duration-150 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-none motion-reduce:duration-0 [@media(any-pointer:coarse)]:[--return-size:var(--return-touch)]"
        style={{ clipPath: expandedReturn ? "inset(0px 0px 0px 0px round 999px)" : "inset(0px calc((100% - var(--return-size)) / 2) 0px calc((100% - var(--return-size)) / 2) round 999px)" }}
        onPointerEnter={event => { if (event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches) setReturnHovered(true) }}
        onPointerLeave={() => setReturnHovered(false)}
        onFocusCapture={() => setReturnFocused(true)}
        onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setReturnFocused(false) }}>
        <Button type="button" variant="outline" size="icon" className="canvas-planning-material relative size-full overflow-hidden rounded-full p-0 shadow-none transition-none focus-visible:ring-inset"
          style={{ outlineOffset: -2 }} aria-label="Return to chat" onClick={() => void recenter(true)}>
          <span aria-hidden className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${expandedReturn ? "opacity-0" : "opacity-100"}`}>
            <ArrowUpIcon className="size-4" style={{ transform: `rotate(${Math.atan2(projected.y - returnDock.point.y, projected.x - returnDock.point.x) * 180 / Math.PI + 90}deg)` }} />
          </span>
          <span aria-hidden data-canvas-chat-return-label className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${expandedReturn ? "opacity-100" : "opacity-0"}`}>return</span>
        </Button>
      </div>
    </motion.div>, surface) : null

  // Give the transcript the available height at the readable scale. At closer
  // desktop zooms, cap its scroll area so the panel still fits at home.
  const panelScale = touch ? returnScale : Math.max(returnScale, renderedZoom)
  const panelPlanningReserve = touch && !compactChatKit && planningHeight > 0 ? Math.min(240, size.y * .3 / returnScale) + 12 : planningReserve
  const availablePanelHeight = (size.y - 64 - (compactChatKit ? Math.max(56, navigationBottom) : 56)) / panelScale - composerHeight - 18 - panelPlanningReserve
  const panelHeight = Math.max(0, Math.min(touch ? 560 : 800, availablePanelHeight))

  return <>
    <div ref={chat} draggable={false} data-workspace-canvas-chat="true" data-workspace-canvas-occluder data-chat-state={offscreen ? "offscreen" : away ? "away" : "home"}
      className="group/canvas-chat nodrag nopan nowheel absolute z-[2] pointer-events-auto"
      style={{ "--workspace-chat-panel-height": `${panelHeight}px`, width, maxWidth: "calc(100% - 32px)", left: projected.x, top: projected.y, transform: `translate(-50%, calc(-100% + 36px)) scale(${renderedZoom})`, transformOrigin: "50% calc(100% - 36px)", visibility: anchor ? "visible" : "hidden" } as CSSProperties}
      onSubmitCapture={() => { if (intro) void recenter(false) }}
      onKeyDownCapture={event => {
        if (intro && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && (event.target as HTMLElement).closest('[contenteditable="true"], textarea')) void recenter(false)
      }}>
      {intro && height < 120 && <p className="group-has-data-[workspace-chat-session]/canvas-chat:hidden pointer-events-none absolute inset-x-0 bottom-full mb-6 text-center text-xl font-normal">Ready to dive in?</p>}
      {children}
    </div>
    {returnButton}
    <span role="status" className="sr-only">{notice}</span>
  </>
}
