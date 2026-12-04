import { z } from "zod"

/** Selected once by the caller. Tool arguments cannot replace the source or
 * increase the selected fields. Organization, canvas and actor come from auth. */
export const managedWorksheetSelectionSchema = z.strictObject({
  workbookId: z.uuid(), viewId: z.uuid(), tableId: z.uuid(),
  viewRevision: z.int().positive(),
  columns: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).min(1).max(26)
    .refine(keys => new Set(keys).size === keys.length, "Select distinct worksheet columns."),
})
export type ManagedWorksheetSelection = z.infer<typeof managedWorksheetSelectionSchema>
