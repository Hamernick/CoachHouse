"use client"

import { useLayoutEffect, useState, type RefObject } from "react"
import { attachedChatReturn, buttonRect, CHAT_RETURN_CONTROL, CHAT_RETURN_GAP, CHAT_RETURN_FOOTPRINT, edgeTarget, visibleFraction, type Point, type Rect } from "@/lib/workspace-canvas/canvas-chat-geometry"

type Align = "start" | "center" | "end"
type Dock = { point: Point; angle: number; horizontal: Align; vertical: Align; offscreen: boolean }

export function useChatReturnDock(chat: RefObject<HTMLDivElement | null>, surface: HTMLElement | null, active: boolean, obstacles: Rect[]) {
  const [dock, setDock] = useState<Dock | null>(null)
  useLayoutEffect(() => {
    const root = chat.current
    if (!active || !surface || !root) {
      setDock(null)
      return
    }
    const coarse = window.matchMedia("(any-pointer: coarse)")
    let observedAction: HTMLElement | undefined
    function measure() {
      if (!root || !surface) return
      const viewport = surface.getBoundingClientRect()
      const size = { x: viewport.width, y: viewport.height }
      const bounds = root.getBoundingClientRect()
      const rect = { x: bounds.left - viewport.left, y: bounds.top - viewport.top, width: bounds.width, height: bounds.height }
      const action = Array.from(root.querySelectorAll<HTMLElement>('[data-composer-toolbar] > button, button[type="submit"][data-workspace-composer-action]'))
        .find(el => !el.closest("[inert]") && el.getClientRects().length && getComputedStyle(el).visibility === "visible")
      if (action !== observedAction) {
        if (observedAction) resize.unobserve(observedAction)
        if (action) resize.observe(action)
        observedAction = action
      }
      const button = action?.getBoundingClientRect()
      const target = button
        ? { x: button.left + button.width / 2 - viewport.left, y: button.top + button.height / 2 - viewport.top }
        : { x: rect.x + rect.width, y: rect.y + rect.height / 2 }
      const chatCenter = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      const offscreen = !(visibleFraction(rect, size) > 0)
      setDock(previous => {
        const point = offscreen
          ? edgeTarget(chatCenter, size, obstacles, previous?.offscreen ? previous.point : null, CHAT_RETURN_FOOTPRINT, CHAT_RETURN_GAP)
          : attachedChatReturn(rect, target, size, obstacles, button?.width ?? 0)
        if (!point) return null
        const box = buttonRect(point, CHAT_RETURN_FOOTPRINT)
        const horizontal = offscreen
          ? edgeAlignment(box.x, size.x - box.x - box.width)
          : chatAlignment(box.x, box.width, rect.x, rect.width)
        const vertical = offscreen
          ? edgeAlignment(box.y, size.y - box.y - box.height)
          : chatAlignment(box.y, box.height, rect.y, rect.height)
        const diameter = coarse.matches ? CHAT_RETURN_CONTROL.touch : CHAT_RETURN_CONTROL.compact
        const cx = point.x + alignedOffset(horizontal, box.width, diameter)
        const cy = point.y + alignedOffset(vertical, box.height, diameter)
        const angle = Math.atan2(target.y - cy, target.x - cx) * 180 / Math.PI + 90
        if (previous && point.x === previous.point.x && point.y === previous.point.y &&
          angle === previous.angle && horizontal === previous.horizontal && vertical === previous.vertical && offscreen === previous.offscreen) return previous
        return { point, angle, horizontal, vertical, offscreen }
      })
    }
    const resize = new ResizeObserver(measure)
    resize.observe(root)
    resize.observe(surface)
    // Canvas panning changes the chat transform without resizing it.
    const mutation = new MutationObserver(measure)
    mutation.observe(root, { attributes: true, subtree: true, childList: true, attributeFilter: ["style", "class", "inert", "hidden"] })
    coarse.addEventListener("change", measure)
    measure()
    return () => { resize.disconnect(); mutation.disconnect(); coarse.removeEventListener("change", measure) }
  }, [chat, surface, active, obstacles])
  return dock
}

function edgeAlignment(startGap: number, endGap: number): Align {
  if (startGap <= CHAT_RETURN_GAP + 0.01) return "start"
  return endGap <= CHAT_RETURN_GAP + 0.01 ? "end" : "center"
}

function chatAlignment(start: number, length: number, chatStart: number, chatLength: number): Align {
  if (start >= chatStart + chatLength) return "start"
  return start + length <= chatStart ? "end" : "center"
}

function alignedOffset(align: Align, extent: number, diameter: number) {
  const offset = (extent - diameter) / 2
  return align === "start" ? -offset : align === "end" ? offset : 0
}
