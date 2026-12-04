import { z } from "zod"

const fundingReference = z.strictObject({
  id: z.uuid(),
  externalId: z.string().regex(/^\d{1,12}$/),
  updatedAt: z.iso.datetime({ offset: true }),
})

const fundingReply = z.strictObject({
  kind: z.literal("funding_reply"),
  resourceId: z.uuid().nullable(),
  references: z.array(fundingReference).max(2),
  text: z.string().trim().min(1).max(1100),
  workAdded: z.literal(true).optional(),
  publicNotices: z.literal(true).optional(),
})

export type ManagedFundingReply = z.infer<typeof fundingReply>

export function parseManagedFundingReply(summary: string) {
  if (summary.length > 1500 || !summary.trimStart().startsWith("{")) return null
  try { return fundingReply.parse(JSON.parse(summary)) } catch { return null }
}

export function createManagedFundingReply(reply: Omit<ManagedFundingReply, "kind">) {
  const value = JSON.stringify(fundingReply.parse({ kind: "funding_reply", ...reply }))
  if (value.length > 1500) throw new Error("Funding reply exceeds its limit.")
  return value
}
