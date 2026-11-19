"use client"

import { useCallback, useMemo, useRef } from "react"
import { toast } from "@/lib/toast"
import { personPlacements, planPersonPlacementChanges, type ParticleSession } from "@/features/workspace-particles/client"
import type { WorkspaceCanvasPersonPlacement } from "./workspace-canvas-person-node-model"

/** Retain browser-only placements until explicitly edited. Shared hidden records
 * suppress old browser entries without destroying recovery data. */
export function useSharedWorkspacePersonPlacements({ session, legacy, availablePersonIds, enabled }: {
  session: ParticleSession
  legacy: WorkspaceCanvasPersonPlacement[]
  availablePersonIds: ReadonlySet<string>
  enabled: boolean
}) {
  const { getCurrentGraph, editable, commit: commitBatch } = session
  const busy = useRef(false)
  const placements = useMemo(() => {
    const shared = session.graph ? personPlacements(session.graph) : new Map()
    return [
      ...legacy.filter(item => !shared.has(item.personId)),
      ...Array.from(shared, ([personId, item]) => ({ personId, x: item.position.x, y: item.position.y, locked: item.locked, hidden: item.canvasHidden })).filter(item => !item.hidden),
    ].filter(item => availablePersonIds.has(item.personId))
  }, [session.graph, legacy, availablePersonIds])
  const commit = useCallback((updater: (current: WorkspaceCanvasPersonPlacement[]) => WorkspaceCanvasPersonPlacement[]) => {
    const graph = getCurrentGraph()
    if (!enabled || !editable || busy.current || !graph) return
    const next = updater(placements)
    if (next === placements) return
    const convert = (items: WorkspaceCanvasPersonPlacement[]) => items.map(item => ({ personId: item.personId, position: { x: item.x, y: item.y } }))
    const planned = planPersonPlacementChanges({ graph, before: convert(placements), after: convert(next), uuid: () => crypto.randomUUID(), now: new Date().toISOString() })
    if (!planned.ok) { toast.error(planned.error); return }
    if (!planned.value.length) return
    busy.current = true
    void commitBatch(planned.value, { optimistic: true }).then(saved => {
      if (saved) toast.success("Canvas updated")
    }).catch(() => toast.error("Unable to save canvas changes.")).finally(() => { busy.current = false })
  }, [getCurrentGraph, editable, commitBatch, placements, enabled])
  return { placements, commit, editable: enabled && session.editable }
}
