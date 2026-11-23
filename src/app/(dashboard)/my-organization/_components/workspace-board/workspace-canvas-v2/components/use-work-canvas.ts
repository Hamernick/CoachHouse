"use client"
import { useMemo, useState, type SetStateAction } from "react"
import type { Node, ReactFlowProps } from "@xyflow/react"
import { closedWorkView, projectWorkParticles, useWorkParticleMotion, useWorkParticleReveal, type WorkParticleView } from "@/features/workspace-objectives/client"
import type { useWorkspaceParticleFlow } from "./workspace-particle-canvas-providers"
import type { useWorkspaceParticleLibrary } from "./use-workspace-particle-library"

export function useWorkCanvas(workScope: string, particles: ReturnType<typeof useWorkspaceParticleFlow>, library: ReturnType<typeof useWorkspaceParticleLibrary>,
  enabled: boolean, flowFrameContainer: HTMLElement | null) {
  const [work, setWork] = useState({ scope: workScope, view: closedWorkView })
  const workView = work.scope === workScope ? work.view : closedWorkView
  const [dragOwners, setDragOwners] = useState(() => new Map<string, typeof workView.open>())
  const dragged = useMemo(() => new Set([...dragOwners].filter(([, owners]) =>
    owners.some(owner => workView.open.includes(owner))).map(([id]) => id)), [dragOwners, workView.open])
  const targetWorkNodes = useMemo(() => !enabled ? particles.nodes :
    projectWorkParticles(particles.nodes, particles.graph?.particles ?? [], workView, library.nodes, dragged),
    [enabled, particles.nodes, particles.graph, workView, library.nodes, dragged])
  const workNodes = useWorkParticleMotion(targetWorkNodes, workScope)
  useWorkParticleReveal(targetWorkNodes, workView, particles.flow.current, flowFrameContainer, workScope)
  function onWorkView(update: SetStateAction<WorkParticleView>) {
    setWork(current => {
      const previous = current.scope === workScope ? current.view : closedWorkView
      const view = typeof update === "function" ? update(previous) : update
      return current.scope === workScope && previous === view ? current : { scope: workScope, view }
    })
  }
  function recordDrag(group: Node[]) {
    const moved = group.filter(item => item.className?.includes("work-particle-open"))
    if (moved.length) setDragOwners(previous => {
      const next = new Map([...previous].filter(([id]) => dragged.has(id)))
      for (const item of moved) next.set(item.id, workView.open.filter(anchor => {
        const root = particles.graph?.particles.find(p => p.id === anchor.id)
        return anchor.id === item.id || (root?.type === "objective" && root.data.planning?.plans.some(plan => plan.particleIds.includes(item.id)))
      }))
      return next
    })
  }
  function dragHandlers(handlers: Pick<ReactFlowProps, "onNodeDragStop" | "onSelectionDragStop">): typeof handlers {
    return {
      onNodeDragStop(event, node, group) {
        recordDrag(group.length ? group : [node])
        handlers.onNodeDragStop?.(event, node, group)
      },
      onSelectionDragStop(event, group) {
        recordDrag(group)
        handlers.onSelectionDragStop?.(event, group)
      },
    }
  }
  return { workNodes, workView, onWorkView, dragHandlers }
}
