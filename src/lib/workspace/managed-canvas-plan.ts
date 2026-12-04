import { requestsGrantCanvasPlan } from "./managed-grant-plan"
import { z } from "zod"

const title = z.string().trim().min(1).max(90)
const field = z.union([
  z.strictObject({ type: z.literal("text"), label: title, required: z.boolean() }),
  z.strictObject({ type: z.literal("single_choice"), label: title, required: z.boolean(), options: z.array(title).min(2).max(6) }),
])

export const canvasPlanBudgetRows = z.array(z.strictObject({
  category: z.string().trim().min(1).max(48),
  amount: z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/),
})).min(1).max(8)

export const managedCanvasPlanSchema = z.strictObject({
  kind: z.literal("canvas_plan"),
  title, summary: z.string().trim().min(1).max(300),
  items: z.array(z.union([
    z.strictObject({ kind: z.literal("note"), title, body: z.string().trim().min(1).max(1200) }),
    z.strictObject({ kind: z.literal("budget"), title, rows: canvasPlanBudgetRows }),
    z.strictObject({ kind: z.literal("form"), title, questions: z.array(field).min(1).max(6) }),
  ])).min(1).max(6),
})
export type ManagedCanvasPlan = z.infer<typeof managedCanvasPlanSchema>

/** An explicit request for a placeable unit. Ordinary planning advice stays conversational. */
export const requestsManagedCanvasPlan = (prompt: string) =>
  !requestsGrantCanvasPlan(prompt) && /^(?:(?:could|can|would) you\s+)?(?:please\s+)?(?:create|make|build|draft|generate|prepare)\s+(?:(?:me\s+)?(?:a|an|the|one)\s+)?(?:canvas plan\b|plan\b[\s\S]*\b(?:on|onto|to)\s+(?:(?:my|our|the|this)\s+)?canvas\b)/i.test(prompt.trim())

export function planBudgetTotal(rows: z.infer<typeof canvasPlanBudgetRows>) {
  const cents = rows.reduce((sum, row) => {
    const [dollars, fraction = ""] = row.amount.split(".")
    return sum + Number(dollars) * 100 + Number(fraction.padEnd(2, "0"))
  }, 0)
  return (cents / 100).toFixed(2)
}
