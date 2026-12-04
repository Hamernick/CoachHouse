"use client"

import {
  useCallback,
  useEffect,
  useState,
  useRef,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react"
import type { Node, ReactFlowInstance } from "@xyflow/react"
import type { PlanFormOutcomes } from "../lib/particle-plan-branches"
import type { ParticleGraph } from "../types"
import type { ParticleNodeData } from "../components/particle-node"
import { useParticleExpansion } from "./use-particle-expansion"
import { hasParticleMembership } from "../lib/particle-membership-responsibility"
import { toast } from "@/lib/toast"
import { particlePlacementBounds } from "../lib/particle-creation-placement"
import { useParticleWalkthrough } from "./use-particle-walkthrough"
import type { ParticleSelectionOptions } from "../lib/particle-selection-options"
import { readWorkspaceFocusViewport } from "@/lib/workspace-canvas/focus-viewport"
import { captureWorkspaceCameraIntent, interruptWorkspaceCamera } from "@/lib/workspace-canvas/camera-intent"

export function useParticleSelection({
  graph, formOutcomes,
  selectedId,
  selectParticle,
  setNodes,
  dirty,
  getSelectedIds,
  flow,
  expansionBlocked = false,
}: {
  graph: ParticleGraph | null
  formOutcomes?: PlanFormOutcomes
  selectedId: string | null
  selectParticle: (id: string | null) => void
  setNodes: Dispatch<SetStateAction<Node<ParticleNodeData>[]>>
  dirty: RefObject<boolean>
  getSelectedIds?: () => string[]
  expansionBlocked?: boolean
  flow?: RefObject<ReactFlowInstance | null>
}) {
  const collapseExpansion = useRef<(restoreFocus: boolean) => void>(() => {})
  const [shareParticleIds, setShareParticleIds] = useState<string[]>([])
  const [inspectorView, setInspectorView] = useState<NonNullable<ParticleSelectionOptions["view"]>>("details")
  const currentView = useRef(inspectorView)
  const currentGraph = useRef(graph)
  currentGraph.current = graph
  const focusFrame = useRef<number | null>(null)
  const cancelPendingFocus = useCallback(() => {
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current)
    focusFrame.current = null
  }, [])
  useEffect(() => cancelPendingFocus, [cancelPendingFocus, graph?.workspaceId])
  const [calendarEntryRequest, setCalendarEntryRequest] = useState<{
    id: string
    key: number
  } | null>(null)
  const select = useCallback(
    (
      id: string | null,
      options?: ParticleSelectionOptions
    ) => {
      if (id !== null && !graph?.particles.some((item) => item.id === id))
        return false
      if (id === null && selectedId === null) {
        collapseExpansion.current(false)
        cancelPendingFocus()
        if (flow && flow.current) interruptWorkspaceCamera(flow.current)
        return true
      }
      const nextView = options?.view ?? "details"
      if (dirty.current && (currentView.current === "share" || nextView === "share") &&
        (id !== selectedId || currentView.current !== nextView)) {
        toast.error("Save or discard the open page changes first.")
        return false
      }
      if (
        dirty.current &&
        (id !== selectedId || currentView.current !== nextView) &&
        !window.confirm("Discard unsaved Particle changes?")
      )
        return false
      collapseExpansion.current(false)
      cancelPendingFocus()
      if (flow && flow.current) interruptWorkspaceCamera(flow.current)
      selectParticle(id)
      if (nextView === "share" && id) {
        const selected = options?.shareParticleIds ?? getSelectedIds?.() ?? []
        const ids = selected.includes(id) ? selected : [id]
        setShareParticleIds(ids.filter((key) => graph?.particles.some((item) => item.id === key)))
      }
      currentView.current = nextView
      setInspectorView(nextView)
      setCalendarEntryRequest((current) =>
        options?.calendarEntryId
          ? { id: options.calendarEntryId, key: (current?.key ?? 0) + 1 }
          : null
      )
      if (id)
        setNodes((current) =>
          current.map((node) => {
            const selected =
              node.id === id ||
              Boolean((options?.preserveSelection || nextView === "share") && node.selected)
            return node.selected === selected
              ? node
              : { ...node, selected: Boolean(selected) }
          })
        )
      if (id === null && selectedId && options?.restoreFocus !== false) {
        focusFrame.current = window.requestAnimationFrame(() => {
          focusFrame.current = null
          if (!currentGraph.current?.particles.some(item => item.id === selectedId && !item.canvasHidden)) return
          document
            .querySelector<HTMLElement>(
              `.react-flow__node[data-id="${selectedId}"]`
            )
            ?.focus({ preventScroll: true })
        })
      }
      return true
    },
    [selectParticle, selectedId, graph, dirty, setNodes, getSelectedIds, cancelPendingFocus, flow]
  )
  const expansion = useParticleExpansion({ graph, flow, select })
  collapseExpansion.current = expansion.collapse
  const focusCanvas = useCallback((id: string, ignoredOccluder?: Element) => {
    if (!flow) return false
    const particle = graph?.particles.find(item => item.id === id)
    const canvas = flow.current
    if (!particle || particle.canvasHidden || !canvas) return false
    const animation = {
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 320,
      ease: (t: number) => t * t * (3 - 2 * t),
      interpolate: "linear" as const,
    }
    const node = canvas.getNode(id)
    // Direct viewport movement also works with controlled/virtualized nodes;
    // fitView queues a node update which may never flush on this canvas.
    const fallback = particlePlacementBounds(particle, hasParticleMembership(graph, particle.id))
    const internal = canvas.getInternalNode?.(id)
    const width = internal?.measured?.width ?? node?.measured?.width ?? node?.width ?? fallback.width
    const height = internal?.measured?.height ?? node?.measured?.height ?? node?.height ?? fallback.height
    const position = internal?.internals.positionAbsolute ?? node?.position ?? particle.position
    const viewport = readWorkspaceFocusViewport({ ...position, width, height }, ignoredOccluder)
    // A measured, fully obscured card gets a read-only preview in the existing
    // focused surface. Missing DOM measurements retain offscreen navigation.
    if (viewport === null) return select(id, { view: "preview" })
    if (!select(null, { restoreFocus: false })) return false
    setNodes(current => current.map(node => {
      const selected = node.id === id
      return Boolean(node.selected) === selected ? node : { ...node, selected }
    }))
    if (!viewport) {
      void canvas.setCenter(position.x + width / 2, position.y + height / 2, { zoom: 1, ...animation })
    } else if (animation.duration === 0) {
      void canvas.setViewport(viewport, animation)
    } else {
      const cameraIsCurrent = captureWorkspaceCameraIntent(canvas)
      // Give the selection and any closing panel a paint before starting the camera clock.
      focusFrame.current = window.requestAnimationFrame(() => {
        focusFrame.current = window.requestAnimationFrame(() => {
          focusFrame.current = null
          if (cameraIsCurrent() && flow.current === canvas) void canvas.setViewport(viewport, animation)
        })
      })
    }
    return true
  }, [graph, flow, select, setNodes])
  const walkthrough = useParticleWalkthrough({ graph, formOutcomes, selectedId, dirty, flow, select, focusCanvas, setNodes, getSelectedIds,
    inspection: { view: inspectorView, shareParticleIds, calendarEntryId: calendarEntryRequest?.id } })
  const cancelWalkthrough = walkthrough.cancel
  const activeWalkthroughId = walkthrough.currentId
  const selectDirect = useCallback((id: string | null, options?: Parameters<typeof select>[1]) => {
    const accepted = select(id, options)
    if (accepted && id && id !== activeWalkthroughId) cancelWalkthrough()
    return accepted
  }, [select, activeWalkthroughId, cancelWalkthrough])
  const focusDirect = useCallback((id: string, ignoredOccluder?: Element) => {
    const accepted = focusCanvas(id, ignoredOccluder)
    if (accepted) cancelWalkthrough()
    return accepted
  }, [focusCanvas, cancelWalkthrough])
  const expandParticle = expansion.expand
  const expand = useCallback((id: string) => {
    if (expansionBlocked) return false
    const accepted = expandParticle(id)
    if (accepted) cancelWalkthrough()
    return accepted
  }, [expandParticle, cancelWalkthrough, expansionBlocked])
  return { ...expansion, expand, select: selectDirect, focusCanvas: focusDirect, walkthrough, calendarEntryRequest, inspectorView, shareParticleIds }
}
