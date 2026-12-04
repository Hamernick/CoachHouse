import { z } from "zod"
import { communicationDocument } from "./managed-communication-draft"

export const managedDocumentDraftSchema = z.strictObject({
  kind: z.literal("document_draft"),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(1200),
})
export const managedAuthoringDraftSchema = managedDocumentDraftSchema.extend({
  kind: z.enum(["document_draft", "presentation_draft"]),
})
export type ManagedDocumentDraft = z.infer<typeof managedAuthoringDraftSchema> | NonNullable<ReturnType<typeof communicationDocument>>

export function parseManagedDocumentDraft(summary: string): ManagedDocumentDraft | null {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try {
    const value: unknown = JSON.parse(summary)
    const parsed = managedAuthoringDraftSchema.safeParse(value)
    return parsed.success ? parsed.data : communicationDocument(value)
  } catch { return null }
}
