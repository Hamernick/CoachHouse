import { z } from "zod"
import { researchDraftSchema, researchRecoveryDraftSchema, researchFormRecoveryDraftSchema } from "./research-draft"
import { formSourceReceiptSchema } from "@/features/organization-forms"

export const researchDraftCheckpointSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  draft: researchRecoveryDraftSchema.nullable(),
  attempted: z.boolean(),
}).refine(value => !value.attempted || value.draft !== null)
export type ResearchDraftCheckpoint = z.infer<typeof researchDraftCheckpointSchema>
export const researchDraftWriteSchema = z.strictObject({
  revision: z.number().int().nonnegative(), editId: z.uuid(),
  draft: researchRecoveryDraftSchema.nullable(), attempted: z.boolean(),
}).refine(value => !value.attempted || value.draft !== null)
export type ResearchDraftWrite = z.infer<typeof researchDraftWriteSchema>
export type ResearchDraftReply = { checkpoint: ResearchDraftCheckpoint } | { error: string; conflict?: boolean }

/** The form-only RPC branch independently derives application from the stored
 * run/draft + canonical operation after current source authorization. Never accept
 * this receipt from a caller, or infer success from attempted=true alone. */
export const researchFormDraftCheckpointSchema = z.strictObject({
  revision: z.number().int().nonnegative(), draft: researchFormRecoveryDraftSchema.nullable(), attempted: z.boolean(),
  application: formSourceReceiptSchema.nullable(),
}).refine(value => (!value.attempted || value.draft !== null) && (!value.application || (value.attempted && value.draft !== null)))
export const researchFormDraftWriteSchema = z.strictObject({
  revision: z.number().int().nonnegative(), editId: z.uuid(), draft: researchFormRecoveryDraftSchema.nullable(), attempted: z.boolean(),
}).refine(value => !value.attempted || value.draft !== null)
export type ResearchFormDraftCheckpoint = z.infer<typeof researchFormDraftCheckpointSchema>

/** Compare validated values, not incidental object insertion order. */
export function sameResearchDraft(left: unknown, right: unknown): boolean {
  const schema = z.union([researchRecoveryDraftSchema, researchDraftSchema, researchFormRecoveryDraftSchema])
  const a = schema.safeParse(left), b = schema.safeParse(right)
  return a.success && b.success && JSON.stringify(a.data) === JSON.stringify(b.data)
}
