import { z } from "zod"
import { researchSourceSchema } from "@/lib/workspace/research-source-schema"
import { particleResponsibilitySchema } from "./particle-responsibility"
import { formDefinitionSchema } from "@/features/organization-forms"

const members = z.array(z.uuid()).max(250).refine(ids => new Set(ids).size === ids.length, "Plan members must be unique.")
export const particlePlanNoteEditSchema = z.strictObject({
  particleId: z.uuid(), expectedRevision: z.number().int().nonnegative(), content: z.string().max(6000),
})
const contents = { title: z.string().trim().min(1).max(240), particleIds: members,
  optionalParticleIds: members.optional(),
  assignments: z.array(z.strictObject({ particleId: z.uuid(), responsibility: particleResponsibilitySchema })).max(250).optional(),
  links: z.array(z.strictObject({ source: z.uuid(), target: z.uuid(), outcome: z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/).optional() })).max(60).optional(),
  researchRunId: z.uuid().optional(),
  summary: z.string().max(1500).optional(),
  sources: z.array(researchSourceSchema).max(40).optional(),
}
const validAssignments = (value: { particleIds: string[]; assignments?: { particleId: string }[]; optionalParticleIds?: string[] }) =>
  (value.optionalParticleIds ?? []).every(id => value.particleIds.includes(id)) &&
  new Set(value.assignments?.map(item => item.particleId)).size === (value.assignments?.length ?? 0) &&
  (value.assignments ?? []).every(item => value.particleIds.includes(item.particleId))
export const particlePlanSchema = z.strictObject({
  id: z.uuid(), revision: z.number().int().nonnegative(), ...contents,
}).refine(validAssignments, "Assignments must reference distinct plan members.")
export const particlePlanProposalSchema = z.strictObject({
  id: z.uuid(), planId: z.uuid(), baseRevision: z.number().int().nonnegative().nullable(),
  ...contents, authorId: z.uuid(), createdAt: z.iso.datetime(),
  noteEdits: z.array(particlePlanNoteEditSchema).max(4).optional(),
  formEdits: z.array(z.strictObject({ particleId: z.uuid(), expectedRevision: z.number().int().nonnegative(),
    before: formDefinitionSchema, definition: formDefinitionSchema })).max(1).optional(),
  status: z.enum(["pending", "accepted", "rejected", "superseded"]),
  supersedesProposalId: z.uuid().optional(), supersededBy: z.uuid().optional(), supersededAt: z.iso.datetime().optional(),
  reviewedBy: z.uuid().optional(), reviewedAt: z.iso.datetime().optional(),
}).refine(validAssignments, "Assignments must reference distinct plan members.")
  .refine(value => new Set(value.noteEdits?.map(edit => edit.particleId)).size === (value.noteEdits?.length ?? 0) &&
    (value.noteEdits ?? []).every(edit => value.particleIds.includes(edit.particleId)), "Note edits must reference distinct plan members.")
  .refine(value => (value.formEdits ?? []).every(edit => value.particleIds.includes(edit.particleId)), "Form edits must reference existing plan members.")
  .refine(value => value.status === "pending" || value.status === "superseded"
  ? !value.reviewedBy && !value.reviewedAt
  : Boolean(value.reviewedBy && value.reviewedAt), "Review requires an actor and timestamp.")
  .refine(value => value.status === "superseded" ? Boolean(value.supersededBy && value.supersededBy !== value.id && value.supersededAt)
    : !value.supersededBy && !value.supersededAt, "Supersession requires a replacement and timestamp.")
export const particlePlanningSchema = z.strictObject({
  plans: z.array(particlePlanSchema).max(40),
  proposals: z.array(particlePlanProposalSchema).max(100),
}).refine(value => new Set(value.plans.map(plan => plan.id)).size === value.plans.length &&
  new Set(value.proposals.map(proposal => proposal.id)).size === value.proposals.length, "Planning IDs must be unique.")
export type ParticlePlan = z.infer<typeof particlePlanSchema>
export type ParticlePlanProposal = z.infer<typeof particlePlanProposalSchema>
export type ParticlePlanning = z.infer<typeof particlePlanningSchema>

/** Keep review-only fields out of the strict accepted-plan contract. */
export function planFromProposal(proposal: ParticlePlanProposal): ParticlePlan {
  const { planId, baseRevision, title, particleIds, assignments, optionalParticleIds, links, researchRunId, summary, sources } = proposal
  return { id: planId, revision: baseRevision ?? 0, title, particleIds,
    ...(assignments ? { assignments } : {}), ...(optionalParticleIds ? { optionalParticleIds } : {}), ...(links ? { links } : {}), ...(researchRunId ? { researchRunId } : {}),
    ...(summary !== undefined ? { summary } : {}), ...(sources ? { sources } : {}) }
}
