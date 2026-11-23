import "server-only"

import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { createParticle, type ParticleBatch, type ParticleCommit, type ParticleGraph, type ParticleResult } from "@/features/workspace-particles"
import { resourceMatchTargetSchema } from "../matching-types"
import { resourceMatchContext, resourceMatchRpc } from "./resource-matches"

const addInput = z.strictObject({
  target: resourceMatchTargetSchema,
  canvasId: z.uuid().nullable(),
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }),
})

type WriteParticles = (batch: ParticleBatch, canvasId?: string) => Promise<ParticleResult<ParticleCommit>>

function workPlacementId(organizationId: string, canvasId: string | null, opportunityId: string) {
  const hex = createHash("sha256").update(JSON.stringify(["funding-work-placement", organizationId, canvasId, opportunityId])).digest("hex")
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-")
}

function placementsFor(graph: ParticleGraph, opportunityId: string) {
  return graph.particles.flatMap(particle => {
    if (particle.type !== "activity") return []
    const widget = particle.data.widget
    return widget?.kind === "opportunity" && widget.organizationId === graph.workspaceId && widget.opportunityId === opportunityId
      ? [{ particle, widget }] : []
  })
}

export async function addChatFundingOpportunityToWork(input: unknown, write: WriteParticles) {
  const request = addInput.parse(input)
  const context = await resourceMatchContext(request.target, false)
  if (context.canvasId !== request.canvasId || context.resource.canvasHidden)
    throw new Error("This resource is unavailable on the current canvas.")

  const { matches } = await resourceMatchRpc(context, "list")
  const match = matches.find(item => item.id === request.id)
  if (!match || match.updatedAt !== request.updatedAt || match.stale || match.status !== "saved" || !match.opportunityId)
    throw new Error("Reopen the current saved opportunity before adding it to Work.")
  if (!match.assessment.active) throw new Error("Refresh the official notice before adding this opportunity to Work.")

  const opportunityId = match.opportunityId
  const { data: source, error } = await context.supabase.from("organization_finance_opportunities").select("id")
    .eq("org_id", context.target.organizationId).eq("id", opportunityId).eq("external_provider", "grants_gov")
    .eq("external_opportunity_id", match.notice.externalId).neq("status", "dismissed")
    .abortSignal(AbortSignal.timeout(10_000)).maybeSingle()
  if (error || source?.id !== opportunityId) throw new Error("This opportunity source is unavailable.")

  const title = match.notice.title.slice(0, 240)
  const receipt = (state: "added" | "existing", workId: string) => ({ state, workId, opportunityId, title })
  const placements = placementsFor(context.graph, opportunityId)
  const existing = placements.find(({ widget, particle }) => widget.work && !particle.canvasHidden)
  if (existing) return receipt("existing", existing.particle.id)

  // Preserve the existing widget, if present. Store only the public title and
  // a reference to the authorized Finance source on a new Work item.
  const previous = placements.find(({ particle }) => !particle.canvasHidden) ?? placements[0]
  const workId = previous?.particle.id ?? workPlacementId(context.target.organizationId, request.canvasId, opportunityId)
  const particle = previous?.particle ?? createParticle("activity", {
    id: workId, workspaceId: context.target.organizationId, title, now: new Date().toISOString(),
  })
  if (particle.type !== "activity") throw new Error("Could not prepare this opportunity.")
  const widget = previous?.widget ?? { kind: "opportunity" as const, organizationId: context.target.organizationId, opportunityId }
  const result = await write({
    id: randomUUID(), baseRevision: context.graph.revision, requireExactRevision: true, workspaceId: context.target.organizationId,
    operations: [{ kind: "put_particle", expectedRevision: previous?.particle.revision ?? null,
      particle: { ...particle, canvasHidden: false, ...(!previous ? { size: "large" as const } : {}),
        data: { ...particle.data, widget: { ...widget, work: widget.work ?? {} } } } }],
  }, request.canvasId ?? undefined)

  if (result.ok && placementsFor(result.value.graph, opportunityId)
    .some(item => item.particle.id === workId && !item.particle.canvasHidden && item.widget.work))
    return receipt("added", workId)

  // A concurrent Add or lost write response may have saved the same reference.
  // A fresh projection must confirm it before a retry is reported successful.
  const current = await resourceMatchContext(request.target, false)
  const saved = current.canvasId === request.canvasId && placementsFor(current.graph, opportunityId)
    .find(({ widget, particle }) => widget.work && !particle.canvasHidden)
  if (saved) return receipt("existing", saved.particle.id)
  throw new Error("Could not confirm this opportunity in Work. Refresh your workspace before retrying.")
}
