import "server-only"

import { priceAiUsage, type AiRateCard } from "@/features/ai-credits"

export const legacyResponsesModel = "gpt-5-mini-2025-08-07"
export const successorResponsesModel = "gpt-5.4-mini-2026-03-17"

function profile(tariff: AiRateCard) {
  const maxInputTokens = 272_000
  const maxOutputTokens = 2_048
  // Both text-only Standard profiles have no cache-write fee. Price the entire
  // published input ceiling at the uncached rate, including provider framing.
  const exposure = priceAiUsage({ input: maxInputTokens, cachedInput: 0, output: maxOutputTokens }, tariff)
  return Object.freeze({
    id: tariff.version, model: tariff.model, serviceTier: "default" as const,
    maxInputTokens, maxOutputTokens, maximumProviderExposureMicrodollars: exposure.microdollars,
    maxCredits: exposure.credits, tariff: Object.freeze(tariff),
  })
}

export const boundedResponsesProfile = profile({
  version: "responses-plain-gpt5mini-v1", model: legacyResponsesModel,
  inputMicrodollarsPerMillion: 250_000, cachedMicrodollarsPerMillion: 25_000,
  outputMicrodollarsPerMillion: 2_000_000, microdollarsPerCredit: 5_000,
})

export const successorResponsesProfile = profile({
  version: "responses-plain-gpt54mini-v1", model: successorResponsesModel,
  inputMicrodollarsPerMillion: 750_000, cachedMicrodollarsPerMillion: 75_000,
  outputMicrodollarsPerMillion: 4_500_000, microdollarsPerCredit: 5_000,
})

export function selectBoundedResponsesProfile(id: string | undefined) {
  if (id === undefined || id === boundedResponsesProfile.id) return boundedResponsesProfile
  return id === successorResponsesProfile.id ? successorResponsesProfile : null
}
