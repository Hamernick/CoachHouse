"use client"
import { useLayoutEffect, useRef, useState } from "react"
import type { Node } from "@xyflow/react"

const duration = 180
const isWork = (node: Node) => node.className?.split(" ").includes("work-particle-open")

// Animate the actual React Flow coordinates so handles and edges follow each frame.
export function useWorkParticleMotion<N extends Node>(target: N[], scope: string) {
  const previous = useRef({ scope, nodes: target })
  const [frame, setFrame] = useState(target)
  useLayoutEffect(() => {
    const last = previous.current
    const before = new Map(last.nodes.map(node => [node.id, node]))
    const publish = (nodes: N[]) => { previous.current = { scope, nodes }; setFrame(nodes) }
    if (last.scope !== scope || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      publish(target); return
    }
    const moves = target.map(node => {
      const old = before.get(node.id) ?? { ...node, hidden: true }
      if ((node.hidden && !node.className?.includes("work-particle-closed")) || node.dragging || (!isWork(old) && !isWork(node))) return null
      return { old, entering: !node.hidden && old.hidden, exiting: !!node.hidden && !old.hidden,
        moving: !node.hidden && !old.hidden && (node.position.x !== old.position.x || node.position.y !== old.position.y) }
    })
    if (!moves.some(m => m && (m.entering || m.exiting || m.moving))) { publish(target); return }
    let request = 0
    const start = performance.now()
    const draw = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      if (t === 1) { publish(target); return }
      const k = 1 - (1 - t) ** 3
      publish(target.map((node, index) => {
        const m = moves[index]
        if (!m || !(m.entering || m.exiting || m.moving)) return node
        const end = m.exiting ? { x: m.old.position.x - 6, y: m.old.position.y } : node.position
        const opacity = m.entering ? 0 : Number(m.old.style?.opacity ?? 1)
        const from = m.entering ? { x: end.x - 8, y: end.y } : m.old.position
        return { ...node, hidden: false, position: { x: from.x + (end.x - from.x) * k, y: from.y + (end.y - from.y) * k },
          style: { ...node.style, opacity: opacity + ((m.exiting ? 0 : 1) - opacity) * k, ...(m.exiting && { pointerEvents: "none" as const }) } }
      }))
      request = requestAnimationFrame(draw)
    }
    draw(start)
    return () => cancelAnimationFrame(request)
  }, [scope, target])
  return previous.current.scope === scope ? frame : target
}
