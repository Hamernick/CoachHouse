import { z } from "zod"

const officialNotice = z
  .strictObject({
    externalId: z.string().regex(/^\d{1,12}$/),
    title: z.string().trim().min(1).max(1000),
    status: z.enum(["posted", "forecasted"]),
    deadlineDate: z.iso.date().nullable(),
    deadlineDescription: z.string().trim().min(1).max(5000).optional(),
    sourceRevision: z.string().min(1).max(200),
    fields: z.strictObject({
      title: z.string().min(1).max(300),
      status: z.string().min(1).max(300),
      deadlineDate: z.string().min(1).max(300).optional(),
      deadlineDescription: z.string().min(1).max(300).optional(),
    }),
  })
  .refine(
    (notice) =>
      Boolean(notice.fields.deadlineDate) === Boolean(notice.deadlineDate) &&
      Boolean(notice.fields.deadlineDescription) === Boolean(notice.deadlineDescription)
  )
export const publicGrantsEvidenceSchema = z
  .strictObject({
    version: z.literal(1),
    provider: z.literal("grants_gov"),
    observedAt: z.iso.datetime(),
    notices: z.array(officialNotice).min(1).max(2),
  })
  .refine(
    (evidence) =>
      new Set(evidence.notices.map((n) => n.externalId)).size ===
      evidence.notices.length
  )
export type PublicGrantsEvidence = z.infer<typeof publicGrantsEvidenceSchema>
export function publicGrantDeadline(notice: PublicGrantsEvidence["notices"][number]) {
  const details = notice.deadlineDescription?.replace(/\s+/g, " ").trim()
  if (details) {
    const qualifier = details.length <= 72 ? details : "See the notice for submission timing."
    return notice.deadlineDate ? `${qualifier} (listed date ${notice.deadlineDate})` : qualifier
  }
  return notice.deadlineDate ? `Deadline ${notice.deadlineDate}` : "No fixed deadline date in the checked notice"
}
export const publicGrantReceiptSchema = z.strictObject({
  callId: z.string().trim().min(1).max(200),
  evidence: publicGrantsEvidenceSchema,
})
export type PublicGrantReceipt = z.infer<typeof publicGrantReceiptSchema>
export function officialGrantUrl(externalId: string) {
  return `https://www.grants.gov/search-results-detail/${externalId}`
}
