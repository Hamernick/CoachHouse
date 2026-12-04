import { particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import type { Node, OnNodeDrag } from "@xyflow/react"
import { particleLibraryEntryId, type Particle } from "@/features/workspace-particles/client"

export const CANVAS_FILE_DROP = "workspace-dashboard:add-library-entry"

export function canvasLibraryEntry(node: Node): string | undefined {
  if (particleBodyOf(node) === "dashboardDocument") return (node.data.item as { id?: string } | undefined)?.id
  const particle = particleBodyOf(node) === "workspace-particle" ? node.data.particle as Particle | undefined : undefined
  return particle && particleLibraryEntryId(particle)
}

export function findCanvasFileDrop(canvas: Element | null, event: Parameters<OnNodeDrag>[0], id: string) {
  const target = canvas?.querySelector<HTMLElement>("[data-dashboard-file-drop]")
  const box = target?.closest("[data-dashboard-particle]")?.getBoundingClientRect()
  const point = "changedTouches" in event ? event.changedTouches[0] : event
  if (!target || !point || !box || point.clientX < box.left || point.clientX > box.right || point.clientY < box.top || point.clientY > box.bottom) return
  const accepted = !target.dispatchEvent(new CustomEvent(CANVAS_FILE_DROP, { cancelable: true, detail: { id, commit: false } }))
  return accepted ? target : undefined
}
