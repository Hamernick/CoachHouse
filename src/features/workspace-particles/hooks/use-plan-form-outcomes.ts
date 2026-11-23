"use client"

import { useCallback, useMemo, useState } from "react"
import type { ParticleGraph } from "../types"

import { planFormOutcomeKey } from "../lib/particle-plan-branches"

type Result = { sourceRevision: string; outcome: string | null }

/** Personal routing is display state. Never merge a participant's answer into a
 * shared decision or submit the computed outcome with an ordinary board write. */
export function usePlanFormOutcomes(graph: ParticleGraph | null, actorId?: string) {
  const scope = JSON.stringify([actorId, graph?.workspaceId])
  const [cache, setCache] = useState<{scope:string; results:Record<string,Result | null>}>({scope,results:{}})
  const record = useCallback((placementId: string, result: Result | null) => {
    setCache(previous => {
      const results = previous.scope === scope ? previous.results : {}
      const prior = results[placementId]
      if (prior?.outcome === result?.outcome && prior?.sourceRevision === result?.sourceRevision && previous.scope === scope) return previous
      return { scope, results:{...results,[placementId]:result ? {sourceRevision:result.sourceRevision,outcome:result.outcome} : null} }
    })
  }, [scope])
  const outcomes = useMemo(() => {
    const byPlan = new Map<string, Map<string,string | null>>()
    for (const particle of graph?.particles ?? []) {
      const widget = particle.type === "activity" ? particle.data.widget : null
      if (widget?.kind !== "form" || !widget.planStep || !widget.sourceRevision) continue
      const {objectiveId,planId,stepId} = widget.planStep
      const key = planFormOutcomeKey(objectiveId,planId)
      const steps = byPlan.get(key) ?? new Map<string,string | null>()
      const result = cache.scope === scope ? cache.results[particle.id] : null
      steps.set(stepId,result?.sourceRevision === widget.sourceRevision ? result.outcome : null)
      byPlan.set(key,steps)
    }
    return byPlan
  }, [graph, cache, scope])
  return {record, outcomes}
}
