import type { AiRateCard } from "./types"

/** Trusted server configuration, never a client supplied spending permission. */
export type ManagedEvaluationPolicy = {
  configurationHash: string
  model: string
  authorizedMicrodollars: number
  /** Covers the entire session, all internal calls and cancellation overshoot. */
  maximumExposureMicrodollars: number | null
  boundEvidence: string | null
  accountQualified: boolean
  processingQualified: boolean
  deadlineAt: number
}

export type ManagedExposureSnapshot = {
  /** From the existing ledger; unknown expense remains included across periods. */
  outstandingMicrodollars: number | null
  activeEvaluations: number
  unresolvedOperations: number
  admittedAttempts: number
  cancelRequested: boolean
}

export type ManagedAdmissionDecision =
  | { allowed: true; reserveMicrodollars: number }
  | { allowed: false; reason: string }

export type ManagedTurnUsage = {
  inputTokens: number | null
  cachedInputTokens: number | null
  outputTokens: number | null
}

export type ManagedUsageObservation = {
  operationId: string
  sessionId: string
  turnId: string
  provider: "openai"
  model: string
  tariffVersion: string
  /** Allocated durably BEFORE retrieval; not an invented provider revision. */
  sequence: number
  retrievedAt: string
  /** M1a accepts individual root turns only; aggregate/child input is rejected. */
  scope: "root_turn"
  outcome: "running" | "succeeded" | "failed" | "canceled"
  usage: ManagedTurnUsage | null
}

export type ManagedTurnSnapshot = ManagedUsageObservation & {
  estimatedMicrodollars: number | null
  retainedExposureMicrodollars: number
}

/** A projection in the existing operation's usage field, not another ledger. */
export type ManagedUsageProjection = {
  operationId: string
  sessionId: string
  model: string
  tariff: AiRateCard
  reservedMicrodollars: number
  turns: ManagedTurnSnapshot[]
  estimatedMicrodollars: number | null
  /** Never decreases on best-effort snapshots, even after cancellation. */
  retainedExposureMicrodollars: number
  providerCostState: "unconfirmed"
  memberChargeCredits: 0
}

export type ManagedAccountingCommand = {
  operationId: string
  organizationId: string
  actorId: string
} & (
  | { action: "reserve"; configurationHash: string; tariff: AiRateCard; scope: { conversationId: string; configurationVersion: string; accessRevision: string } }
  | { action: "read" | "read_stop" }
  | { action: "claim"; attemptId: string; kind: "start" | "continue"; payloadHash: string }
  | { action: "claim"; attemptId: string; kind: "function"; payloadHash: string; sessionId: string; turnId: string; callId: string }
  | { action: "bind"; attemptId: string; sessionId: string; turnId?: string }
  | { action: "transport"; attemptId: string; sessionId: string | null; requestId: string | null; state: "accepted" | "unknown" }
  | { action: "function_result"; attemptId: string; sessionId: string; turnId: string; callId: string; output: string }
  | { action: "retrieve"; attemptId: string; sessionId: string; turnId: string; observationId: string }
  | { action: "observe"; attemptId: string; sessionId: string; turnId: string; observationId: string; observation: ManagedUsageObservation }
  | { action: "cancel"; attemptId?: string }
)
