import { z } from "zod"

export const managedBudgetTableSchema = z.strictObject({
  kind: z.literal("budget_table"),
  title: z.string().trim().min(1).max(90),
  rows: z.array(z.strictObject({
    category: z.string().trim().min(1).max(48),
    amount: z.string().trim().regex(/^-?(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,2})?$/),
  })).min(1).max(8),
})
export type ManagedBudgetTable = z.infer<typeof managedBudgetTableSchema>

export function parseManagedBudgetTable(summary: string): ManagedBudgetTable | null {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try {
    const parsed = managedBudgetTableSchema.safeParse(JSON.parse(summary))
    return parsed.success ? parsed.data : null
  } catch { return null }
}
