import "server-only"
import { z } from "zod"
import { formDefinitionSchema } from "@/features/organization-forms"
import { formSourceSchema, runFormSource } from "@/features/organization-forms/server"
import { researchSelectedPlan } from "./research-selected-plan"
import { researchFormOutputsEnabled } from "./research-output-config"
import type { ResearchContext } from "./research-context"
import type { ResearchFormSource } from "../lib/research-form-edits"

const canvas = z.object({ particleGraph: z.object({ particles: z.array(z.object({ id: z.string(), type: z.string(), revision: z.number().int().optional(), data: z.object({ source: z.unknown().optional(), widget: z.object({ kind: z.string() }).passthrough().optional() }).passthrough() }).passthrough()) }).optional() }).passthrough()
const board = canvas.extend({ workspaceCatalog: z.object({ entries: z.array(z.object({ state: canvas })) }).passthrough().optional() })

/** Fail closed without disclosing other canvases. Ordinary single-source forms use existing editor ACL. */
export async function withResearchEditableForms(context: ResearchContext): Promise<ResearchContext> {
  const editableForms = new Map<string, ResearchFormSource>()
  if (!researchFormOutputsEnabled() || !context.target.plan) return { ...context, editableForms }
  const plan = researchSelectedPlan(context)
  const candidates = context.graph.particles.filter(particle => plan?.particleIds.includes(particle.id) &&
    !context.inaccessibleParticleIds?.has(`particle:${particle.id}`) && particle.type === "activity" &&
    !particle.data.source && particle.data.widget?.kind === "form")
  if (!candidates.length) return { ...context, editableForms }
  // The projection helper can hide canvases. Only the original RLS read proves full scope.
  const { data, error } = await context.supabase.from("organization_workspace_boards").select("state")
    .eq("org_id", context.target.organizationId).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
  const parsed = board.safeParse(data?.state)
  if (error || !parsed.success) return { ...context, editableForms }
  const appearances = [parsed.data, ...(parsed.data.workspaceCatalog?.entries.map(entry => entry.state) ?? [])]
    .flatMap(state => state.particleGraph?.particles ?? [])
  for (const particle of candidates) {
    const occurrences = appearances.filter(item => item.id === particle.id && item.type === "activity" && !item.data.source && item.data.widget?.kind === "form")
    if (occurrences.length !== 1 || occurrences[0].revision !== particle.revision) continue
    try {
      const source = formSourceSchema.parse(await runFormSource(context.user.id, {
        action: "read_form_source", organizationId: context.target.organizationId, formId: particle.id,
      }))
      if (particle.type !== "activity" || particle.data.widget?.kind !== "form" ||
          source.title !== particle.title || source.description !== (particle.description ?? "") ||
          JSON.stringify(source.definition) !== JSON.stringify(formDefinitionSchema.parse(particle.data.widget.definition))) continue
      const pending = context.objective?.data.planning?.proposals.find(value => value.id === context.target.proposalId)?.formEdits?.find(edit => edit.particleId === particle.id)
      editableForms.set(`particle:${particle.id}`, { expectedRevision: particle.revision, definition: pending?.definition ?? source.definition, before: source.definition })
      // Keep every eligible identity; whole-request admission rejects oversized context.
    } catch { /* Generic unavailable: no partial definitions or source-access details. */ }
  }
  return { ...context, editableForms }
}
