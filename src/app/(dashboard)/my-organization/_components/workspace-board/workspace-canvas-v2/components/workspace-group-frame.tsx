"use client"

import { useRef, useState, type PointerEvent, type ReactNode } from "react"
import { useReactFlow, type Rect } from "@xyflow/react"
import { Glass } from "@/components/glass/glass"
import { Button } from "@/components/ui/button"
import { WorkspaceResizeGrip } from "@/components/workspace/workspace-resize-grip"
import { resizeGroupFrame, workspaceGroupFrameBounds, type SavedGroupFrame } from "@/lib/workspace-canvas/group-frame"
import { WIDGET_STEP, type GridAxis } from "@/lib/workspace-canvas/widget-grid"
import { cn } from "@/lib/utils"

type Drag = { frame: Rect; id: number; x: number; y: number; zoom: number }

export function WorkspaceGroupFrame({ id, title, bounds, editable, hovered, selected, saved, onSave, children }: {
  id: string; title: string; bounds: Rect; editable: boolean; hovered: boolean; selected: boolean
  saved?: SavedGroupFrame; onSave: (size: Rect) => void; children: ReactNode
}) {
  const { getZoom } = useReactFlow()
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<Rect | null>(null)
  const frame = (editable && preview) || workspaceGroupFrameBounds(bounds, saved)
  const { x, y, width, height } = frame
  function cancel() {
    drag.current = null
    setPreview(null)
  }
  function move(event: PointerEvent<HTMLButtonElement>, finish = false) {
    const start = drag.current
    if (!editable || !start || event.pointerId !== start.id) return
    const cells = (delta: number, axis: GridAxis) => Math.round(delta / start.zoom / WIDGET_STEP[axis])
    const next = resizeGroupFrame(start.frame, bounds, cells(event.clientX - start.x, "x"), cells(event.clientY - start.y, "y"))
    if (finish) {
      cancel()
      if (next.width !== start.frame.width || next.height !== start.frame.height) onSave(next)
    } else setPreview(next)
  }
  return <div data-canvas-particle-group={id} className="group/particle pointer-events-none absolute rounded-3xl border border-border/70 data-[group-drop=pending]:border-ring data-[group-drop=ready]:ring-2 data-[group-drop=ready]:ring-ring"
    style={{ left: x, top: y, width, height }}>
    <Glass intensity="subtle" elevation="flat" aria-hidden="true" className="pointer-events-none absolute inset-0 -z-2 rounded-[inherit]" />
    <span className="pointer-events-none absolute bottom-full right-0 mb-1 hidden rounded-md bg-background px-2 py-1 text-xs text-foreground group-data-[group-drop=ready]/particle:block">Drop to add to {title}</span>
    <span className="absolute bottom-full right-0 mb-1 hidden rounded-md bg-background px-2 py-1 text-xs group-data-[group-drop=invalid]/particle:block">No room here</span>
    {children}
    {editable && <Button type="button" variant="ghost" size="icon" aria-label={`Resize ${title} group`}
      title="Drag to resize, or use the arrow keys" className={cn(
        "nodrag nopan nowheel absolute -bottom-7 -right-7 size-11 transition-opacity touch-none cursor-nwse-resize rounded-full text-muted-foreground hover:bg-transparent",
        hovered || selected || preview ? "pointer-events-auto opacity-100" : "pointer-events-auto opacity-0 hover:opacity-100 group-focus-within/particle:opacity-100 group-hover/particle:opacity-100 [@media(hover:none)]:opacity-100"
      )}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { frame, id: event.pointerId, x: event.clientX, y: event.clientY, zoom: getZoom() }
      }}
      onPointerMove={event => move(event)} onPointerUp={event => move(event, true)}
      onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
      onKeyDown={event => {
        if (event.key === "Escape" && drag.current) { event.stopPropagation(); cancel(); return }
        const step = event.shiftKey ? 2 : 1
        const delta = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[event.key]
        if (!delta || drag.current) return
        event.preventDefault()
        event.stopPropagation()
        const next = resizeGroupFrame(frame, bounds, delta[0], delta[1])
        if (next.width !== width || next.height !== height) onSave(next)
      }}>
      <WorkspaceResizeGrip />
    </Button>}
  </div>
}
