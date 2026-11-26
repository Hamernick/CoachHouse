import { z } from "zod"
import { managedBudgetTableSchema } from "./managed-budget-table"

// Only the application binds a proposed table to an existing reply.
const revision = z.strictObject({
  kind: z.literal("budget_table_revision"),
  sourceRunId: z.uuid(),
  previousRunId: z.uuid(),
  table: managedBudgetTableSchema,
})
export type ManagedBudgetTableRevision = z.infer<typeof revision>
export type ManagedBudgetVersion = Pick<ManagedBudgetTableRevision, "sourceRunId" | "table"> & { runId: string }

export function parseManagedBudgetTableRevision(summary: string): ManagedBudgetTableRevision | null {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try {
    const parsed = revision.safeParse(JSON.parse(summary))
    return parsed.success ? parsed.data : null
  } catch { return null }
}

// The provider never assigns revision identity, even in a plain-text or
// nested message envelope. Detect the reserved discriminator independently
// of validity so malformed IDs cannot masquerade as application receipts.
export function modelBudgetRevisionEnvelope(value: string): boolean {
  if (!value.trimStart().startsWith("{")) return false
  try {
    const raw = JSON.parse(value)
    const record = raw?.result ?? raw
    return record?.kind === "budget_table_revision" || (record?.kind === "message" && typeof record.text === "string" &&
      record.text.trimStart().startsWith("{") && JSON.parse(record.text)?.kind === "budget_table_revision")
  } catch { return false }
}
