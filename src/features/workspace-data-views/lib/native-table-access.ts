import { z } from "zod"
import { nativeTableColumnLimit } from "./schema"

const columnKey = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)
const ids = { projectId: z.uuid(), folderId: z.uuid() }
const binding = z.strictObject({ columnKey: columnKey.nullable(), ...ids })
const change = z.union([
  binding,
  z.strictObject({ columnKey: columnKey.nullable(), projectId: z.null(), folderId: z.null() }),
])
const target = { action: z.literal("native_table_access"), organizationId: z.uuid(), tableId: z.uuid() }
export const nativeTableAccessCommand = z.union([
  z.strictObject(target),
  z.strictObject({
    ...target,
    revision: z.int().nonnegative(),
    changes: z.array(change).min(1).max(nativeTableColumnLimit + 1)
      .refine(rows => new Set(rows.map(row => row.columnKey)).size === rows.length, "Choose each field once."),
  }),
])
export const nativeTableAccessSchema = z.strictObject({
  revision: z.int().nonnegative(),
  canManage: z.boolean(),
  canUseWorkspaceAccess: z.boolean(),
  bindings: z.array(binding).max(nativeTableColumnLimit + 1),
  lockedColumns: z.array(columnKey).max(nativeTableColumnLimit),
  folders: z.array(z.strictObject({ ...ids, name: z.string().min(1), projectName: z.string().min(1) })),
}).refine(data => {
  const targets = new Set(data.folders.map(row => row.projectId + "/" + row.folderId))
  return data.canManage
    ? data.bindings.every(row => targets.has(row.projectId + "/" + row.folderId))
    : !data.bindings.length && !data.lockedColumns.length && !data.folders.length
}, "Table permissions could not be verified.")
export type NativeTableAccess = z.infer<typeof nativeTableAccessSchema>
export type NativeTableAccessChange = z.infer<typeof change>
