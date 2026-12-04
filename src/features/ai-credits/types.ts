export type AiRateCard = {
  version: string
  model: string
  inputMicrodollarsPerMillion: number
  cachedMicrodollarsPerMillion: number
  outputMicrodollarsPerMillion: number
  webSearchMicrodollarsPerCall?: number
  embeddingMicrodollarsPerMillion?: number
  embedding?: { model: string; dimensions: number; maxInputBytes: number; maxInputTokens: number; maxCalls: number; processing?: { provider: string; destination: string; retention: string; training: string; qualification: string; tokenizerQualification: string; tokenBound: "utf8_bytes"; costPolicy: "on_demand_shared_run" } }
  microdollarsPerCredit: number
}
export type AiUsage = { input: number; cachedInput: number; output: number; webSearchCalls?: number; embeddingInput?: number }
export type AiCreditAccount = {
  enabled: boolean
  paymentReview?: boolean
  lots: Array<{ kind: "included" | "purchased" | "adjustment"; expiresAt: string | null; expired?: boolean; restricted?: boolean; credits: number; spent: number; reserved: number }>
  history: Array<{ id: string; status: string; created_at: string; charged_credits: number | null; max_credits: number; settled_at: string | null }>
}

export const MANAGED_CHAT_RUNTIME = "managed_chat" as const

/** Production chat identities come from verified server state, never operator fixtures. */
export type ManagedChatIdentity = {
  runId: string
  organizationId: string
  actorId: string
  conversationId: string
  parentRunId: string | null
  draftRevision: number
  turn: number
  configurationHash: string
  accessRevision: string
  inputHash: string
}
export type ManagedChatScope = Pick<ManagedChatIdentity, "runId" | "organizationId" | "actorId">
export type ManagedChatUsage = { inputTokens: number | null; cachedInputTokens: number | null; outputTokens: number | null }
export type ManagedChatAdmissionDenial = "ai_disabled" | "provider_exposure_unbounded" | "provider_exposure_unknown"
  | "credits_unavailable" | "usage_limit" | "capacity_busy" | ManagedChatStagingDenial
export type ManagedChatAccountingUnknown = { state: "unknown"; runId: string; reason: "accounting_unavailable" }
export type ManagedChatExisting = { state: "existing"; runId: string; dispatch: false }
/** One authorized native snapshot; private source text never enters accounting. */
export type ManagedChatNativeContext = {
  profileHash: string
  sourceId: string
  sourceVersion: string
  snapshotVersion: string
  disclosureHash: string
  dependencies: {
    version: 1
    contextFingerprint: string
    records: [{ id: string; kind: "document"; fingerprint: string }]
  }
  sources: [{
    id: string
    kind: "workspace"
    title: string
    href: string
    revision: string | null
    checkedAt: string
    evidence: {
      version: 1
      coverage: "complete" | "excerpt"
      scope: "record"
      checkedAt: string
      readAt: string
      characters: number
      textCoverage: {
        availableCharacters: number
        totalCharacters: number
        ranges: [{ start: 0; end: number }]
        complete: boolean
      }
      location: { kind: "reader_text"; start: 0; end: number }
    }
  }]
}
export type ManagedChatReserveInput = ManagedChatIdentity & {
  /** P01 builds the durable target in the same reservation transaction. */
  conversation: { prompt: string; canvasId: string | null; targetRevision: number }
  /** Trusted deployment policy. Omission keeps generation OFF. */
  generationEnabled?: boolean
  maximumProviderExposureMicrodollars: number | null
  boundEvidence: string | null
  maxCredits: number
  tariff: AiRateCard
  /** Commercial admission requires an independently pinned database policy. */
  memberBillingEnabled: boolean
  /** Wire limit for the independently qualified commercial profile. */
  sessionSpendLimitCents?: number
  /** Server-owned opt-in; SQL independently authorizes its reusable staging policy. */
  staging?: ManagedChatStagingBinding
  /** Present only for a separately authorized question-enabled profile. */
  questionProfileHash?: string | null
  /** Omission adds no source; null is invalid. Profile/disclosure approval is separate. */
  worksheetSelection?: import("@/lib/workspace/managed-worksheet-selection").ManagedWorksheetSelection
  worksheetProfileHash?: string
  nativeContext?: ManagedChatNativeContext
}
export type ManagedChatAdmission =
  | { state: "denied"; runId: string; reason: ManagedChatAdmissionDenial }
  | { state: "reserved"; runId: string; created: true; dispatch: false }
  | ManagedChatExisting | ManagedChatAccountingUnknown
