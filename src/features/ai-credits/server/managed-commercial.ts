import "server-only"
import { z } from "zod"

const amount = z.number().int().positive().max(2_147_483_647)
const profileSchema = z.strictObject({
  configurationHash: z.string().regex(/^[0-9a-f]{64}$/),
  boundEvidence: z.string().trim().min(1).max(200),
  maximumProviderExposureMicrodollars: amount,
  sessionSpendLimitCents: amount,
  tariff: z.strictObject({
    version: z.string().trim().min(1).max(80), model: z.literal("gpt-6.1-sol"),
    inputMicrodollarsPerMillion: amount, cachedMicrodollarsPerMillion: z.number().int().nonnegative(),
    outputMicrodollarsPerMillion: amount, microdollarsPerCredit: amount,
  }),
})

/** A release can quote only a qualified, exactly pinned deployment. The locked
 * database policy must independently match and no production profile is seeded. */
export function managedCommercialQuote(configurationHash: string) {
  const raw = process.env.WORKSPACE_AI_MANAGED_COMMERCIAL_PROFILE
  if (!raw) return null
  try {
    const profile = profileSchema.parse(JSON.parse(raw))
    if (profile.configurationHash !== configurationHash || profile.sessionSpendLimitCents * 10_000 > profile.maximumProviderExposureMicrodollars)
      return null
    const maxCredits = Math.ceil(profile.maximumProviderExposureMicrodollars / profile.tariff.microdollarsPerCredit)
    if (maxCredits > 125) return null
    return {
      ...profile,
      memberBillingEnabled: true as const,
      maxCredits,
    }
  } catch { return null }
}
