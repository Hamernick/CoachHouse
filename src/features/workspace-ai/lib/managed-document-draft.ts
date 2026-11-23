import { z } from "zod"

export const managedDocumentDraftSchema = z.strictObject({
  kind: z.literal("document_draft"),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(1200),
})
export type ManagedDocumentDraft = z.infer<typeof managedDocumentDraftSchema>

export function parseManagedDocumentDraft(summary: string): ManagedDocumentDraft | null {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try {
    const parsed = managedDocumentDraftSchema.safeParse(JSON.parse(summary))
    return parsed.success ? parsed.data : null
  } catch { return null }
}
