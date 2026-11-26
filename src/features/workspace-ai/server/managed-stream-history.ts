import "server-only"
import { z } from "zod"
import { readAiRun } from "@/features/ai-credits/accounting"
import type { ManagedChatIdentity } from "@/features/ai-credits/accounting"
import { parseManagedBudgetTable } from "../lib/managed-budget-table"
import { parseManagedBudgetTableRevision, type ManagedBudgetVersion } from "../lib/managed-budget-table-revision"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { parseUploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"
import { hasAttachedText } from "./managed-chat-stream-text"

const past = z.object({
  id: z.uuid(), prompt: z.string().min(1).max(2000), status: z.string().optional(), proposal: z.string().nullable().optional(),
  target: z.object({ mode: z.literal("new_objective"), runtime: z.literal("managed_chat"), userId: z.uuid(), organizationId: z.uuid(),
    canvasId: z.uuid().nullable(), conversation: z.object({ id: z.uuid(), parentId: z.uuid().nullable(), turn: z.int().positive() }) }),
})

async function readHistory(identity: ManagedChatIdentity, canvasId: string | null) {
  let next = identity.parentRunId
  const records: z.infer<typeof past>[] = []
  try {
    for (let turn = identity.turn - 1; turn > 0 && turn < 12; --turn) {
      if (!next) return null
      const raw = past.parse(await readAiRun(next, identity.organizationId, identity.actorId))
      const link = raw.target.conversation
      if (raw.id !== next || raw.target.organizationId !== identity.organizationId || raw.target.userId !== identity.actorId ||
          raw.target.canvasId !== canvasId || link.id !== identity.conversationId || link.turn !== turn || hasAttachedText(raw.prompt)) return null
      records.push(raw)
      if (turn === 1) return raw.id === identity.conversationId && link.parentId === null ? records.reverse() : null
      next = link.parentId
    }
  } catch { return null }
  return null
}

export async function managedHistoryWithoutAttachments(identity: ManagedChatIdentity, canvasId: string | null) {
  return (await readHistory(identity, canvasId)) !== null
}

const standaloneReply = z.object({
  runId: z.uuid(), responseKind: z.enum(["answer", "clarify"]), summary: z.string().min(1).max(1500), sources: z.array(z.never()).length(0),
  dependencies: z.strictObject({ version: z.literal(1), contextFingerprint: z.string().regex(/^[a-f0-9]{64}$/), records: z.array(z.never()).length(0) }),
  target: z.object({ mode: z.literal("new_objective"), organizationId: z.uuid(), canvasId: z.uuid().nullable() }),
})

/** A native table can be shared with the organization. Validate all durable
 * ancestor receipts before binding output to an editable, placeable component. */
export async function readManagedBudgetHistory(identity: ManagedChatIdentity, canvasId: string | null): Promise<ManagedBudgetVersion[] | null> {
  const records = await readHistory(identity, canvasId)
  if (!records) return null
  const versions = new Map<string, ManagedBudgetVersion>()
  for (const record of records) {
    if (record.status !== "succeeded" || !record.proposal) return null
    let stored: unknown
    try { stored = JSON.parse(record.proposal) } catch { return null }
    const result = standaloneReply.safeParse(stored)
    if (!result.success) return null
    const { summary, runId, target } = result.data
    if (runId !== record.id || target.organizationId !== identity.organizationId || target.canvasId !== canvasId ||
        parseManagedFundingReply(summary) || parseUploadedCsvBudgetReply(summary)) return null
    const table = parseManagedBudgetTable(summary)
    if (table) versions.set(runId, { runId, sourceRunId: runId, table })
    const revision = parseManagedBudgetTableRevision(summary)
    if (revision) {
      if (versions.get(revision.sourceRunId)?.runId !== revision.previousRunId) return null
      versions.set(revision.sourceRunId, { runId, sourceRunId: revision.sourceRunId, table: revision.table })
    }
  }
  return Array.from(versions.values())
}
