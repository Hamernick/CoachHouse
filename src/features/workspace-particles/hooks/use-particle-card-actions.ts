"use client"

import { useCallback, useEffect, useRef, type RefObject } from "react"
import { toast } from "@/lib/toast"
import {
  particleCardOperation,
  type ParticleCardAction,
} from "../lib/particle-card-actions"
import type { useParticleSession } from "./use-particle-session"
import type { ParticleGroupResize } from "./use-particle-resize"

type Input = {
  session: ReturnType<typeof useParticleSession>
  flush: () => Promise<boolean>
  dirty: RefObject<boolean>
  removalChanged?: (id: string, pending: boolean) => void
  blocked: boolean
  resizeBusy?: boolean
  groupResize?: RefObject<ParticleGroupResize | null>
}

export function useParticleCardActions(input: Input) {
  const latest = useRef(input)
  latest.current = input
  const tail = useRef<Promise<boolean> | null>(null)
  const removals = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  return useCallback(async (id: string, action: ParticleCardAction, resizeRevision?: number) => {
    const familyResize = action.startsWith("family_")
    const resizeGrip = familyResize && resizeRevision !== undefined
    const isBlocked = (state: Input) => state.blocked || (state.resizeBusy && !resizeGrip)
    const current = latest.current
    const previous = tail.current
    const removing = action === "remove"
    const queueRemoval = removing && previous && removals.current.size > 0
    if (isBlocked(current) || current.session.error || !current.session.canEditParticles ||
        (previous && !queueRemoval) || (!current.session.editable && !queueRemoval) || removals.current.has(id)) return false
    if (current.dirty.current) {
      toast.error("Save or discard the open Particle edits first.")
      return false
    }
    if (removing) {
      removals.current.add(id)
      current.removalChanged?.(id, true)
    }
    const inScope = () => mounted.current && latest.current.session.commit === current.session.commit &&
      latest.current.session.canEditParticles && !isBlocked(latest.current) && !latest.current.dirty.current
    const execute = async () => {
      if (previous && !(await previous)) return false
      if (!inScope() || !(await current.flush()) || !inScope()) return false
      const next = latest.current
      const graph = next.session.getCurrentGraph()
      if (
        isBlocked(next) ||
        next.dirty.current ||
        next.session.error ||
        graph?.workspaceId !== current.session.graph?.workspaceId
      )
        return false
      const particle = graph?.particles.find((item) => item.id === id)
      if (!particle || (resizeGrip && particle.revision !== resizeRevision)) return false
      const duplicateObjective = action === "duplicate" && particle.type === "objective"
      if (particle.canvasHidden && action !== "delete" && !duplicateObjective) return false
      const operation = particleCardOperation(
        particle,
        action,
        () => crypto.randomUUID(),
        new Date().toISOString()
      )
      if (!operation) return false
      const grouped = familyResize && operation.kind === "put_particle" && operation.particle.size
        ? next.groupResize?.current?.commit(id, operation.particle.size)
        : undefined
      const applied = await (grouped ?? next.session.commit([operation]))
      if (applied && (action === "remove" || action === "delete") && inScope() && latest.current.session.selectedId === id)
        next.session.select(null)
      return applied
    }
    const job = execute()
    tail.current = job
    try {
      return await job
    } catch {
      toast.error("Could not update this Particle. Try again.")
      return false
    } finally {
      if (tail.current === job) tail.current = null
      if (removing) {
        removals.current.delete(id)
        if (mounted.current) current.removalChanged?.(id, false)
      }
    }
  }, [])
}
