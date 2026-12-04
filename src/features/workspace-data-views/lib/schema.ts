import { z } from "zod"
import { withinDataViewSizeLimit } from "@/lib/data-view-size-limit"
import { googleSheetRangeSchema } from "@/features/google-drive/client"
import { responseViewSourceSchema, responseViewPayloadSchema, responseViewEditCommandSchema, responseViewDirectoryCommandSchema } from "./response-source"

const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)
export const dataColumnSchema = z.strictObject({
  key, label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "number", "boolean", "date", "select"]),
  options: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  writable: z.boolean().default(true),
  queryable: z.boolean().optional(),
}).refine(column => column.type !== "select" || column.options.length > 0, "Selection columns need options.")
export const nativeTableColumnLimit = 26
export const dataColumnsSchema = z.array(dataColumnSchema).min(1).max(nativeTableColumnLimit)
  .refine(columns => new Set(columns.map(column => column.key)).size === columns.length, "Column keys must be unique.")
export const dataCellSchema = z.union([z.string().max(10000), z.number().finite(), z.boolean(), z.null()])
export const dataRowValuesSchema = z.record(key, dataCellSchema)
export const dataViewConfigSchema = z.strictObject({
  columns: z.array(key).min(1).max(nativeTableColumnLimit),
  filter: z.strictObject({ column: key, value: z.string().max(120) }).nullable(),
  sort: z.strictObject({ column: key, direction: z.enum(["asc", "desc"]) }),
})
const target = { organizationId: z.uuid(), viewId: z.uuid() }
const mutation = { ...target, requestId: z.uuid() }
const worksheetCsvTarget = { ...mutation,
    canvasId: z.union([z.literal("default"), z.uuid()]), destinationTableId: z.uuid(),
    viewRevision: z.int().positive(), accessRevision: z.int().nonnegative(), audienceConfirmed: z.literal(true),
    filename: z.string().min(1).max(255).regex(/\.csv$/i), csv: z.string().min(1).max(1_000_000),
    mapping: z.array(z.strictObject({ sourceKey: key, destinationKey: key.nullable() })).min(1).max(nativeTableColumnLimit),
}
const canvasContext = z.string().min(1).max(128).optional()
const nativeDirectoryId = z.uuid().toLowerCase()
export const nativeTableViewDirectoryCommandSchema = z.strictObject({
  action: z.literal("native_table_views"), canvasId: z.union([z.literal("default"), z.uuid()]).optional(),
  organizationId: nativeDirectoryId,
  cursor: nativeDirectoryId.nullable().default(null),
})
export const nativeTableViewDirectorySchema = z.strictObject({
  organizationId: nativeDirectoryId,
  actorId: nativeDirectoryId,
  views: z.array(z.strictObject({
    viewId: nativeDirectoryId,
    tableId: nativeDirectoryId,
    name: z.string().min(1).max(100),
    tableName: z.string().min(1).max(100),
    viewRevision: z.int().positive().max(2_147_483_647),
    source: z.literal("table"),
  })).max(50),
  nextCursor: nativeDirectoryId.nullable(),
}).refine(page => page.views.every((view, index) => index === 0 || page.views[index - 1].viewId < view.viewId),
  "Saved views must have unique identities in stable order.")
  .refine(page => page.nextCursor === null || (page.views.length === 50 && page.nextCursor === page.views.at(-1)?.viewId),
    "A continuation cursor must identify the last view of a full page.")
