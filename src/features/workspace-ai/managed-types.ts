import type { AgentSession, AgentSessionEvent } from "openai/resources/beta/agents/agents"
import type { ManagedDataAuthority } from "./server/managed-data-boundary"

/** Server-derived identity. Provider IDs and model text never grant application access. */
export type ManagedSessionScope = Readonly<{
  organizationId: string
  actorId: string
  conversationId: string
  runId: string
  configurationVersion: string
  accessRevision: string
}>

export type ManagedSessionBinding = ManagedSessionScope & { sessionId: string }
export type ManagedFunctionCall = AgentSession.SessionRequiredActionResourceFunctionCall
export type ManagedFunctionResult = { success: true; output: string } | { success: false; error: string }
export type ManagedPurpose = "start" | "continue" | "read" | "function" | "cancel" | "usage"
export type ManagedAdmissionOperation = { operationId: string; payloadHash: string } & (
  | { kind: "start" | "continue" | "cancel" }
  | { kind: "function"; sessionId: string; turnId: string; callId: string }
)

export type ManagedProviderObservation = {
  operationId: string
  sessionId: string | null
  requestId: string | null
  state: "accepted" | "unknown"
}

/** Independent operator approval; inference/cancel authority never implies deletion. */
export type ManagedCleanupApproval = Readonly<{
  purpose: "delete_saved_synthetic_session"
  approvalReference: string
  runId: string
  sessionId: string
}>

/** Existing application admission/persistence/accounting owners supply these ports.
 * No permissive implementation or production route is registered by this adapter.
 */
export interface ManagedApplicationBoundary {
  authorize(scope: ManagedSessionScope, purpose: ManagedPurpose): Promise<void>
  readDataAuthority(scope: ManagedSessionScope): Promise<ManagedDataAuthority>
  /** Optional combined read-purpose authorization AND current data authority for
   * one event disclosure. Must recheck on every call; no cached permission or
   * data snapshot. Without it, the adapter retains both independent checks. */
  readEventAuthority?(scope: ManagedSessionScope): Promise<ManagedDataAuthority>
  readBinding(scope: ManagedSessionScope, purpose: "read" | "cancel" | "usage"): Promise<ManagedSessionBinding>
  admit(scope: ManagedSessionScope, operation: ManagedAdmissionOperation): Promise<{ dispatch: boolean }>
  bind(scope: ManagedSessionScope, observation: ManagedProviderObservation & { sessionId: string }): Promise<void>
  observe(scope: ManagedSessionScope, observation: ManagedProviderObservation): Promise<void>
  authorizeCleanup?(scope: ManagedSessionScope, approval: ManagedCleanupApproval): Promise<void>
  /** Canonical handler must reauthorize and durably deduplicate by session/turn/call;
   * unknown effects require reconciliation, never automatic re-execution.
   */
  executeFunction(binding: ManagedSessionBinding, call: ManagedFunctionCall, attemptId: string): Promise<ManagedFunctionResult>
}

/** Metadata only. SDK decoded time is not network arrival time. Never pass text,
 * arguments, outputs, payloads or error messages through this callback. */
export type ManagedEventDiagnostic = {
  phase: "decoded" | "authorized" | "discarded" | "observer_matched" | "observer_rejected" | "stream_open" | "stream_end" | "stream_abort" | "cancel_accepted"
  type?: string
  eventId?: string
  requestId?: string | null
  sessionId?: string
  turnId?: string | null
  root?: boolean
}
export type ManagedEventDiagnosticPort = (event: ManagedEventDiagnostic) => void

export type ManagedUsageSnapshot = {
  sessionId: string
  turnId: string
  retrievedAt: string
  usage: {
    input_tokens: number | null
    input_tokens_details: { cached_tokens: number | null }
    output_tokens: number | null
    output_tokens_details: { reasoning_tokens: number | null }
    total_tokens: number | null
  } | null
  certainty: "unknown" | "provisional"
}

/** UI filtering is scoped to a bound session and the expected root turn. */
export function isManagedTurnEvent(event: AgentSessionEvent, sessionId: string, turnId: string): boolean {
  if ("session_id" in event && event.session_id !== sessionId) return false
  if ("session" in event && event.session.id !== sessionId) return false
  if ("turn" in event) return event.turn.id === turnId && event.turn.subagent_id === null
  return "turn_id" in event && event.turn_id === turnId && !("subagent_id" in event && event.subagent_id !== null)
}

// Production chat uses the existing application conversation/run protocol. These
// ports are distinct from the synthetic evaluation boundary above.
export type { ManagedChatPort, ManagedChatAuthority, ManagedChatCompleteInput, ManagedChatCompletion,
  ManagedChatUsageObservation, ManagedChatStopPort, ManagedChatStopReceiptInput, ManagedConversationConfiguration } from "./managed-conversation-types"

