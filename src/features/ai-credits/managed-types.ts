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
  /** Read-only evidence of the sole retained predecessor, never a cost release. */
  retainedRun?: {
    runId: string; authorizationId: string; configurationHash: string
    organizationId: string; actorId: string; providerProjectId: string; model: string
    status: "reconciling"; providerCostState: "unconfirmed"; maximumExposureMicrodollars: null
    settled: false; memberChargeCredits: 0; providerSessionId: null
    diagnostic: false; diagnosticAlreadyReserved: false
  }
}

export type ManagedAdmissionDecision =
  | { allowed: true; reserveMicrodollars: number }
  | { allowed: false; reason: string }

/** Operator-reviewed, single synthetic evaluation. Never a finite spend grant. */
export type ManagedEvaluationException = {
  mode: "synthetic_one_test_exception"
  id: string
  approvalReference: string
  unknownExpenseAccepted: true
  evaluationId: string
  organizationId: string
  actorId: string
  providerProjectId: string
  configurationHash: string
  model: "gpt-6.1-sol"
  /** Reviewed estimate rates, not an assertion of complete provider billing. */
  tariff: AiRateCard
  scope: { conversationId: string; configurationVersion: string; accessRevision: string }
  maximumExposureMicrodollars: null
  boundEvidence: null
  sessionSpendThresholdCents: 100
  deadlineAt: number
  accountQualified: boolean
  processingQualified: boolean
  /** Separately approved once; initial create starts inference, possibly while
   * the named predecessor still runs. Neither liability becomes bounded. */
  diagnostic?: {
    purpose: "create_only"
    retainedRunId: string
    retainedAuthorizationId: string
    retainedConfigurationHash: string
    acceptedConcurrentUnknownExposure: true
  }
}

export type ManagedExceptionBinding = Pick<ManagedEvaluationException,
  "evaluationId" | "organizationId" | "actorId" | "providerProjectId" | "configurationHash" | "scope" | "tariff" | "diagnostic">

export type ManagedExceptionDecision =
  | { allowed: true; authorizationId: string; maximumExposureMicrodollars: null }
  | { allowed: false; reason: string }

/** Separate approval for one documented create with no session spending threshold.
 * The two old liabilities stay unknown; this never authorizes another successor. */
export type ManagedDocumentedCreateAuthorization = Omit<ManagedEvaluationException,
  "mode" | "sessionSpendThresholdCents" | "diagnostic"> & {
  mode: "synthetic_documented_create_once"
  sessionSpendThresholdCents: null
  absentSessionThresholdAccepted: true
  retainedPair: {
    original: { runId: string; authorizationId: string; configurationHash: string }
    diagnostic: { runId: string; authorizationId: string; configurationHash: string }
    acceptedAggregateUnknownExposure: true
  }
}
export type ManagedDocumentedCreateBinding = Pick<ManagedDocumentedCreateAuthorization,
  "evaluationId" | "organizationId" | "actorId" | "providerProjectId" | "configurationHash" | "scope" | "tariff" | "retainedPair">

type ManagedDocumentedCreatePredecessor = Omit<NonNullable<ManagedExposureSnapshot["retainedRun"]>,
  "diagnostic" | "diagnosticAlreadyReserved"> & {
  mode: "synthetic_one_test_exception"
  admittedStarts: 1
  functionCalls: 0
  /** HTTP rejection or absent usage never settles provider expense. */
  observedHighWaterMicrodollars: number
}
export type ManagedDocumentedCreateExposure = Omit<ManagedExposureSnapshot, "retainedRun"> & {
  documentedCreateAlreadyReserved: boolean
  original: ManagedDocumentedCreatePredecessor & { diagnostic?: never }
  diagnostic: ManagedDocumentedCreatePredecessor & { diagnostic: NonNullable<ManagedEvaluationException["diagnostic"]> }
}

/** Application request ceilings, never a maximum provider expense. */
export const MANAGED_DOCUMENTED_QUALIFICATION_LIMITS = Object.freeze({
  maximumCreates: 1, maximumUserInputs: 2, maximumFunctionOutputs: 1, maximumCancels: 1,
  maximumEventStreams: 4, maximumRootLists: 3, maximumSessionGets: 6, maximumHistoryGets: 5,
  maximumUsageGetsPerTurn: 6, maximumHttpRequests: 41, maximumAdmittedTurns: 3, maximumDeletes: 0, maximumPaginationRequests: 0,
  requestTimeoutMs: 15_000, turnDeadlineMs: 120_000, evaluationDeadlineMs: 360_000, retries: 0,
} as const)

/** One fresh full qualification. No reopening or upgrading consumed approvals. */
export type ManagedDocumentedQualificationAuthorization = Omit<ManagedDocumentedCreateAuthorization, "mode" | "retainedPair"> & {
  mode: "synthetic_documented_qualification_once"
  limits: typeof MANAGED_DOCUMENTED_QUALIFICATION_LIMITS
  retainedRuns: {
    original: ManagedDocumentedCreateAuthorization["retainedPair"]["original"]
    diagnostic: ManagedDocumentedCreateAuthorization["retainedPair"]["diagnostic"]
    documentedCreate: ManagedDocumentedCreateAuthorization["retainedPair"]["original"] & { providerSessionId: string }
    acceptedAggregateUnknownExposure: true
    acceptedPotentialConcurrentExpense: true
  }
}
export type ManagedDocumentedQualificationBinding = Pick<ManagedDocumentedQualificationAuthorization,
  "evaluationId" | "organizationId" | "actorId" | "providerProjectId" | "configurationHash" | "scope" | "tariff" | "retainedRuns" | "limits">
