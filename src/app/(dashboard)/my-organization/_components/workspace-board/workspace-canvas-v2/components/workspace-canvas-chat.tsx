"use client"

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useReactFlow, useViewport } from "@xyflow/react"
import { useReducedMotion } from "motion/react"
import ArrowUpIcon from "lucide-react/dist/esm/icons/arrow-up"
import { Button } from "@/components/ui/button"
import { beginWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import { CHAT_RETURN_CONTROL, CHAT_RETURN_FOOTPRINT, GAP, isChatAway, type Point, type Rect } from "@/lib/workspace-canvas/canvas-chat-geometry"

import { workspaceChatDockClass } from "@/components/workspace/workspace-chat-loading"
import { useChatReturnDock } from "./use-chat-return-dock"

export const WorkspaceCanvasChatContext = createContext(false)

/** The managed composer uses the workspace overlay. The legacy planner uses canvas coordinates. */
export function WorkspaceCanvasChat({ children, docked = false }: { children: ReactNode; docked?: boolean }) {
  const enabled = useContext(WorkspaceCanvasChatContext)
  if (!enabled) return children
  if (docked) return <DockedChat>{children}</DockedChat>
  return <AnchoredChat>{children}</AnchoredChat>
}

function DockedChat({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dock = ref.current
    const canvas = dock?.closest(".workspace-layout-surface")
    if (!dock || !canvas) return
    const viewport = window.visualViewport
    const measure = () => {
      const bounds = canvas.getBoundingClientRect()
      const covered = viewport && viewport.scale === 1
        ? Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height) : 0
      dock.style.setProperty("--workspace-covered-bottom", `${Math.round(covered)}px`)
      dock.style.setProperty("--workspace-visible-height", `${Math.max(0, Math.floor(bounds.height - covered))}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    viewport?.addEventListener("resize", measure)
    viewport?.addEventListener("scroll", measure)
    return () => {
      observer.disconnect()
      viewport?.removeEventListener("resize", measure)
      viewport?.removeEventListener("scroll", measure)
    }
  }, [])
  return <div ref={ref} data-workspace-chat-docked data-workspace-canvas-chat="true" data-workspace-canvas-occluder data-chat-state="home"
    className={`nodrag nopan nowheel pointer-events-auto ${workspaceChatDockClass}`}>{children}</div>
}

const obstacleSelector = '[data-planning-sidebar], [data-workspace-top-navigation], [data-workspace-canvas-viewport-controls], [data-workspace-mobile-shortcuts], [data-workspace-particle-navigation], [data-workspace-content-window][aria-hidden="false"]'
const CANVAS_CHAT_SCALE = 1.5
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
  const [sessionChrome, setSessionChrome] = useState<number | null>(null)
  const [composerHeight, setComposerHeight] = useState(44)
  const [obstacles, setObstacles] = useState<Rect[]>([])
  const [intro, setIntro] = useState(true)
  const [away, setAway] = useState(false)
  const [returning, setReturning] = useState(false)
  const [notice, setNotice] = useState("")
  const returnDock = useChatReturnDock(chat, surface, away && Boolean(anchor), obstacles)
  const [returnHovered, setReturnHovered] = useState(false)
  const [returnFocused, setReturnFocused] = useState(false)
  const returnVersion = useRef(0)
  const compactChatKit = touch && chatKit
  const chatScale = chatKit ? 1 : CANVAS_CHAT_SCALE
  const returnZoom = touch ? 1 : 1 / chatScale
  const returnScale = returnZoom * chatScale
  const widthScale = chatKit ? 1 : returnScale
  const width = Math.min(touch ? 700 : DESKTOP_CHAT_WIDTH, Math.max(240, size.x - (compactChatKit ? 32 : 100)) / widthScale)
  const renderedZoom = viewport.zoom * chatScale
  const projected = anchor ? { x: anchor.x * viewport.zoom + viewport.x, y: anchor.y * viewport.zoom + viewport.y } : { x: size.x / 2, y: size.y * .45 }
  const planningReserve = planningHeight > 0 ? planningHeight + 12 : 0
  const homeAtZoom = (zoom: number) => ({ x: size.x / 2, y: size.y - 64 - (36 + planningReserve) * zoom * chatScale })
  const home = homeAtZoom(viewport.zoom)
  const target = intro ? { x: size.x / 2, y: size.y * .45 } : home
  const awayDistance = Math.hypot(projected.x - target.x, projected.y - target.y)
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
      const panel = chat.current?.querySelector<HTMLElement>("[data-workspace-chat-transcript-panel]")
      setSessionChrome(panel?.offsetHeight && chat.current ? chat.current.offsetHeight - panel.offsetHeight : null)
      setChatKit(Boolean(chat.current?.querySelector("[data-workspace-chatkit]")))
      const navigation = surface.querySelector("[data-workspace-top-rail], [data-workspace-top-navigation]")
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
    if (!away) {
      setReturnHovered(false)
      setReturnFocused(false)
    }
  }, [away])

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
        const toggle = chat.current.querySelector<HTMLButtonElement>("[data-chatkit-disclosure]")
        const editor = Array.from(chat.current.querySelectorAll<HTMLElement>('[contenteditable="true"], textarea')).find(el => el.getClientRects().length)
        const control = editor ?? toggle
        control?.focus({ preventScroll: true })
      }
    } finally { if (version === returnVersion.current) setReturning(false) }
  }

  const returnButton = away && anchor && returnDock && surface ? createPortal(
    <div data-canvas-chat-return="true" className="pointer-events-none absolute top-0 left-0 z-30 grid"
      style={{ width: CHAT_RETURN_FOOTPRINT.width, height: CHAT_RETURN_FOOTPRINT.height,
        justifyItems: returnDock.horizontal, alignItems: returnDock.vertical,
        transform: `translate(${returnDock.point.x - CHAT_RETURN_FOOTPRINT.width / 2}px, ${returnDock.point.y - CHAT_RETURN_FOOTPRINT.height / 2}px)`,
        "--return-compact": `${CHAT_RETURN_CONTROL.compact}px`, "--return-touch": `${CHAT_RETURN_CONTROL.touch}px` } as CSSProperties}>
      <div data-canvas-chat-return-control data-expanded={expandedReturn}
        className="pointer-events-auto relative h-[var(--return-size)] w-[var(--return-size)] data-[expanded=true]:w-full [--return-size:var(--return-compact)] transition-[width] duration-150 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-none motion-reduce:duration-0 [@media(any-pointer:coarse)]:[--return-size:var(--return-touch)]"
        onPointerEnter={event => { if (event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches) setReturnHovered(true) }}
        onPointerLeave={() => setReturnHovered(false)}
        onFocusCapture={() => setReturnFocused(true)}
        onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setReturnFocused(false) }}>
        <Button type="button" variant="outline" size="icon" className="canvas-planning-material relative size-full overflow-hidden rounded-full p-0 shadow-none transition-none focus-visible:ring-inset"
          style={{ outlineOffset: -2 }} aria-label="Return to chat" onClick={() => void recenter(true)}>
          <span aria-hidden className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${expandedReturn ? "opacity-0" : "opacity-100"}`}>
            <ArrowUpIcon className="size-4" style={{ transform: `rotate(${returnDock.angle}deg)` }} />
          </span>
          <span aria-hidden data-canvas-chat-return-label className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${expandedReturn ? "opacity-100" : "opacity-0"}`}>return</span>
        </Button>
      </div>
    </div>, surface) : null

  // ChatKit lays out once in canvas coordinates. The canvas transform handles zoom.
  const panelScale = chatKit ? 1 : touch ? returnScale : Math.max(returnScale, renderedZoom)
  const panelPlanningReserve = touch && !compactChatKit && planningHeight > 0 ? Math.min(240, size.y * .3 / returnScale) + 12 : planningReserve
  const availablePanelHeight = (size.y - 64 - (compactChatKit ? Math.max(56, navigationBottom) : 56)) / panelScale - (sessionChrome ?? (composerHeight + 18)) - panelPlanningReserve
  const panelHeight = Math.max(0, Math.min(touch ? 560 : 800, availablePanelHeight))

  return <>
    <div ref={chat} draggable={false} data-workspace-canvas-chat="true" data-workspace-canvas-occluder data-chat-state={returnDock?.offscreen ? "offscreen" : away ? "away" : "home"}
      className="group/canvas-chat nodrag nopan nowheel absolute z-[2] pointer-events-auto"
      style={{ "--workspace-chat-editor-zoom": Math.min(2, Math.max(1, 1 / renderedZoom)), "--workspace-chat-touch-target": `${44 / renderedZoom}px`, "--workspace-chat-input-size": `${16 / renderedZoom}px`,
        "--workspace-chat-panel-height": size.y ? `${panelHeight}px` : undefined, width, maxWidth: "calc(100% - 32px)", left: projected.x, top: projected.y, transform: `translate(-50%, calc(-100% + 36px)) scale(${renderedZoom})`, transformOrigin: "50% calc(100% - 36px)", ...(!anchor && { width: "min(48rem, calc(100% - 32px))", left: "50%", top: "auto", bottom: 64, transform: "translateX(-50%)" }) } as CSSProperties}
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
