"use client"

import { useReactFlow } from "@xyflow/react"
import { useRef } from "react"
import { applyResearchDraft, type ResearchDraft, type ResearchResult } from "@/features/workspace-ai/client"
import { captureWorkspaceCameraIntent } from "@/lib/workspace-canvas/camera-intent"
import type { ParticleGraph } from "../types"
import { readAnchoredChatBounds, revealChatPlacement } from "../lib/particle-placement-viewport"
import { researchVisiblePlacement } from "../lib/research-visible-placement"

/** The existing Add action owns placement and camera movement; no extra controls. */
export function useResearchPlacement() {
  const flow = useReactFlow()
  const camera = useRef<{ viewport: ReturnType<typeof flow.getViewport>; isCurrent: () => boolean } | null>(null)
  const prepare = (graph: ParticleGraph, result: ResearchResult, userId: string, draft?: ResearchDraft) => {
    camera.current = { viewport: flow.getViewport(), isCurrent: captureWorkspaceCameraIntent(flow) }
    const chat = readAnchoredChatBounds(flow)
    if (!chat) return undefined
    const measured = flow.getNodes().filter(node => !node.hidden).flatMap(node => {
      const internal = flow.getInternalNode(node.id)
      return internal?.measured.width && internal.measured.height
        ? [{ ...internal.internals.positionAbsolute, width: internal.measured.width, height: internal.measured.height }] : []
    })
    return researchVisiblePlacement(graph, applyResearchDraft(result, draft), userId, chat, measured)
  }
  const reveal = async (graph: ParticleGraph, added: string[]) => {
    const viewport = flow.getViewport(), captured = camera.current
    if (!captured?.isCurrent() || viewport.x !== captured.viewport.x || viewport.y !== captured.viewport.y || viewport.zoom !== captured.viewport.zoom) return
    const placed = graph.particles.filter(item => added.includes(item.id) && !item.canvasHidden)
    await revealChatPlacement(flow, placed, placed.find(item => item.type === "objective"))
  }
  return { prepare, reveal }
}
