import "server-only"
import { z } from "zod"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { tableAnalysisSnapshotSchema, type TableAnalysisSnapshot } from "../lib/table-analysis"
import { dataColumnSchema } from "../lib/schema"

const columnKey = dataColumnSchema.shape.key
const scopeSchema = z.strictObject({
  organizationId: z.uuid(), canvasId: z.union([z.literal("default"), z.uuid()]),
  workbookId: z.uuid(), viewId: z.uuid(), tableId: z.uuid(),
})
const columnsSchema = z.array(columnKey).min(1).max(26)
  .refine(keys => new Set(keys).size === keys.length)
const citationSchema = scopeSchema.extend({
  viewRevision: z.int().positive(), rowId: z.uuid(), rowRevision: z.string().min(1).max(80), columns: columnsSchema,
})
const unavailable = { ok: false as const, code: "unavailable" as const }
const changed = { ok: false as const, code: "changed" as const }
const invalid = { ok: false as const, code: "invalid" as const }

export async function loadWorksheetSelection(scope: z.infer<typeof scopeSchema>, expectedActor?: string) {
  try {
    const client = await createSupabaseServerClient()
    const auth = await client.auth.getUser()
    if (auth.error || !auth.data.user || (expectedActor !== undefined && auth.data.user.id !== expectedActor)) return unavailable
    const result = await client.rpc("read_native_worksheet_selection", {
      p_org: scope.organizationId, p_canvas: scope.canvasId, p_book: scope.workbookId, p_view: scope.viewId, p_table: scope.tableId,
    }).abortSignal(AbortSignal.timeout(10000))
    if (result.error) return ["40001", "55P03"].includes(result.error.code) ? changed : unavailable
    const snapshot = tableAnalysisSnapshotSchema.safeParse(result.data)
    if (!snapshot.success || snapshot.data.view.id !== scope.viewId || snapshot.data.view.tableId !== scope.tableId) return unavailable
    return { ok: true as const, snapshot: snapshot.data }
  } catch {
    return unavailable
  }
}

function selectedColumns(snapshot: TableAnalysisSnapshot, keys: string[]) {
  return keys.map(key => snapshot.columns.find(column => column.key === key && snapshot.view.config.columns.includes(key)))
}

export async function readWorksheetCitation(input: unknown, actorId: string) {
  const parsed = citationSchema.safeParse(input)
  if (!parsed.success || !z.uuid().safeParse(actorId).success) return invalid
  const { viewRevision, rowId, rowRevision, columns, ...address } = parsed.data
  const source = await loadWorksheetSelection(address, actorId)
  if (!source.ok) return source
  if (source.snapshot.view.revision !== viewRevision) return changed
  if (selectedColumns(source.snapshot, columns).some(field => !field || field.queryable === false)) return unavailable
  const row = source.snapshot.rows.find(row => row.id === rowId)
  if (!row) return unavailable
  if (row.revision !== rowRevision) return changed
  return { ok: true as const, values: Object.fromEntries(columns.map(key => [key, row.values[key] ?? null])) }
}
