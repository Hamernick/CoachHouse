import { z } from "zod"
import type { DataViewCommand } from "@/features/workspace-data-views"
import { withinDataViewSizeLimit } from "@/lib/data-view-size-limit"
import type { ParticleCommit, ParticleResult } from "@/features/workspace-particles"
import { managedBudgetTableSchema } from "./managed-budget-table"
import { researchPlacementSchema } from "./research-placement"

const budgetColumnSchema = z.strictObject({
  key: z.string().regex(/^(?:category|amount|column_[1-9][0-9]{0,2})$/),
  label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "number"]),
})
export type BudgetDraftColumn = z.infer<typeof budgetColumnSchema>
export const defaultBudgetColumns: BudgetDraftColumn[] = [
  { key: "category", label: "Category", type: "text" },
  { key: "amount", label: "Amount (USD)", type: "number" },
]

export function validBudgetCell(value: string, type: BudgetDraftColumn["type"]) {
  if (type === "text" || !value.trim()) return value.length <= 4000
  return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim()) && Math.abs(Number(value)) <= 1e308
}

// Provider output stays tightly bounded. An authorized member can edit the
// resulting worksheet up to the same limits as a newly created native table.
export const editableBudgetDraftSchema = managedBudgetTableSchema.extend({
  columns: z.array(budgetColumnSchema).min(2).max(12).default(defaultBudgetColumns),
  rows: z.array(z.record(budgetColumnSchema.shape.key, z.string().max(4000))).min(1).max(500),
}).superRefine(({ rows, columns }, context) => {
  if (columns[0]?.key !== "category" || columns[0]?.type !== "text" ||
      columns[1]?.key !== "amount" || columns[1]?.type !== "number" ||
      new Set(columns.map(column => column.key)).size !== columns.length) {
    context.addIssue({ code: "custom", path: ["columns"], message: "Invalid budget columns." })
  }
  const byKey = new Map(columns.map(column => [column.key, column.type]))
  rows.forEach((row, index) => {
    for (const [key, value] of Object.entries(row)) {
      const type = byKey.get(key)
      if (!type || !validBudgetCell(value, type)) {
        context.addIssue({ code: "custom", path: ["rows", index, key], message: "Invalid cell." })
      }
    }
  })
})
export type EditableBudgetDraft = z.input<typeof editableBudgetDraftSchema>

const worksheetKey = z.string().regex(/^column_[1-9][0-9]?$/)
const worksheetDraftSchema = z.strictObject({
  kind: z.literal("worksheet"),
  block: z.strictObject({ start: z.int().min(0).max(1500), end: z.int().positive().max(1500) }).refine(x => x.end > x.start).optional(),
  title: z.string().trim().min(1).max(100),
  columns: z.array(z.strictObject({ key: worksheetKey, label: z.string().trim().min(1).max(80), type: z.enum(["text", "number"]) })).min(1).max(26),
  rows: z.array(z.record(worksheetKey, z.string().max(4000))).max(500),
  sourceRunIds: z.array(z.uuid()).min(1).max(50),
}).refine(draft => draft.columns.every((column, i) => column.key === "column_" + (i + 1))
  && draft.rows.every(row => Object.keys(row).every(key => draft.columns.some(column => column.key === key && validBudgetCell(row[key], column.type)))),
  "The worksheet columns changed. Reopen the draft.")
export type WorksheetDraft = z.infer<typeof worksheetDraftSchema>

export function createBudgetViewCommand(draft: z.output<typeof editableBudgetDraftSchema> | WorksheetDraft,
  organizationId: string, viewId: string, requestId: string): Extract<DataViewCommand, { action: "create_view" }> {
  return {
    action: "create_view", organizationId, viewId, requestId, name: draft.title,
    source: {
      kind: "new_table", audienceConfirmed: true,
      columns: draft.columns.map(column => ({ ...column, options: [], writable: true })),
      rows: draft.rows.map(row => Object.fromEntries(draft.columns.map(({ key, type }) => {
        const value = row[key] ?? ""
        return [key, type === "number" ? (value.trim() ? Number(value) : null) : value]
      }))),
      provenance: { kind: "new", filename: null, rowCount: draft.rows.length },
    },
  }
}

export const managedBudgetTablePlacementInputSchema = z.strictObject({
  organizationId: z.uuid().toLowerCase(),
  canvasId: z.uuid().toLowerCase().nullable(),
  runId: z.uuid().toLowerCase(),
  draft: z.union([editableBudgetDraftSchema, worksheetDraftSchema, z.strictObject({ kind: z.literal("imported_sheet") })]),
  position: researchPlacementSchema,
  positionMode: z.enum(["managed", "manual"]),
  audienceConfirmed: z.literal(true),
}).refine(input => {
  // The derived view and request IDs are also UUIDs with identical wire length.
  if (input.draft.kind === "imported_sheet") return true
  if (input.draft.kind === "worksheet" && input.draft.sourceRunIds[0] !== input.runId) return false
  const command = createBudgetViewCommand(input.draft, input.organizationId, input.runId, input.runId)
  return withinDataViewSizeLimit(input) && withinDataViewSizeLimit(command)
}, "This table exceeds 1 MB. Shorten some cell values before adding it.")
export type ManagedBudgetTablePlacementInput = z.input<typeof managedBudgetTablePlacementInputSchema>

export type ManagedBudgetTablePlacementResult =
  | { ok: true; value: ParticleCommit & { particleId: string } }
  | (Exclude<ParticleResult<ParticleCommit>, { ok: true }> & { draftEditable?: true })

export async function budgetIdentity(kind: "particle" | "view" | "create" | "place" | "attachment", organizationId: string, runId: string, blockStart?: number) {
  const bytes = new TextEncoder().encode(JSON.stringify(["chat-budget-table-v1", kind, organizationId.toLowerCase(), runId.toLowerCase(), ...(blockStart === undefined ? [] : [blockStart])]))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-")
}
