"use client"
import { useEffect, useRef } from "react"
import type { Node, ReactFlowInstance, Rect } from "@xyflow/react"
import type { WorkParticleView } from "../lib/work-particle-view"

/** Only newly opened work or a new member may move the camera. Browsing never does. */
export function useWorkParticleReveal(nodes: Node[], view: WorkParticleView, canvas: ReactFlowInstance | null,
  frame: HTMLElement | null, scope: string) {
  const previous = useRef({ scope, ids: new Set<string>() })
  useEffect(() => {
    const opened = nodes.filter(n => n.className?.includes("work-particle-pinned") && !n.hidden)
    const ids = new Set(opened.map(n => n.id))
    const added = opened.filter(n => previous.current.scope !== scope || !previous.current.ids.has(n.id))
    previous.current = { scope, ids }
    if (!added.length || !canvas || !frame) return
    const rect = frame.getBoundingClientRect(), zoom = canvas.getZoom()
    const padding = 20 / zoom
    const origin = canvas.screenToFlowPosition({ x: rect.left, y: rect.top })
    const viewport = { ...origin, width: rect.width / zoom, height: rect.height / zoom }
    const bounds = (n: Node): Rect => ({ ...n.position, width: n.measured?.width ?? n.width ?? 280,
      height: n.measured?.height ?? n.height ?? 200 })
    if (opened.every(n => {
      const b = bounds(n)
      return b.x >= viewport.x && b.y >= viewport.y && b.x+b.width <= viewport.x+viewport.width && b.y+b.height <= viewport.y+viewport.height
    })) return
    const boxes = [...opened.map(bounds), ...(view.open.at(-1)?.obstacles?.slice(0,2) ?? [])]
    const left = Math.min(...boxes.map(b => b.x)) - padding, top = Math.min(...boxes.map(b => b.y)) - padding
    const w = Math.max(...boxes.map(b => b.x+b.width)) + padding - left
    const h = Math.max(...boxes.map(b => b.y+b.height)) + padding - top
    const fit = Math.min(zoom, rect.width / w, rect.height / h)
    const root = bounds(added.find(n => n.id === view.open.at(-1)?.id) ?? added[0])
    const allFit = fit >= Math.min(zoom, 0.35)
    void canvas.setCenter(allFit ? left+w/2 : root.x+root.width/2, allFit ? top+h/2 : root.y+root.height/2,
      { zoom: allFit ? fit : Math.min(zoom, rect.width/(root.width+padding*2), rect.height/(root.height+padding*2)),
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220 })
  }, [nodes, view.open, canvas, frame, scope])
}
