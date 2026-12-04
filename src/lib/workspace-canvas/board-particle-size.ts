import type { WorkspaceToolId as WorkspaceCardId } from "@/features/workspace-particles"

export const BOARD_PARTICLE_SIZE_NAMES = { sm: "small", md: "medium", lg: "large" } as const
type WorkspaceCardSize = keyof typeof BOARD_PARTICLE_SIZE_NAMES

export const BOARD_ALLOWED_SIZES = {
  "organization-overview": ["md", "lg"],
  "atlas": ["sm", "md"],
  "roadmap": ["sm", "md", "lg"],
  "deck": ["md", "lg"],
  "programs": ["md", "lg"],
  "accelerator": ["sm", "md", "lg"],
  "brand-kit": ["sm", "md"],
  "economic-engine": ["sm", "md"],
  "calendar": ["sm", "md"],
  "communications": ["md", "lg"],
  "fiscal-sponsorship": ["sm", "md"],
} as const satisfies Record<WorkspaceCardId, readonly WorkspaceCardSize[]>

export type CardDimensions = {
  width: number
  height: number
}

const AUTO_HEIGHT_CARD_IDS = new Set<WorkspaceCardId>([
  "accelerator",
  "fiscal-sponsorship",
  "organization-overview",
  "programs",
  "roadmap",
  "deck",
  "calendar",
  "communications",
])

export const CARD_DIMENSIONS: Record<WorkspaceCardSize, CardDimensions> = {
  sm: { width: 320, height: 300 },
  md: { width: 440, height: 400 },
  lg: { width: 560, height: 500 },
}

const FISCAL_SPONSORSHIP_ACTIVITY_CARD_DIMENSIONS = {
  width: 440,
  height: 456,
} satisfies CardDimensions

export const CARD_DIMENSION_OVERRIDES: Partial<
  Record<
    WorkspaceCardId,
    Partial<Record<WorkspaceCardSize, Partial<CardDimensions>>>
  >
> = {
  "organization-overview": {
    md: { width: 552, height: 452 },
  },
  programs: {
    md: { height: 620 },
    lg: { width: 560, height: 700 },
  },
  accelerator: {
    sm: { width: 520, height: 252 },
    md: { width: 640, height: 520 },
    lg: { width: 1180, height: 720 },
  },
  roadmap: {
    sm: { height: 560 },
    md: { height: 600 },
    lg: { height: 680 },
  },
  "brand-kit": {
    sm: { height: 360 },
    md: { height: 396 },
  },
  "economic-engine": {
    md: { height: 216 },
  },
  calendar: {
    sm: { height: 432 },
    md: { height: 500 },
  },
  communications: {
    sm: { width: 440, height: 456 },
    md: { width: 560, height: 620 },
    lg: { width: 640, height: 720 },
  },
  deck: {
    md: { width: 552, height: 708 },
    lg: { width: 560, height: 780 },
  },
  atlas: {
    sm: { width: 400, height: 372 },
    md: { width: 520, height: 428 },
  },
  "fiscal-sponsorship": {
    sm: FISCAL_SPONSORSHIP_ACTIVITY_CARD_DIMENSIONS,
    md: FISCAL_SPONSORSHIP_ACTIVITY_CARD_DIMENSIONS,
  },
}

export const DEFAULT_CARD_SIZES: Record<WorkspaceCardId, WorkspaceCardSize> = {
  "organization-overview": "md",
  programs: "md",
  accelerator: "sm",
  roadmap: "sm",
  "brand-kit": "sm",
  "economic-engine": "md",
  calendar: "sm",
  communications: "md",
  deck: "md",
  atlas: "md",
  "fiscal-sponsorship": "sm",
}

export function resolveCardDimensions(
  size: WorkspaceCardSize,
  cardId?: WorkspaceCardId
): CardDimensions {
  const base = CARD_DIMENSIONS[size]
  if (!cardId) return base

  const override = CARD_DIMENSION_OVERRIDES[cardId]?.[size]
  if (!override) return base

  return {
    width: override.width ?? base.width,
    height: override.height ?? base.height,
  }
}

export function isWorkspaceCardAutoHeight(cardId?: WorkspaceCardId) {
  return cardId ? AUTO_HEIGHT_CARD_IDS.has(cardId) : false
}

/** Automatic-height tools can be culled before React Flow measures their content. */
export function estimatedBoardParticleHeight(cardId: unknown, size: unknown) {
  if (typeof cardId !== "string" || !Object.hasOwn(DEFAULT_CARD_SIZES, cardId) ||
      typeof size !== "string" || !Object.hasOwn(BOARD_PARTICLE_SIZE_NAMES, size)) return undefined
  return resolveCardDimensions(size as WorkspaceCardSize, cardId as WorkspaceCardId).height
}
