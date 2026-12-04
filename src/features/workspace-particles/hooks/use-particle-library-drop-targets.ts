"use client"
import { useCallback, useContext, useEffect, useRef, type RefObject } from "react"
import { ParticleLibraryDragContext, type ParticleLibraryDragItem } from "../components/particle-library-drag-context"

export type ParticleLibraryDropHandler = (item: ParticleLibraryDragItem) => Promise<boolean> | boolean
export function useParticleLibraryDropTargets() {
  const targets = useRef(new Map<HTMLElement, { handler: ParticleLibraryDropHandler; accepts?: (item: ParticleLibraryDragItem) => boolean }>())
  const hovered = useRef<HTMLElement | null>(null)
  const clearHover = useCallback(() => {
    hovered.current?.removeAttribute("data-library-drag-over")
    hovered.current = null
  }, [])
  const registerDropTarget = useCallback((element: HTMLElement, handler: ParticleLibraryDropHandler, accepts?: (item: ParticleLibraryDragItem) => boolean) => {
    targets.current.set(element, { handler, accepts })
    return () => { targets.current.delete(element); if (hovered.current === element) clearHover() }
  }, [clearHover])
  const find = useCallback((hit: Element | null, item: ParticleLibraryDragItem) =>
    [...targets.current].find(([element, target]) => hit && element.contains(hit) && (!target.accepts || target.accepts(item))), [])
  const hover = useCallback((hit: Element | null, item: ParticleLibraryDragItem) => {
    const target = find(hit, item)?.[0] ?? null
    if (target === hovered.current) return
    clearHover(); hovered.current = target
    target?.setAttribute("data-library-drag-over", "true")
  }, [clearHover, find])
  return { registerDropTarget, find, hover, clearHover }
}

export function useParticleLibraryDropTarget(ref: RefObject<HTMLElement | null>, onDrop: ParticleLibraryDropHandler, enabled = true, accepts?: (item: ParticleLibraryDragItem) => boolean) {
  const controller = useContext(ParticleLibraryDragContext)
  const latest = useRef(onDrop)
  latest.current = onDrop
  const filter = useRef(accepts)
  filter.current = accepts
  const register = controller?.registerDropTarget
  useEffect(() => {
    if (enabled && ref.current && register) return register(ref.current, item => latest.current(item), item => filter.current?.(item) ?? true)
  }, [enabled, ref, register])
}
