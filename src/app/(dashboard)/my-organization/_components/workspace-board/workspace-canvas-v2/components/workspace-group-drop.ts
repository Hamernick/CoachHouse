import type { OnNodeDrag } from "@xyflow/react"

type DragEvent = Parameters<OnNodeDrag>[0]
const dwellMs = 1500

export function groupFrameAtPoint(canvas: Element | null, point: { x: number; y: number }, source?: string) {
  let nearest: HTMLElement | null = null
  let smallest = Infinity
  for (const frame of canvas?.querySelectorAll<HTMLElement>("[data-canvas-particle-group]") ?? []) {
    if (frame.dataset.canvasParticleGroup === source) continue
    const box = frame.getBoundingClientRect()
    if (point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) continue
    if (box.width * box.height < smallest) {
      nearest = frame
      smallest = box.width * box.height
    }
  }
  return nearest
}

// Only release commits membership. A stationary pointer can arm the target.
export function createGroupDropHover(canvas: Element | null, preview: () => void) {
  let frame: HTMLElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let armed = false
  function clear() {
    clearTimeout(timer)
    frame?.removeAttribute("data-group-drop")
    frame = null
    armed = false
  }
  return {
    move(event: DragEvent, skip?: string) {
      const point = "changedTouches" in event ? event.changedTouches[0] : event
      const next = point ? groupFrameAtPoint(canvas, { x: point.clientX, y: point.clientY }, skip) : null
      if (next === frame) return
      clear()
      frame = next
      if (!frame) return
      frame.dataset.groupDrop = "pending"
      timer = setTimeout(() => {
        if (!frame?.isConnected) return
        armed = true
        frame.dataset.groupDrop = "ready"
        preview()
      }, dwellMs)
    },
    armCurrent() {
      if (!frame?.isConnected || armed) return
      clearTimeout(timer)
      armed = true
      frame.dataset.groupDrop = "ready"
    },
    invalid(value: boolean) { if (frame && armed) frame.dataset.groupDrop = value ? "invalid" : "ready" },
    get candidate() { return frame?.dataset.canvasParticleGroup },
    get ready() { return armed && frame?.isConnected ? frame.dataset.canvasParticleGroup : undefined },
    clear,
  }
}
