import { z } from "zod"
import { formPlacementLayoutSchema, formSourceRevisionSchema } from "@/features/organization-forms"

export const planFormScopeSchema = z.strictObject({ organizationId: z.uuid(), canvasId: z.uuid().nullable() })
export const planFormStepSchema = z.strictObject({ objectiveId: z.uuid(), planId: z.uuid(), stepId: z.uuid() })
export const planFormRouteSchema = z.strictObject({
  answer: z.string().trim().min(1).max(60), outcome: z.string().min(1).max(48), nextStepId: z.uuid(),
})
const address = planFormScopeSchema.extend(planFormStepSchema.shape).extend({ placementId: z.uuid(), formId: z.uuid() })
export const planFormReadSchema = address.extend({ action: z.literal("read") })
export const planFormAnswerSchema = address.extend({ action: z.literal("answer"), revision: z.int().nonnegative(), operationId: z.uuid(),
  expectedSourceRevision: formSourceRevisionSchema, answer: z.string().min(1).max(60) })
export const planFormBindingSchema = address.extend({ action: z.literal("bind"), expectedSourceRevision: formSourceRevisionSchema, operationId: z.uuid(),
  layout: formPlacementLayoutSchema, routes: z.array(planFormRouteSchema).min(2).max(6) })
export const planFormExecutionSchema = z.strictObject({ placementId: z.uuid(), formId: z.uuid(), answer: z.string().nullable(),
  nextStepId: z.uuid().nullable(), outcome: z.string().nullable(), sourceRevision: formSourceRevisionSchema, revision: z.int().nonnegative() })
export type PlanFormExecution = z.infer<typeof planFormExecutionSchema>
export type PlanFormAddress = Omit<z.infer<typeof planFormReadSchema>, "action">
export type PlanFormBinding = z.infer<typeof planFormBindingSchema>