export type ManagedDocumentedQualificationExposure = Omit<ManagedDocumentedCreateExposure, "documentedCreateAlreadyReserved"> & {
  qualificationAlreadyReserved: boolean
  documentedCreate: Omit<ManagedDocumentedCreatePredecessor, "mode" | "providerSessionId"> & {
    mode: "synthetic_documented_create_once"
    providerSessionId: string
    cancelRequested: true
    retainedPair: ManagedDocumentedCreateAuthorization["retainedPair"]
  }
}

/** Fixed cancellation proof ceilings. They do not bound provider expense. */
export const MANAGED_CANCELLATION_REQUALIFICATION_LIMITS = Object.freeze({
  maximumCreates: 1, maximumUserInputs: 0, maximumFunctionOutputs: 0, maximumCancels: 1,
  maximumEventStreams: 1, maximumRootLists: 1, maximumSessionGets: 0, maximumHistoryGets: 0,
  maximumUsageGetsPerTurn: 6, maximumHttpRequests: 10, maximumAdmittedTurns: 1, maximumDeletes: 0, maximumPaginationRequests: 0,
  requestTimeoutMs: 15_000, turnDeadlineMs: 120_000, evaluationDeadlineMs: 180_000, retries: 0,
} as const)
type ManagedRetainedCancellationReference = { runId: string; authorizationId: string; configurationHash: string; wholeRowSha256: string }
export type ManagedCancellationRequalificationAuthorization = Omit<ManagedDocumentedQualificationAuthorization, "mode" | "limits" | "retainedRuns"> & {
  mode: "synthetic_cancellation_requalification_once"
  limits: typeof MANAGED_CANCELLATION_REQUALIFICATION_LIMITS
  retainedRuns: {
    original: ManagedRetainedCancellationReference
    diagnostic: ManagedRetainedCancellationReference
    documentedCreate: ManagedRetainedCancellationReference & { providerSessionId: string }
    fullQualification: ManagedRetainedCancellationReference & { providerSessionId: string }
    acceptedAggregateUnknownExposure: true
    acceptedPotentialConcurrentExpense: true
  }
}
export type ManagedCancellationRequalificationBinding = Pick<ManagedCancellationRequalificationAuthorization,
  "evaluationId" | "organizationId" | "actorId" | "providerProjectId" | "configurationHash" | "scope" | "tariff" | "retainedRuns" | "limits">
export type ManagedCancellationRequalificationExposure = Omit<ManagedDocumentedQualificationExposure,
  "qualificationAlreadyReserved" | "original" | "diagnostic" | "documentedCreate"> & {
  requalificationAlreadyReserved: boolean
  original: ManagedDocumentedQualificationExposure["original"] & { wholeRowSha256: string }
  diagnostic: ManagedDocumentedQualificationExposure["diagnostic"] & { wholeRowSha256: string }
  documentedCreate: ManagedDocumentedQualificationExposure["documentedCreate"] & { wholeRowSha256: string }
  fullQualification: Omit<ManagedDocumentedQualificationExposure["documentedCreate"], "mode" | "admittedStarts" | "functionCalls" | "retainedPair"> & {
    mode: "synthetic_documented_qualification_once"
    admittedStarts: 1
    admittedContinues: 2
    functionCalls: 1
    wholeRowSha256: string
    retainedRuns: ManagedDocumentedQualificationAuthorization["retainedRuns"]
  }
}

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
  /** Null only for the explicitly approved synthetic exception. */
  reservedMicrodollars: number | null
  turns: ManagedTurnSnapshot[]
  estimatedMicrodollars: number | null
  /** Never decreases on best-effort snapshots, even after cancellation. */
  retainedExposureMicrodollars: number | null
  /** Monotonic provisional cost high-water; neither a final bill nor its maximum. */
  observedHighWaterMicrodollars: number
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
  | { action: "read_claim"; kind: "events" | "root_list" | "session" | "history"; sessionId: string; observationId: string }
  | { action: "claim"; attemptId: string; kind: "start" | "continue"; payloadHash: string }
  | { action: "claim"; attemptId: string; kind: "function"; payloadHash: string; sessionId: string; turnId: string; callId: string }
  | { action: "bind"; attemptId: string; sessionId: string; turnId?: string }
  | { action: "transport"; attemptId: string; sessionId: string | null; requestId: string | null; state: "accepted" | "unknown" }
  | { action: "function_result"; attemptId: string; sessionId: string; turnId: string; callId: string; output: string }
  | { action: "retrieve"; attemptId: string; sessionId: string; turnId: string; observationId: string }
  | { action: "retrieve"; scope: "session_metadata"; attemptId: string; sessionId: string; observationId: string; turnId?: never }
  | { action: "observe"; attemptId: string; sessionId: string; turnId: string; observationId: string; observation: ManagedUsageObservation }
  | { action: "cancel"; attemptId?: string }
)