export type ManagedChatClaimInput = ManagedChatIdentity & { kind: "start" | "continue"; providerSessionId: string | null; createAttemptMarker?: string }
export type ManagedChatClaim =
  | { state: "claimed"; runId: string; dispatch: true }
  | { state: "denied"; runId: string; reason: "admission_closed" | "conversation_changed" }
  | ManagedChatExisting | ManagedChatAccountingUnknown
export type ManagedCreateRejection = { httpStatus: 400; code: "invalid_json_schema"; providerProjectId: string }
export type ManagedChatCorrelationInput = ManagedChatIdentity & {
  createRejection?: ManagedCreateRejection
  providerSessionId: string | null
  rootTurnId: string | null
  providerRequestId: string | null
  transport: "accepted" | "unknown"
}
export type ManagedChatRecorded = { state: "recorded"; runId: string; createRejected?: true } | ManagedChatAccountingUnknown
export type ManagedChatMemberBilling = "disabled" | "pending_usage" | "zero" | "settled"
export type ManagedChatResultInput = ManagedChatIdentity & {
  outcome: "succeeded" | "failed" | "canceled"
  replyKind: "answer" | "clarify" | null
  /** P01 publishes this with the financial receipt in one authorized transaction. */
  replyText: string | null
  publicFunding?: import("@/lib/workspace/managed-public-grants").PublicGrantReceipt
  canvasPlan?: Record<string, unknown>
  publicGrantPlan?: import("@/lib/workspace/managed-grant-plan").GrantPlanBinding
  worksheet?: { callId:string; evidence:import("@/lib/workspace/managed-worksheet-evidence").ManagedWorksheetEvidence }
  usage: ManagedChatUsage | null
  /** Durable retrieval order; not a fabricated provider revision. */
  observationSequence: number
  providerSessionId: string
  rootTurnId: string
}
export type ManagedChatResult =
  | { state: "recorded"; runId: string; memberBilling: ManagedChatMemberBilling; providerCostState: "unconfirmed" }
  | ManagedChatExisting | ManagedChatAccountingUnknown
export type ManagedChatFinancialState =
  | { state: "known"; runId: string; memberBilling: ManagedChatMemberBilling; memberChargedCredits: number | null
      providerCostState: "unconfirmed" | "measured"; maximumProviderExposureMicrodollars: number | null
      observedHighWaterMicrodollars: number; estimatedMicrodollars: number | null }
  | ManagedChatAccountingUnknown
export type ManagedChatCancel =
  | { state: "claimed"; runId: string; dispatch: true; providerSessionId: string }
  | { state: "unbound"; runId: string; dispatch: false }
  | ManagedChatExisting | ManagedChatAccountingUnknown

/** P01 owns conversation binding/content authority and atomic publication.
 * Accounting uncertainty always retains the same run identity; only a new
 * durable claim permits dispatch. No synthetic evaluation mode is accepted. */
export type ManagedChatAccountingPorts = {
  reserveManagedChatTurn(input: ManagedChatReserveInput): Promise<ManagedChatAdmission>
  claimManagedChatTurn(input: ManagedChatClaimInput): Promise<ManagedChatClaim>
  correlateManagedChatTurn(input: ManagedChatCorrelationInput): Promise<ManagedChatRecorded>
  recordManagedChatResult(input: ManagedChatResultInput): Promise<ManagedChatResult>
  readManagedChatFinancialState(input: ManagedChatScope): Promise<ManagedChatFinancialState>
  cancelManagedChatTurn(input: ManagedChatScope & { operationId: string }): Promise<ManagedChatCancel>
}


