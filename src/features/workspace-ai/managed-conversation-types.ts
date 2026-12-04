import type { z } from "zod"
import type {
  ManagedChatAccountingUnknown, ManagedChatAdmission, ManagedChatCancel, ManagedChatClaim,
  ManagedChatExisting, ManagedChatFinancialState, ManagedChatIdentity, ManagedChatMemberBilling,
  ManagedChatRecorded, ManagedChatReserveInput, ManagedChatUsage,
} from "@/features/ai-credits/accounting"
import type { researchSnapshotSchema } from "./lib/research-snapshot"
import type { knowledgeDisclosedRecordSchema } from "./lib/knowledge-tool-contract"

/** Deployment-owned configuration; never accepted from a browser request. */
export type ManagedConversationConfiguration = Pick<ManagedChatReserveInput,
  "generationEnabled" | "maximumProviderExposureMicrodollars" | "boundEvidence" |
  "maxCredits" | "tariff" | "memberBillingEnabled" | "sessionSpendLimitCents" | "staging"> & {
    configurationHash: string
    /** Absent for the unchanged plain profile; equals configurationHash when enabled. */
    questionProfileHash?: string
    /** Separate default-OFF customer-data profile; never inferred from source access. */
    worksheetProfileHash?: string
    nativeContextProfileHash?: string
  }

/** Private, server-derived metadata. Neither raw HTML nor source text enters accounting. */
export type ManagedNativeContextBinding = NonNullable<ManagedChatReserveInput["nativeContext"]>
export type ManagedNativeContextPrepared = {
  state: "prepared"
  runId: string
  binding: ManagedNativeContextBinding
  /** The exact bounded existing reader DTO supplied to the managed request builder. */
  disclosure: z.infer<typeof knowledgeDisclosedRecordSchema>
}
export type ManagedNativeContextDenied = {
  state: "denied"
  runId: string
  reason: "access_denied" | "source_changed" | "unsupported_source" | "admission_closed"
  dispatch: false
}
export type ManagedNativeContextUnknown = {
  state: "unknown"
  runId: string
  reason: "native_context_unavailable"
  dispatch: false
}

/** Public presentation only. Provider session/turn/call IDs never enter this DTO. */
export type ManagedQuestionnaire = {
  title: string
  items: readonly {
    name: string
    prompt: string
    description: string | null
    required: boolean
    multiple: boolean
    choices: readonly { value: string; label: string; description: string | null }[]
    input: { label: string; placeholder: string } | null
  }[]
}

export type ManagedQuestionDraft = readonly {
  name: string
  values: readonly string[]
  text: string | null
  skipped: boolean
}[]

export type ManagedQuestionProjection = {
  id: string
  revision: number
  draftRevision: number
  state: "pending" | "submitting" | "unknown" | "answered" | "skipped" | "canceled"
  questionnaire: ManagedQuestionnaire
  draft: ManagedQuestionDraft
  canSubmit: boolean
  lastDraftOperationId: string | null
  receipt: {
    operationId: string
    kind: "answer" | "skip"
    state: "claimed" | "accepted" | "unknown"
  } | null
  /** Cancellation never replaces an already claimed answer or its uncertainty. */
  cancellation: { operationId: string; state: "recorded" } | null
}

export type ManagedQuestionUnknown = {
  state: "unknown"
  runId: string
  questionId: string | null
  operationId: string | null
  reason: "question_unavailable"
  dispatch: false
}
export type ManagedQuestionDenied = {
  state: "denied"
  runId: string
  reason: "access_denied" | "question_changed" | "invalid_answer" | "admission_closed" | "work_exhausted"
  dispatch: false
}
export type ManagedQuestionRead = {
  state: "ready"
  runId: string
  question: ManagedQuestionProjection | null
} | ManagedQuestionDenied | ManagedQuestionUnknown

export type ManagedQuestionRevision = {
  questionId: string
  revision: number
  draftRevision: number
  operationId: string
}
export type ManagedQuestionWrite = {
  state: "saved" | "conflict" | "existing"
  runId: string
  question: ManagedQuestionProjection
  dispatch: false
} | ManagedQuestionDenied | ManagedQuestionUnknown

/** Server-only clock. A read is never permission to submit provider input. */
export type ManagedQuestionWorkLease = {
  segmentId: string
  remainingMilliseconds: number
  deadlineAt: string
  humanDeadlineAt: string
}
export type ManagedQuestionWorkStart = {
  state: "working"
  runId: string
  dispatch: true
  work: ManagedQuestionWorkLease
} | { state: "existing"; runId: string; dispatch: false }
  | ManagedQuestionDenied | ManagedQuestionUnknown

