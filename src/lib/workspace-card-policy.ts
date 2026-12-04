export const WORKSPACE_DEPRECATED_CARD_IDS = [
  "brand-kit",
  "atlas",
] as const

export const WORKSPACE_TEMPORARILY_UNAVAILABLE_CARD_IDS = [
  "deck",
  "economic-engine",
  "communications",
] as const

export const WORKSPACE_REST_VISIBLE_CARD_IDS = [
  "roadmap",
  "accelerator",
  "organization-overview",
  "programs",
] as const

export const WORKSPACE_OPTIONAL_DEFAULT_HIDDEN_CARD_IDS = [
  "fiscal-sponsorship",
] as const

export function isWorkspaceTemporarilyUnavailableCardId(cardId: string) {
  return (
    WORKSPACE_TEMPORARILY_UNAVAILABLE_CARD_IDS as readonly string[]
  ).includes(cardId)
}

export function isWorkspaceRestVisibleCardId(cardId: string) {
  return (WORKSPACE_REST_VISIBLE_CARD_IDS as readonly string[]).includes(cardId)
}

export function isRemovedWorkspaceCard(cardId: string) {
  return resolveWorkspaceAlwaysHiddenCardIds().some(id => id === cardId)
}

export function resolveWorkspaceAlwaysHiddenCardIds() {
  return ["brand-kit", "economic-engine", "atlas", "accelerator", "roadmap", "calendar", "communications"] as const
}

export function resolveWorkspaceDefaultHiddenCardIds() {
  return [
    ...WORKSPACE_DEPRECATED_CARD_IDS,
    ...WORKSPACE_TEMPORARILY_UNAVAILABLE_CARD_IDS,
    ...WORKSPACE_OPTIONAL_DEFAULT_HIDDEN_CARD_IDS,
  ] as const
}
