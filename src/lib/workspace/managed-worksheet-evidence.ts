import { z } from "zod"
import { managedWorksheetSelectionSchema } from "./managed-worksheet-selection"

const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)
const cell = z.union([z.string().max(10_000), z.number().finite(), z.boolean(), z.null()])
const columns = managedWorksheetSelectionSchema.shape.columns
const rowAddress = z.strictObject({ rowId:z.uuid(), rowRevision:z.string().regex(/^[1-9][0-9]{0,9}$/) })
const binding = z.strictObject({
  version:z.literal(1), actorId:z.uuid(), organizationId:z.uuid(), canvasId:z.union([z.literal("default"),z.uuid()]),
  selection:managedWorksheetSelectionSchema,
})

export const managedWorksheetQuerySchema = z.strictObject({
  columns, equals:z.array(z.strictObject({column:key,value:cell})).min(1).max(8),
})
export type ManagedWorksheetQuery = z.infer<typeof managedWorksheetQuerySchema>

export const managedWorksheetCitationSchema = binding.extend({...rowAddress.shape,columns})
  .refine(citation=>citation.columns.every(key=>citation.selection.columns.includes(key)))
export type ManagedWorksheetCitation = z.infer<typeof managedWorksheetCitationSchema>

// Persist the query and stable row addresses. Projected cell values are fetched
// again through current worksheet authorization before each read of history.
export const managedWorksheetEvidenceSchema = binding.extend({
  query:managedWorksheetQuerySchema, searchedRows:z.int().min(0).max(500), rows:z.array(rowAddress).max(500),
}).refine(evidence=>evidence.rows.length<=evidence.searchedRows
  && new Set(evidence.rows.map(row=>row.rowId)).size===evidence.rows.length
  && evidence.query.columns.every(key=>evidence.selection.columns.includes(key))
  && evidence.query.equals.every(rule=>evidence.selection.columns.includes(rule.column)))
export type ManagedWorksheetEvidence = z.infer<typeof managedWorksheetEvidenceSchema>
