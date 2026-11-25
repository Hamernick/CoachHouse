import { z } from "zod"

export const managedPlanFormConfigSchema = z.strictObject({
  kind: z.literal("plan_form"),
  title: z.string().trim().min(1).max(40),
  question: z.string().trim().min(1).max(100),
  options: z.array(z.string().trim().min(1).max(60)).min(2).max(6)
    .refine(options => new Set(options.map(value => value.toLowerCase())).size === options.length, "Choose distinct responses."),
})
export type ManagedPlanFormConfig = z.infer<typeof managedPlanFormConfigSchema>

export function parseManagedPlanFormPreview(summary: string): ManagedPlanFormConfig | null {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try {
    const parsed = managedPlanFormConfigSchema.safeParse(JSON.parse(summary))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

// A targeted follow-up proposes one field change on the preceding saved form.
export function isManagedFormQuestionEdit(prompt: string) {
  return /^\s*(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:change|revise|rewrite|update|replace|reword)\s+(?:only\s+|just\s+)?(?:(?:the|this|that|its)\s+)?(?:form[’\x27]s\s+)?question\b/i.test(prompt)
}