/** Server-only binding, captured from current verified required_actions. */
export type ManagedQuestionCallBinding = {
  providerSessionId: string
  rootTurnId: string
  callId: string
  argumentsHash: string
  replyPrefix: string
}
export type ManagedQuestionWorkRead = {
  state: "known"
  runId: string
  phase: "active" | "waiting" | "closed"
  work: ManagedQuestionWorkLease | null
  replyPrefix: string
  pendingBinding: ManagedQuestionCallBinding | null
  /** Read-only recovery evidence, never a permit to resubmit the tool result. */
  pendingResponse: {
    questionId: string
    revision: number
    draftRevision: number
    operationId: string
    kind: "answer" | "skip"
    responseText: string
    responseHash: string
  } | null
} | ManagedQuestionDenied | ManagedQuestionUnknown

export type ManagedQuestionClaim = {
  state: "claimed"
  runId: string
  questionId: string
  revision: number
  draftRevision: number
  operationId: string
  dispatch: true
  binding: ManagedQuestionCallBinding
  /** Frozen UTF-8 bytes and their SHA256; submit this string unchanged. */
  responseText: string
  responseHash: string
  work: ManagedQuestionWorkLease
} | { state: "existing"; runId: string; question: ManagedQuestionProjection; dispatch: false }
  | ManagedQuestionDenied | ManagedQuestionUnknown

/** One existing run, reservation and quota slot. This port never settles usage. */
export type ManagedQuestionPort = {
  readonly runId: string
  /** Initial input still requires the existing run input claim's dispatch:true. */
  beginWork(): Promise<ManagedQuestionWorkStart>
  readWork(): Promise<ManagedQuestionWorkRead>
  capture(input: ManagedQuestionCallBinding & {
    segmentId: string
    questionnaire: ManagedQuestionnaire
  }): Promise<ManagedQuestionRead>
  read(): Promise<ManagedQuestionRead>
  saveDraft(input: ManagedQuestionRevision & { draft: ManagedQuestionDraft }): Promise<ManagedQuestionWrite>
  claimResponse(input: ManagedQuestionRevision & { kind: "answer" | "skip" }): Promise<ManagedQuestionClaim>
  bindResponse(input: {
    questionId: string
    revision: number
    operationId: string
    responseHash: string
    providerRequestId: string | null
    transport: "accepted" | "unknown"
  }): Promise<ManagedQuestionWrite>
  /** Always attempt independent owned Stop, even if this receipt fails/is stale. */
  cancelQuestion(input: ManagedQuestionRevision): Promise<{
    state: "canceled"
    runId: string
    questionId: string
    operationId: string
    dispatch: false
  } | ManagedQuestionDenied | ManagedQuestionUnknown>
}

export type ManagedChatAuthority = {
  startsProviderSessionAfterMemory?: true
  state: "authorized"
  identity: ManagedChatIdentity
  canvasId: string | null
  providerSessionId: string | null
  rootTurnId: string | null
  previousRootTurnId: string | null
  knownRootTurnIds: readonly string[]
  /** Server-only provenance, never permission granted by the browser/model. */
  nativeContext?: ManagedNativeContextBinding
  nativeContextProfileHash?: string
} | {
  state: "unavailable"
  runId: string
  reason: "access_denied" | "conversation_changed" | "sources_changed"
} | ManagedChatAccountingUnknown

type ManagedChatObservation = {
  providerSessionId: string
  rootTurnId: string
  usage: ManagedChatUsage | null
  observationSequence: number
}

/** Only a durable answer/clarification may contain assistant text. */
export type ManagedChatCompleteInput = ManagedChatObservation & ({
  outcome: "succeeded"
  replyKind: "answer" | "clarify"
  summary: string
  publicFunding?: import("@/lib/workspace/managed-public-grants").PublicGrantReceipt
  canvasPlan?: Record<string, unknown>
  publicGrantPlan?: import("@/lib/workspace/managed-grant-plan").GrantPlanBinding
  worksheet?: {callId:string; evidence:import("@/lib/workspace/managed-worksheet-evidence").ManagedWorksheetEvidence}
} | {
  outcome: "failed" | "canceled"
  replyKind: null
  summary: null
})

