"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"
import { useReactFlow } from "@xyflow/react"
import { Button } from "@/components/ui/button"
import { WORKSPACE_PARTICLE_CHROME } from "./workspace-particle-chrome"
import { WorkspaceResizeGrip } from "./workspace-resize-grip"
import { resolveGripPreset } from "@/lib/workspace-canvas/resolve-preset-drag"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"

type Preset<K extends string> = { value: K; label: string; width: number; height: number }
type Anchor = { left: number; top: number; width: number; height: number }
type Gesture<K extends string> = {
  id: number
  x: number
  y: number
  zoom: number
  start: Preset<K>
  choices: readonly Preset<K>[]
  target: Preset<K>
  blocked: boolean
  grip: HTMLButtonElement
  anchor: Anchor
}

export function WorkspacePresetResizeControl<K extends string>({ title, value, choices, selected, onBegin, onCancel, onChange, onPreview }: {
  title: string; value: K; choices: readonly Preset<K>[]; selected: boolean; onChange: (next: K) => void
  onBegin?: () => boolean
  onCancel?: () => void
  onPreview?: (next: K | null) => boolean | undefined
}) {
  const { getZoom } = useReactFlow()
  const gesture = useRef<Gesture<K> | null>(null)
  const [preview, setPreview] = useState<{ preset: Preset<K>; blocked: boolean; anchor: Anchor } | null>(null)
  const callbacks = useRef({ onCancel, onPreview })
  callbacks.current = { onCancel, onPreview }
  const index = choices.findIndex(preset => preset.value === value)
  const endGesture = useCallback((cancel: boolean) => {
    const drag = gesture.current
    if (!drag) return
    gesture.current = null
    if (drag.grip.hasPointerCapture(drag.id)) drag.grip.releasePointerCapture(drag.id)
    if (cancel) callbacks.current.onCancel?.()
    callbacks.current.onPreview?.(null)
    setPreview(null)
  }, [])
  const dragging = preview !== null
  useEffect(() => {
    if (!dragging) return
    const cancel = () => endGesture(true)
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") cancel() }
    window.addEventListener("keydown", onKey)
    window.addEventListener("blur", cancel)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("blur", cancel)
    }
  }, [dragging, endGesture])
  useEffect(() => () => endGesture(true), [endGesture])
  if (index < 0 || choices.length < 2) return null

  function move(event: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const drag = gesture.current
    if (!drag || drag.id !== event.pointerId) return
    const target = resolveGripPreset(drag.choices, drag.start, drag.target, event.clientX - drag.x, event.clientY - drag.y, drag.zoom)
    if (target !== drag.target) {
      drag.target = target
      drag.blocked = onPreview?.(target === drag.start ? null : target.value) === false
      setPreview({ preset: target, blocked: drag.blocked, anchor: drag.anchor })
    }
    if (!finish) return
    const commit = target !== drag.start && !drag.blocked
    // A live projection can already display the target preset before pointerup.
    if (commit) onChange(target.value)
    endGesture(!commit)
  }

  return <>
    {preview && <span aria-hidden className={cn("pointer-events-none absolute top-0 left-0 z-10 border border-dashed", WORKSPACE_PARTICLE_CHROME.corner, preview.blocked ? "border-destructive" : "border-ring")}
      style={{ width: preview.preset.width, height: preview.preset.height }}>
      <span className="absolute bottom-1 right-2 rounded bg-popover px-2 text-xs text-popover-foreground">{preview.blocked ? "No room" : preview.preset.label}</span>
    </span>}
    <Button type="button" variant="ghost" size="icon" role="slider" aria-label={`Resize ${title}`}
      aria-valuemin={1} aria-valuemax={choices.length} aria-valuenow={preview ? choices.findIndex(choice => choice.value === preview.preset.value) + 1 : index + 1} aria-valuetext={preview?.blocked ? `${preview.preset.label}, no room` : preview?.preset.label ?? choices[index].label}
      className={cn("nodrag nopan nowheel absolute -bottom-6 -right-6 z-10 size-11 touch-none cursor-nwse-resize rounded-full p-0 text-muted-foreground hover:bg-transparent",
        preview ? "motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out motion-reduce:transition-none" : "transition-none",
        !selected && !preview && "opacity-0 hover:opacity-100 focus-visible:opacity-100 group-hover/particle:opacity-100 group-focus-within/particle:opacity-100 group-hover/particle-node:opacity-100 group-focus-within/particle-node:opacity-100 [@media(hover:none)]:opacity-100")}
      style={preview ? { left: preview.anchor.left, top: preview.anchor.top, right: "auto", bottom: "auto",
        transform: `translate3d(${preview.preset.width - preview.anchor.width}px,${preview.preset.height - preview.anchor.height}px,0)` } : undefined}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || gesture.current || onBegin?.() === false) return
        event.preventDefault()
        event.stopPropagation()
        const grip = event.currentTarget
        grip.focus({ preventScroll: true })
        grip.setPointerCapture(event.pointerId)
        const start = choices[index]
        const anchor = { left: grip.offsetLeft, top: grip.offsetTop, width: start.width, height: start.height }
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, zoom: getZoom(),
          start, choices, target: start, blocked: false, grip, anchor }
        setPreview({ preset: start, blocked: false, anchor })
      }}
      onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)}
      onPointerCancel={event => { if (gesture.current?.id === event.pointerId) endGesture(true) }}
      onLostPointerCapture={event => { if (gesture.current?.id === event.pointerId) endGesture(true) }}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        const keys = { Home: 0, End: choices.length - 1, ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1 }
        if (gesture.current || !Object.hasOwn(keys, event.key)) return
        event.preventDefault()
        event.stopPropagation()
        const next = choices[keys[event.key as keyof typeof keys]]
        if (!next || next.value === value || onBegin?.() === false) return
        if (onPreview?.(next.value) === false) {
          onCancel?.()
          toast.error("This size overlaps a fixed canvas item or group boundary.")
        } else onChange(next.value)
        onPreview?.(null)
      }}>
      <WorkspaceResizeGrip />
    </Button>
  </>
}