export type NativeTableViewDirectory = z.infer<typeof nativeTableViewDirectorySchema>
export const dataViewCommandSchema = z.discriminatedUnion("action", [
  responseViewEditCommandSchema, responseViewDirectoryCommandSchema, nativeTableViewDirectoryCommandSchema,
  z.strictObject({ ...target, action: z.literal("workbook_tabs"), canvasId: canvasContext }),
  z.strictObject({ ...worksheetCsvTarget, action: z.literal("workbook_append_rows") }),
  z.strictObject({ ...worksheetCsvTarget, action: z.literal("workbook_merge_preview"), mergeKey: key }),
  z.strictObject({ ...worksheetCsvTarget, action: z.literal("workbook_merge_rows"), mergeKey: key,
    previewToken: z.string().regex(/^[0-9a-f]{64}$/), decisions: z.array(z.discriminatedUnion("action", [
      z.strictObject({ sourceRecord: z.int().min(1).max(500), action: z.literal("skip") }),
      z.strictObject({ sourceRecord: z.int().min(1).max(500), action: z.literal("insert") }),
      z.strictObject({ sourceRecord: z.int().min(1).max(500), action: z.literal("update"), rowId: z.uuid(),
        rowRevision: z.int().positive(), columns: z.array(key).min(1).max(nativeTableColumnLimit) }),
    ])).min(1).max(500) }),
  z.strictObject({ ...mutation, action: z.literal("workbook_new_sheet"),
    canvasId: z.union([z.literal("default"), z.uuid()]), destinationTableId: z.uuid(), newViewId: z.uuid(),
    accessRevision: z.int().nonnegative(), audienceConfirmed: z.literal(true),
    name: z.string().trim().min(1).max(100), filename: z.string().min(1).max(255).regex(/\.csv$/i),
    csv: z.string().min(1).max(1_000_000),
  }),
  z.strictObject({ ...mutation, action: z.literal("import_workbook"), name: z.string().trim().min(1).max(100),
    filename: z.string().min(1).max(255), audienceConfirmed: z.literal(true), sheets: z.array(z.strictObject({
      name: z.string().min(1).max(100), columns: dataColumnsSchema, rows: z.array(dataRowValuesSchema).max(500),
    })).min(1).max(16) }),
  z.strictObject({ ...target, action: z.literal("read"), budgetGrid: z.literal(true).optional(), canvasId: canvasContext, page: z.number().int().min(0).max(400).default(0), sourceRevision: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
  z.strictObject({ ...target, action: z.literal("sources"), canvasId: canvasContext }),
  z.strictObject({ ...mutation, action: z.literal("create_view"), canvasId: canvasContext, name: z.string().trim().min(1).max(100),
    source: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("projects") }),
      responseViewSourceSchema,
      z.strictObject({ kind: z.literal("sheets"), range: googleSheetRangeSchema }),
      z.strictObject({ kind: z.literal("table"), tableId: z.uuid() }),
      z.strictObject({ kind: z.literal("new_table"), columns: dataColumnsSchema, rows: z.array(dataRowValuesSchema).max(500),
        provenance: z.strictObject({ kind: z.enum(["new", "csv_copy"]), filename: z.string().max(255).nullable(), rowCount: z.number().int().min(0).max(500) }),
        audienceConfirmed: z.literal(true),
      }),
    ]),
  }),
  z.strictObject({ ...mutation, action: z.literal("save_view"), canvasId: canvasContext, revision: z.number().int().positive(), config: dataViewConfigSchema }),
  z.strictObject({ ...mutation, action: z.literal("edit_cell"), canvasId: canvasContext, rowId: z.uuid(), revision: z.string().min(1).max(80), column: key, value: dataCellSchema }),
  z.strictObject({ ...mutation, action: z.literal("write_budget_grid"), canvasId: canvasContext,
    revision: z.int().positive(), mode: z.enum(["cell", "header"]), row: z.int().min(1).max(500).nullable(),
    columnIndex: z.int().min(1).max(12), rowId: z.uuid().nullable(), rowRevision: z.string().max(80).nullable(),
    type: z.enum(["text", "number"]), value: z.union([z.string().max(4000), z.number().finite(), z.null()]),
  }),
  z.strictObject({ ...mutation, action: z.literal("edit_table_column"), canvasId: canvasContext, revision: z.int().positive().max(2_147_483_647),
    column: key, label: z.string().trim().min(1).max(80), type: z.enum(["text", "number"]), mode: z.enum(["add", "rename"]),
  }),
  z.strictObject({ ...mutation, action: z.literal("add_row"), canvasId: canvasContext, values: dataRowValuesSchema }),
]).refine(withinDataViewSizeLimit, "This request exceeds 1 MB. Split the import into a smaller file.")
export const dataViewPageSchema = z.strictObject({
  view: z.strictObject({ id: z.uuid(), name: z.string(), revision: z.number().int().positive(), source: z.enum(["projects", "table", "responses", "sheets"]), tableId: z.uuid().nullable(), config: dataViewConfigSchema }).nullable(),
  columns: z.array(dataColumnSchema),
  rows: z.array(z.strictObject({ id: z.uuid(), revision: z.string(), gridPosition: z.int().min(1).max(500).optional(), values: dataRowValuesSchema })).max(25),
  gridExtent: z.int().min(0).max(500).optional(), total: z.number().int().nonnegative(), page: z.number().int().nonnegative(), canEdit: z.boolean(),
  provenance: z.record(z.string(), z.unknown()).nullable(),
  responseSource: responseViewPayloadSchema.optional(),
  sheetSource: z.strictObject({ title: z.string(), sheetTitle: z.string(), email: z.string(), url: z.url(), range: googleSheetRangeSchema, revision: z.string() }).optional(),
})
export type DataColumn = z.infer<typeof dataColumnSchema>
export type DataViewCommand = z.infer<typeof dataViewCommandSchema>
export type DataViewPage = z.infer<typeof dataViewPageSchema>
export type DataViewConfig = z.infer<typeof dataViewConfigSchema>
export type DataRowValues = z.infer<typeof dataRowValuesSchema>
export type DataViewResult = { ok: true; data: unknown } | { ok: false; code: "invalid" | "conflict" | "denied" | "unavailable"; error: string; reason?: "field_audience_mapping_required" }
