import { z } from "zod"
export const knowledgeAvailabilitySchema = z.enum(["available", "metadata_only", "truncated", "changed", "unavailable", "unsupported_format", "exhausted_budget", "empty"])
export type KnowledgeAvailability = z.infer<typeof knowledgeAvailabilitySchema>
export const knowledgeRecoverySchema = z.enum(["none", "read_detail", "retry_read", "restart_research", "choose_source", "narrow_source"])

// The ordinary reader retains 20,000 characters for formats without normalized
// text ranges. This byte limit ensures even a full ASCII CSV fits that reader.
export const ordinaryFileTextLimit = 20000
export const isSearchableCsv = (file?: { format: string; size: number }) =>
  file?.format === "csv" && file.size > 0 && file.size <= ordinaryFileTextLimit

export const isAcceptedPlanSource = (id: string) => /^particle:[^:\s]+:plan:[^:\s]+$/.test(id)

/** Only sources accepted by their canonical actor-scoped readers may be registered.
 * The existing hosted qualification covers native documents exclusively. */
export function retrievalSourceKind(id: string, nativeDocumentsOnly: boolean) {
  if (typeof id !== "string" || id.length > 200) return undefined
  if (/^document:[^:\s]+$/.test(id)) return "document"
  if (nativeDocumentsOnly) return undefined
  if (/^file:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return "document"
  if (isAcceptedPlanSource(id)) return "particle"
  return undefined
}