/** A staging submission allowance is not a provider-expense ceiling or credit balance. */
export type ManagedStagingChatQuote = {
  billingMode: "staging_allowance"
  maximumCredits: 0
  tariffVersion: string
  provider: "OpenAI"
  model: "gpt-6.1-sol"
  /** Absent unless deployment and policy approve native-source processing.
   * Selection is a reference, never source content or authority. */
  nativeContext?: {
    sourceKind: "native_document"
    maximumSources: 1
    maximumCharacters: 6000
  }
  stagingAllowance?: {
    maximumSubmissions: 2 | 3 | 20
    remainingSubmissions: number
    expiresAt: string
    memberBilling: "disabled"
  }
}

export type { ManagedQuestionnaire, ManagedQuestionDraft, ManagedQuestionProjection, ManagedQuestionRevision,
  ManagedQuestionRead, ManagedQuestionWrite } from "./managed-conversation-types"
export type { ManagedQuestionReadRequest, ManagedQuestionDraftRequest, ManagedQuestionCancelRequest,
  ManagedQuestionResponseRequest, ResearchChatRequest } from "./research-types"
export type ManagedQuestionCancelActionResult = { ok: true; requested: boolean; questionCanceled: boolean }
  | { error: string; questionCanceled: boolean }

export type { ManagedFundingToolArguments } from "./lib/managed-funding-tool"

export type ManagedNormalChatInput = {
  port: import("./managed-conversation-types").ManagedChatPort
  configuration: import("./managed-conversation-types").ManagedConversationConfiguration
  /** Trusted server project; it is included in the pure configuration hash. */
  providerProjectId: string
  /** Separate default-OFF tool profile; never inferred from provider output. */
  questionsEnabled?: boolean
  /** Actor- and canvas-bound application handler. Its output never reaches the provider. */
  funding?: (args: import("./lib/managed-funding-tool").ManagedFundingToolArguments, signal: AbortSignal) => Promise<string | { summary: string; evidence: import("@/lib/workspace/managed-public-grants").PublicGrantsEvidence }>
  bindPlan?: (draft: unknown) => import("./research-types").ResearchResult
  publicGrantPlan?: import("./server/managed-grant-plan").PreparedManagedGrantPlan
  worksheet?: import("./server/managed-worksheet-tool").ManagedWorksheetTool
  /** Exact bounded current disclosure from P01; absent never clears retained sources. */
  nativeDisclosure?: import("./managed-conversation-types").ManagedNativeContextPrepared["disclosure"]
  /** Called only after authoritative admission AND the sole durable claim. */
  loadClient: () => Promise<import("openai").default>
  /** Authorized plain reply text for the current root, before durable completion. */
  onAnswerDelta?: (delta: string) => void
  /** Current, authorized progress from a bound provider event. */
  onActivity?: (text: string) => void
  budgetReply?: string
  /** Pre-dispatch cancellation only; browser disconnect never replays or cancels an admitted turn. */
  signal?: AbortSignal
}

/** One user message, one managed turn, one durable application result. There is
 * no provider-selected next task, application write or automatic inference retry.
 * Existing/unknown outcomes keep the same application UUID for read/stop. */
export type ManagedNormalChatResult = {
  state: "recorded"
  runId: string
  snapshot: Extract<import("./managed-conversation-types").ManagedChatCompletion, { state: "recorded" }>["snapshot"]
} | {
  state: "waiting"
  runId: string
  question: import("./managed-conversation-types").ManagedQuestionProjection
  reserved: true
} | {
  state: "existing"
  runId: string
  reserved: true
} | {
  state: "denied"
  runId: string
  reason: import("@/features/ai-credits/types").ManagedChatAdmissionDenial
    | import("./managed-conversation-types").ManagedQuestionDenied["reason"]
    | "admission_closed" | "conversation_changed" | "access_denied" | "sources_changed" | "invalid_request" | "output_too_large"
  reserved: boolean
} | {
  state: "unknown"
  runId: string
  failure: "reservation_uncertain" | "run_interrupted"
  reserved: true
}

export type ManagedNormalChatStopInput = {
  port: Extract<import("./managed-conversation-types").ManagedChatStopPort, { state: "managed" }>
  operationId: string
  providerProjectId: string
  loadClient: () => Promise<import("openai").default>
}
export type ManagedNormalChatStopResult = {
  state: "requested" | "existing" | "unbound"
  runId: string
} | { state: "unknown"; runId: string }

/** Resumes the existing claimed function call, never a new application turn. */
export type ManagedQuestionResponseInput = Omit<ManagedNormalChatInput, "signal"> & {
  request: import("./research-types").ManagedQuestionResponseRequest
}