/** Application controls only. Neither grant balance nor these ceilings is a
 * maximum provider bill; all missing/partial provider expense stays unknown. */
export const MANAGED_CHAT_STAGING_LIMITS = Object.freeze({
  maximumSubmissions: 20, windowMs: 86_400_000, maximumConcurrentNewTurns: 1,
  model: "gpt-6.1-sol", requestTimeoutMs: 15_000, turnDeadlineMs: 120_000,
  retries: 0, memberMaxCredits: 0,
} as const)
export const CHATKIT_TRIAL_POLICY_ID = "bc3c015e-c615-4c02-bbf0-a34996221985"
export const CHATKIT_RECOVERY_POLICY_ID = "f224449b-3d61-4158-8433-ba939f1513ed"
export function stagingSubmissionLimit(policyId: string) {
  if (policyId === CHATKIT_RECOVERY_POLICY_ID) return 2
  return policyId === CHATKIT_TRIAL_POLICY_ID ? 3 : MANAGED_CHAT_STAGING_LIMITS.maximumSubmissions
}
export type ManagedChatStagingBinding = {
  policyId: string
  environment: "staging"
  /** Verified server credential configuration, never a browser project claim. */
  providerProjectId: string
}
export type ManagedChatExternalLiabilityReference = {
  ledgerReference: string
  runId: string
  authorizationId: string
  configurationHash: string
  wholeRowSha256: string
  maximumProviderExposureMicrodollars: null
  providerCostState: "unconfirmed"
}
export type ManagedChatStagingPolicy = ManagedChatStagingBinding & {
  enabled: boolean
  organizationId: string
  actorIds: readonly string[]
  approvalReference: string | null
  /** Operating allowance chosen separately; never a hard provider expense cap. */
  allowanceMicrodollars: number | null
  /** Old plain policies stay null; questions require a new explicit approval. */
  questionProfileHash: string | null
  startsAt: string | null
  expiresAt: string | null
  unknownExpenseAccepted: boolean
  potentialConcurrentExpenseAccepted: boolean
  retainedEvaluationLiabilities: readonly [ManagedChatExternalLiabilityReference, ManagedChatExternalLiabilityReference,
    ManagedChatExternalLiabilityReference, ManagedChatExternalLiabilityReference, ManagedChatExternalLiabilityReference]
  limits: typeof MANAGED_CHAT_STAGING_LIMITS
}
export type ManagedChatStagingReadinessInput = ManagedChatStagingBinding & { organizationId: string; actorId: string }
export type ManagedChatStagingDenial = "staging_disabled" | "staging_not_authorized" | "staging_expired"
  | "staging_quota_exhausted" | "staging_capacity_busy" | "staging_allowance_unapproved" | "staging_allowance_observed_exhausted"
export type ManagedChatStagingReadiness =
  | ({ state: "ready"; binding: ManagedChatStagingBinding; activeNewTurns: number; memberMaxCredits: 0
      /** Optional for compatibility with the old plain readiness RPC. */
      questionProfileHash?: string | null
      /** SQL emits only with native policy/processing approval; not source access. */
      nativeContextProfileHash?: string | null
      maximumProviderExposureMicrodollars: null; providerExpenseState: "unknown"; dispatch: false } & (
      | { personalProfileHash: string }
      | { expiresAt: string; allowanceMicrodollars: number; submissionsUsed: number; remainingSubmissions: number }
    ))
  | { state: "denied"; policyId: string; reason: ManagedChatStagingDenial; dispatch: false }
  | { state: "unknown"; policyId: string; reason: "accounting_unavailable"; dispatch: false }