export type ManagedChatCompletion = {
  state: "recorded"
  runId: string
  memberBilling: ManagedChatMemberBilling
  providerCostState: "unconfirmed"
  snapshot: z.infer<typeof researchSnapshotSchema>
} | ManagedChatExisting | ManagedChatAccountingUnknown

export type ManagedChatUsageObservation = ManagedChatObservation

export type ManagedChatStopReceiptInput = {
  operationId: string
  providerSessionId: string
  providerRequestId: string | null
  transport: "accepted" | "unknown"
}

/** Private ownership-only metadata. Never return provider identifiers to a browser. */
export type ManagedChatStopRecoveryPending = {
  state: "pending"
  runId: string
  providerProjectId: string
  providerSessionId: string
  rootTurnId: string
  stopRequestedAt: string
}

export type ManagedChatStopRecoverySettled = {
  state: "settled"
  runId: string
  status: "succeeded" | "failed" | "canceled"
  memberChargedCredits: number | null
}

/** An exact bound root observation from the trusted server SDK, never browser input. */
export type ManagedChatStopTerminalObservation = {
  providerProjectId: string
  providerSessionId: string
  rootTurnId: string
  providerStatus: "completed" | "failed" | "cancelled"
  usageCheckId?: string
  commercialConfigurationHash?: string
  providerRequestId: string | null
  observedAt: string
  providerCompletedAt: number | null
  usage: ManagedChatUsage | null
}

export type ManagedChatStopRecoveryRead = ManagedChatStopRecoveryPending | ManagedChatStopRecoverySettled
  | (Omit<ManagedChatStopRecoveryPending, "state" | "providerProjectId"> & { state: "commercial_pending"; configurationHash: string; usageCheckId?: string })
  | { state: "not_requested"; runId: string } | ManagedChatAccountingUnknown

export type ManagedChatStopRecoveryPort = {
  read(): Promise<ManagedChatStopRecoveryRead>
  finalize(observation: ManagedChatStopTerminalObservation): Promise<ManagedChatStopRecoverySettled | ManagedChatAccountingUnknown>
}

/** Ownership-only expense stop; this capability never returns conversation text. */
export type ManagedChatStopPort = {
  state: "managed"
  runId: string
  cancel(input: { operationId: string }): Promise<ManagedChatCancel>
  bindStopReceipt(input: ManagedChatStopReceiptInput): Promise<ManagedChatRecorded>
  /** Explicit Stop only. Automatic generation-error cancellation keeps its minimal port. */
  recovery?: ManagedChatStopRecoveryPort
} | { state: "not_managed" } | ManagedChatAccountingUnknown

/** One server-owned conversation boundary. Every authority read is fresh;
 * only a durable claim with dispatch:true permits a provider submission.
 * An existing or unknown receipt never authorizes another submission.
 */
export type ManagedChatPort = {
  readonly identity: Readonly<ManagedChatIdentity>
  readonly previousResponseCanceled?: true
  readonly prompt: string
  /** Prove every prior immutable prompt was attachment-free before emitting live prose. */
  verifyFileFreeHistory?: () => Promise<boolean>
  /** True only while the owned run has no recorded stop or settlement. */
  mayRestoreSavedReply?: () => Promise<boolean>
  readBudgetHistory?: () => Promise<import("./lib/managed-budget-table-revision").ManagedBudgetVersion[] | null>
  /** Present only for the separately authorized question profile. */
  readonly questions?: ManagedQuestionPort
  /** Persisted disclosure dependencies; retained even after composer deselection. */
  readonly nativeContext?: ManagedNativeContextBinding
  /** Native capability may precede the first explicit document disclosure. */
  readonly nativeContextProfileHash?: string
  reserve(configuration: ManagedConversationConfiguration): Promise<ManagedChatAdmission>
  readAuthority(): Promise<ManagedChatAuthority>
  claim(input: { kind: "start" | "continue"; createAttemptMarker?: string }): Promise<ManagedChatClaim>
  bind(input: {
    createRejection?: import("@/features/ai-credits/accounting").ManagedCreateRejection
    providerSessionId: string | null
    rootTurnId: string | null
    providerRequestId: string | null
    transport: "accepted" | "unknown"
  }): Promise<ManagedChatRecorded>
  complete(input: ManagedChatCompleteInput): Promise<ManagedChatCompletion>
  cancel(input: { operationId: string }): Promise<ManagedChatCancel>
  bindStopReceipt(input: ManagedChatStopReceiptInput): Promise<ManagedChatRecorded>
  observeUsage(input: ManagedChatUsageObservation): Promise<ManagedChatFinancialState>
}
