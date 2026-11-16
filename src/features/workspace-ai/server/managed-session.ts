import "server-only"
import OpenAI from "openai"
import type { AgentSessionEvent } from "openai/resources/beta/agents/agents"
import type { SessionCreateParamsStreaming } from "openai/resources/beta/agents/sessions/sessions"
import { isManagedTurnEvent } from "../managed-types"
import { createHash } from "node:crypto"
import { z } from "zod"
import { managedQuestionnaireSchema } from "../research-types"
import type { ManagedChatStagingBinding } from "@/features/ai-credits/accounting"
import type { ManagedNormalChatStopInput, ManagedNormalChatStopResult, ManagedNormalChatInput, ManagedNormalChatResult, ManagedEventDiagnostic, ManagedEventDiagnosticPort, ManagedApplicationBoundary, ManagedCleanupApproval, ManagedFunctionCall, ManagedProviderObservation, ManagedSessionBinding, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
import { assertManagedSyntheticAccess, executeManagedSyntheticProbe, type ManagedDataBinding } from "./managed-data-boundary"
import { managedCancellationRequalification, isManagedFullEvaluation, managedDocumentedQualification, managedDocumentedCreate, managedEvaluationInput, managedEvaluationRequest } from "./managed-evaluation"

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const turnStatuses = new Set(["queued", "in_progress", "waiting", "completed", "failed", "cancelled"])
const id = (value: string) => {
  if (typeof value !== "string" || !value.trim() || value.length > 256) throw new Error("Invalid managed operation identity")
  return value
}
const safeRequestId = (value: unknown) => typeof value === "string" && value.length <= 200
  && /^(?:req_[A-Za-z0-9_-]+|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(value) ? value : null
// Only literal paths present in the fixed synthetic create request. Never parse
// messages, normalize provider strings, or retain parameter values/unknown paths.
const createErrorParameters = ["agent", "agent.model", "agent.instructions", "agent.service_tier",
  "agent.reasoning", "agent.reasoning.effort", "agent.text", "agent.text.verbosity", "agent.multi_agent", "agent.multi_agent.enabled",
  "agent.compaction", "agent.compaction.async", "agent.tools", "agent.tools[0]", "agent.tools[0].type", "agent.tools[0].name",
  "agent.tools[0].description", "agent.tools[0].parameters", "agent.tools[0].parameters.type", "agent.tools[0].parameters.properties",
  "agent.tools[0].parameters.properties.fixture", "agent.tools[0].parameters.properties.fixture.type", "agent.tools[0].parameters.properties.fixture.enum",
  "agent.tools[0].parameters.required", "agent.tools[0].parameters.additionalProperties", "environment", "environment.type",
  "input", "review", "vault_ids", "spend_control", "spend_control.limit", "stream"] as const
type CreateErrorParameter = typeof createErrorParameters[number]
const createErrorParameterSet: ReadonlySet<string> = new Set(createErrorParameters)

/** Fixed caller message and bounded scalar metadata. Deliberately no raw cause. */
export class ManagedSessionFailure extends Error {
  readonly failure: Readonly<{ httpStatus: number | null; providerRequestId: string | null; providerErrorCode: string | null;
    providerErrorParameter: CreateErrorParameter | null }>
  constructor(message: string, error: unknown, knownRequestId: string | null = null) {
    super(message)
    const provider = error instanceof OpenAI.APIError ? error : null
    const code = provider?.code
    const parameter = provider?.param
    this.failure = Object.freeze({
      httpStatus: typeof provider?.status === "number" && Number.isInteger(provider.status) && provider.status >= 100 && provider.status <= 599 ? provider.status : null,
      providerRequestId: safeRequestId(knownRequestId) ?? safeRequestId(provider?.requestID),
      providerErrorCode: typeof code === "string" && /^[a-z][a-z0-9_]{0,79}$/i.test(code) && !/^sk_/i.test(code) ? code : null,
      providerErrorParameter: typeof parameter === "string" && createErrorParameterSet.has(parameter) ? parameter as CreateErrorParameter : null,
    })
    Object.freeze(this)
  }
}

const diagnosticEventTypes = ["agent.session.turn.created", "agent.session.turn.in_progress", "agent.session.turn.completed",
  "agent.session.turn.cancelled", "agent.session.turn.failed", "agent.session.turn.output_text.delta", "agent.session.turn.output_text.done",
  "agent.session.idle", "agent.session.in_progress", "agent.session.requires_action", "agent.session.error"] as const

/** Bounded counters and lifecycle metadata, never one persisted record per delta. */
export function createManagedEventDiagnostics(now: () => number = () => performance.now()) {
  const origin = now()
  const counts = { decoded: 0, authorized: 0, discarded: 0, observer_matched: 0, observer_rejected: 0,
    stream_open: 0, stream_end: 0, stream_abort: 0, cancel_accepted: 0 }
  const types = Object.fromEntries([...diagnosticEventTypes, "unknown"].map(type => [type, { decoded: 0, authorized: 0, discarded: 0 }]))
  const records: Array<{ phase: ManagedEventDiagnostic["phase"]; atMs: number; type: string; eventId: string | null;
    requestId: string | null; sessionId: string | null; turnId: string | null; root: boolean | null }> = []
  let firstDecodedAtMs: number | null = null, lastDecodedAtMs: number | null = null, authorizationStart = 0, maximumAuthorizationMs = 0, omittedRecords = 0
  const identifier = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(value) && !/^sk[-_]/i.test(value) ? value : null
  const record: ManagedEventDiagnosticPort = event => {
    const atMs = Math.max(0, now() - origin)
    counts[event.phase]++
    const type = diagnosticEventTypes.includes(event.type as typeof diagnosticEventTypes[number]) ? event.type! : "unknown"
    if (event.phase === "decoded" || event.phase === "authorized" || event.phase === "discarded") types[type]![event.phase]++
    if (event.phase === "decoded") {
      firstDecodedAtMs ??= atMs; lastDecodedAtMs = atMs; authorizationStart = atMs
    }
    if (event.phase === "authorized" || event.phase === "discarded") maximumAuthorizationMs = Math.max(maximumAuthorizationMs, atMs - authorizationStart)
    if (type.endsWith(".delta")) return
    if (records.length >= 16) { omittedRecords++; records.shift() }
    records.push({ phase: event.phase, atMs, type, eventId: identifier(event.eventId), requestId: safeRequestId(event.requestId), sessionId: identifier(event.sessionId),
      turnId: identifier(event.turnId), root: typeof event.root === "boolean" ? event.root : null })
  }
  return { record, snapshot: () => ({ source: "SDK_decoded_not_wire_arrival" as const, counts: { ...counts },
    types: structuredClone(types), records: structuredClone(records), omittedRecords, firstDecodedAtMs, lastDecodedAtMs, maximumAuthorizationMs }) }
}

/** Uses the official managed harness. No model loop, automatic dispatch retry,
 * tool scheduler, compactor, application writer, or settlement policy lives here.
 */
export function createManagedSessionAdapter(client: OpenAI, boundary: ManagedApplicationBoundary, diagnostics?: ManagedEventDiagnosticPort) {
  const api = client.beta.agents.sessions
  const options = { maxRetries: 0, timeout: 15_000 } as const
  const dataBinding = (scope: ManagedSessionScope, sessionId: string | null): ManagedDataBinding => ({
    actorId: scope.actorId, organizationId: scope.organizationId, conversationId: scope.conversationId,
    configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision, providerSessionId: sessionId,
  })
  function assertDataConfiguration(scope: ManagedSessionScope) {
    if (!isManagedFullEvaluation(scope.configurationVersion) && scope.configurationVersion !== managedDocumentedCreate.version && scope.configurationVersion !== managedCancellationRequalification.version) throw new Error("Managed configuration changed")
  }
  async function dataAccess(scope: ManagedSessionScope, sessionId: string | null) {
    assertDataConfiguration(scope)
    return assertManagedSyntheticAccess(dataBinding(scope, sessionId), await boundary.readDataAuthority(scope))
  }
  function requireFullEvaluation(scope: ManagedSessionScope) {
    if (!isManagedFullEvaluation(scope.configurationVersion)) throw new Error("Documented create permits only start, metadata and cancellation")
  }
  function requireObservation(scope: ManagedSessionScope) {
    if (scope.configurationVersion !== managedCancellationRequalification.version) requireFullEvaluation(scope)
  }
  async function admit(scope: ManagedSessionScope, operation: Parameters<ManagedApplicationBoundary["admit"]>[1]) {
    const decision = await boundary.admit(scope, operation)
    if (decision?.dispatch !== true) throw new Error("Managed operation already claimed or denied; reconcile before dispatch")
  }
  async function binding(scope: ManagedSessionScope, purpose: "continue" | "read" | "function" | "cancel" | "usage") {
    await boundary.authorize(scope, purpose)
    const metadataOnly = purpose === "cancel" || purpose === "usage"
    const saved = await boundary.readBinding(scope, metadataOnly ? purpose : "read")
    if (saved.configurationVersion === managedDocumentedCreate.version && ["continue", "function", "usage"].includes(purpose))
      throw new Error("Documented create permits only start, metadata and cancellation")
    const keys: (keyof ManagedSessionScope)[] = metadataOnly
      ? ["actorId", "organizationId", "conversationId", "runId"]
      : Object.keys(scope) as (keyof ManagedSessionScope)[]
    for (const key of keys) {
      if (saved[key] !== scope[key]) throw new Error("Managed session scope mismatch")
    }
    id(saved.sessionId)
    if (!metadataOnly) await dataAccess(scope, saved.sessionId)
    return saved
  }
  async function dispatch(scope: ManagedSessionScope, operationId: string, sessionId: string | null,
    send: () => Promise<{ request_id: string | null }>, onAccepted?: (requestId: string | null) => void) {
    let requestId: string | null = null
    try {
      const response = await send()
      requestId = response.request_id
      await boundary.observe(scope, { operationId, sessionId, requestId: response.request_id, state: "accepted" })
      onAccepted?.(safeRequestId(response.request_id))
    } catch (error) {
      // Keep the reservation and operation identity: transmission/persistence may
      // have succeeded. Retrieve/reconcile; never infer no cost or retry here.
      const failure = new ManagedSessionFailure("Managed submission requires reconciliation", error, requestId)
      try { await boundary.observe(scope, { operationId, sessionId, requestId: failure.failure.providerRequestId, state: "unknown" }) }
      catch { /* Preserve the original sanitized failure if diagnostic persistence also fails. */ }
      throw failure
    }
  }
  return {
    async start(scope: ManagedSessionScope, operationId: string,
      onAccepted?: (transport: { httpStatus: number; providerRequestId: string | null }) => Promise<void>) {
      id(operationId)
      await boundary.authorize(scope, "start")
      await dataAccess(scope, null)
      const request = managedEvaluationRequest(dataBinding(scope, null), await boundary.readDataAuthority(scope))
      await admit(scope, { operationId, kind: "start", payloadHash: hash(request) })
      await boundary.authorize(scope, "start")
      await dataAccess(scope, null)
      let observation: ManagedProviderObservation = { operationId, sessionId: null, requestId: null, state: "unknown" }
      try {
        const { data, request_id, response } = await api.create(request, options).withResponse()
        observation = { operationId, sessionId: data.id, requestId: request_id, state: "accepted" }
        await boundary.bind(scope, { ...observation, sessionId: data.id })
        await boundary.observe(scope, observation)
        await onAccepted?.({ httpStatus: response.status, providerRequestId: safeRequestId(request_id) })
        await boundary.authorize(scope, "read")
        await dataAccess(scope, data.id)
        return data
      } catch (error) {
        const failure = new ManagedSessionFailure("Managed start requires reconciliation; do not create another session", error, observation.requestId)
        try { await boundary.observe(scope, { ...observation, requestId: failure.failure.providerRequestId, state: "unknown" }) }
        catch { /* Do not replace provider diagnostics with a subsequent persistence error. */ }
        throw failure
      }
    },
    async subscribe(scope: ManagedSessionScope) {
      requireObservation(scope)
      const saved = await binding(scope, "read")
      const { data: events, request_id: requestId } = await api.events.stream(saved.sessionId, options).withResponse()
      if (diagnostics) events.controller.signal.addEventListener("abort", () => diagnostics({ phase: "stream_abort", sessionId: saved.sessionId }), { once: true })
      try { await boundary.authorize(scope, "read"); await dataAccess(scope, saved.sessionId) } catch (error) { events.controller.abort(); throw error }
      diagnostics?.({ phase: "stream_open", sessionId: saved.sessionId, requestId })
      return {
        controller: events.controller,
        async *[Symbol.asyncIterator]() {
          try {
            for await (const event of events) {
              const metadata = { type: event.type, eventId: event.event_id,
                sessionId: "session_id" in event ? event.session_id : "session" in event ? event.session.id : undefined,
                turnId: "turn_id" in event ? event.turn_id : undefined,
                root: "turn" in event ? event.turn.subagent_id === null : undefined }
              diagnostics?.({ phase: "decoded", ...metadata })
              try {
                if (boundary.readEventAuthority) {
                  assertDataConfiguration(scope)
                  assertManagedSyntheticAccess(dataBinding(scope, saved.sessionId), await boundary.readEventAuthority(scope))
                } else {
                  await boundary.authorize(scope, "read")
                  await dataAccess(scope, saved.sessionId)
                }
                if (("session_id" in event && event.session_id !== saved.sessionId) || ("session" in event && event.session.id !== saved.sessionId))
                  throw new Error("Managed event session mismatch")
              } catch (error) { diagnostics?.({ phase: "discarded", ...metadata }); throw error }
              diagnostics?.({ phase: "authorized", ...metadata })
              yield event
            }
            diagnostics?.({ phase: "stream_end", sessionId: saved.sessionId })
          } finally { events.controller.abort() }
        },
      }
    },
    /** Caller subscribes before sending. Admission durably binds key+payload and
     * serializes turns; active-turn steering is not silently substituted.
     */
    async continue(scope: ManagedSessionScope, operationId: string, fixtureId: "same-session-follow-up" | "cancellation") {
      requireFullEvaluation(scope)
      id(operationId)
      const saved = await binding(scope, "continue")
      const text = managedEvaluationInput(dataBinding(scope, saved.sessionId), await boundary.readDataAuthority(scope), fixtureId)
      const request = { "Idempotency-Key": operationId, events: [{ type: "agent.session.input.message" as const,
        input: [{ role: "user" as const, content: [{ type: "input_text" as const, text }] }] }] }
      await admit(scope, { operationId, kind: "continue", payloadHash: hash({ sessionId: saved.sessionId, request }) })
      await boundary.authorize(scope, "continue")
      await dataAccess(scope, saved.sessionId)
      await dispatch(scope, operationId, saved.sessionId, () => api.events.create(saved.sessionId, request, options).withResponse())
    },
    /** One metadata GET; caller must durably claim its bounded diagnostic read.
     * Current read authority is required; cancellation has separate stop authority. */
    async readSessionState(scope: ManagedSessionScope) {
      const saved = await binding(scope, "read")
      let requestId: string | null = null
      try {
        const { data, response, request_id } = await api.retrieve(saved.sessionId, options).withResponse()
        requestId = safeRequestId(request_id)
        if (data.id !== saved.sessionId || !["idle", "in_progress", "requires_action", "failed"].includes(data.status)
          || !Array.isArray(data.required_actions)) throw new Error("Managed session metadata mismatch")
        await boundary.authorize(scope, "read")
        await dataAccess(scope, saved.sessionId)
        return { sessionId: saved.sessionId, status: data.status, requiredActionCount: data.required_actions.length,
          httpStatus: response.status, providerRequestId: requestId }
      } catch (error) { throw new ManagedSessionFailure("Managed session metadata requires reconciliation", error, requestId) }
    },
    /** Page, not a full-history claim. Keep cursors until hasMore is false.
     * Subscribe/buffer first when composing this into live UI recovery.
     */
    async retrieve(scope: ManagedSessionScope, after?: string) {
      requireFullEvaluation(scope)
      const saved = await binding(scope, "read")
      const session = await api.retrieve(saved.sessionId, options)
      if (session.id !== saved.sessionId) throw new Error("Managed session response mismatch")
      const items = await api.items.list(saved.sessionId, { order: "asc", limit: 100, ...(after ? { after: id(after) } : {}) }, options)
      await boundary.authorize(scope, "read")
      await dataAccess(scope, saved.sessionId)
      // SDK CursorPage derives its exclusive cursor from the last item ID; it
      // does not expose the wire response's last_id property.
      const lastId = items.data.at(-1)?.id ?? null
      if (items.has_more && !lastId) throw new Error("Managed history cursor unavailable")
      return { session, items: items.data, hasMore: items.has_more, lastId }
    },
    async retrieveTurn(scope: ManagedSessionScope, turnId: string): Promise<ManagedUsageSnapshot & { status: string }> {
      requireObservation(scope)
      const saved = await binding(scope, "usage")
      const turn = await api.turns.retrieve(id(turnId), { session_id: saved.sessionId }, options)
      if (turn.session_id !== saved.sessionId || turn.id !== turnId || turn.subagent_id !== null) throw new Error("Managed turn response mismatch")
      if (!turnStatuses.has(turn.status)) throw new Error("Managed turn status unavailable")
      await boundary.authorize(scope, "usage")
      // SDK declarations do not validate or strip wire JSON. Only numeric token
      // fields may cross the usage-only boundary after source access is revoked.
      const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null
      const usage: ManagedUsageSnapshot["usage"] = turn.usage == null ? null : {
        input_tokens: count(turn.usage.input_tokens), input_tokens_details: { cached_tokens: count(turn.usage.input_tokens_details?.cached_tokens) },
        output_tokens: count(turn.usage.output_tokens), output_tokens_details: { reasoning_tokens: count(turn.usage.output_tokens_details?.reasoning_tokens) },
        total_tokens: count(turn.usage.total_tokens),
      }
      return { sessionId: saved.sessionId, turnId, status: turn.status, retrievedAt: new Date().toISOString(),
        usage, certainty: usage === null ? "unknown" : "provisional" }
    },
    /** One bounded metadata page. Overflow/children fail closed; no auto-pagination. */
    async listRootTurns(scope: ManagedSessionScope) {
      requireObservation(scope)
      const saved = await binding(scope, "usage")
      const maximum = scope.configurationVersion === managedCancellationRequalification.version ? 1 : 3
      const page = await api.turns.list(saved.sessionId, { limit: maximum + 1, order: "asc" }, options)
      if (page.has_more || page.data.length > maximum || page.data.some(turn => turn.session_id !== saved.sessionId || turn.subagent_id !== null || !turnStatuses.has(turn.status)))
        throw new Error("Unexpected managed turn inventory")
      await boundary.authorize(scope, "usage")
      return page.data.map(turn => ({ turnId: id(turn.id), status: turn.status }))
    },
    /** Separate exact-session approval; neither cancellation nor expiry grants it.
     * Public removal is not physical erasure, settlement or proof of zero cost. */
    async cleanup(scope: ManagedSessionScope, approval: ManagedCleanupApproval) {
      requireFullEvaluation(scope)
      if (scope.configurationVersion === managedDocumentedQualification.version) throw new Error("Qualification does not authorize deletion")
      const saved = await binding(scope, "usage")
      if (!boundary.authorizeCleanup || approval.purpose !== "delete_saved_synthetic_session" || !approval.approvalReference.trim()
        || approval.runId !== scope.runId || approval.sessionId !== saved.sessionId) throw new Error("Separate saved-session cleanup approval required")
      await boundary.authorizeCleanup(scope, approval)
      const session = await api.retrieve(saved.sessionId, options)
      const turns = await api.turns.list(saved.sessionId, { limit: 4, order: "asc" }, options)
      if (session.id !== saved.sessionId || !["idle", "failed"].includes(session.status) || session.required_actions.length !== 0
        || turns.has_more || turns.data.length === 0 || turns.data.length > 3
        || turns.data.some(turn => turn.session_id !== saved.sessionId || turn.subagent_id !== null || !["completed", "failed", "cancelled"].includes(turn.status)))
        throw new Error("Managed session termination unverified")
      await boundary.authorizeCleanup(scope, approval)
      const deleted = await api.delete(saved.sessionId, options)
      if (deleted.id !== saved.sessionId || deleted.deleted !== true || deleted.object !== "agent.session.deleted")
        throw new Error("Managed deletion acknowledgment unavailable")
      try { await api.retrieve(saved.sessionId, options) }
      catch (error) {
        if (error instanceof OpenAI.APIError && error.status === 404) return { publicRemovalVerified: true as const, reconciliationRequired: true as const }
        throw new Error("Managed deletion verification unavailable")
      }
      throw new Error("Managed session remains retrievable")
    },
    /** Recover pending calls from current required_actions, never historical items. */
    async answerFunction(scope: ManagedSessionScope, operationId: string, reference: Pick<ManagedFunctionCall, "turn_id" | "call_id">) {
      requireFullEvaluation(scope)
      id(operationId)
      const saved: ManagedSessionBinding = await binding(scope, "function")
      const session = await api.retrieve(saved.sessionId, options)
      if (session.id !== saved.sessionId) throw new Error("Managed session response mismatch")
      if (session.required_actions.length !== 1) throw new Error("Unexpected managed required actions")
      const action = session.required_actions.find((entry): entry is ManagedFunctionCall => entry.type === "function_call" && entry.turn_id === reference.turn_id && entry.call_id === reference.call_id)
      if (!action) throw new Error("Managed function is no longer pending")
      await admit(scope, { operationId, kind: "function", sessionId: saved.sessionId, turnId: action.turn_id, callId: action.call_id, payloadHash: hash({ sessionId: saved.sessionId, action }) })
      await boundary.authorize(scope, "function")
      const expected = executeManagedSyntheticProbe({ binding: dataBinding(scope, saved.sessionId), name: action.name, arguments: action.arguments }, await boundary.readDataAuthority(scope))
      const result = await boundary.executeFunction(saved, action, operationId)
      if (!result.success || result.output !== JSON.stringify(expected)) throw new Error("Managed synthetic result mismatch")
      await boundary.authorize(scope, "function")
      await dataAccess(scope, saved.sessionId)
      await dispatch(scope, operationId, saved.sessionId, () => api.events.create(saved.sessionId, {
        events: [{ type: "agent.session.input.tool_result", turn_id: action.turn_id, call_id: action.call_id, ...result }],
      }, options).withResponse())
    },
    /** Stop-only authorization can survive revoked source access. HTTP202 is an
     * accepted request, not terminal cancellation or immediate cost cessation.
     */
    async cancel(scope: ManagedSessionScope, operationId: string) {
      const saved = await binding(scope, "cancel")
      await admit(scope, { operationId: id(operationId), kind: "cancel", payloadHash: hash({ sessionId: saved.sessionId, action: "cancel" }) })
      await dispatch(scope, id(operationId), saved.sessionId, () => api.events.create(saved.sessionId, {
        events: [{ type: "agent.session.input.cancel" }],
      }, options).withResponse(), requestId => diagnostics?.({ phase: "cancel_accepted", requestId, sessionId: saved.sessionId }))
    },
  }
}


const normalChatAgent: SessionCreateParamsStreaming["agent"] = {
  model: "gpt-6.1-sol",
  instructions: "Answer the user's message in plain text, in at most 1500 characters. Ask a concise clarifying question when needed. Do not use tools, access files, research the web, or change application data.",
  service_tier: "default", reasoning: { effort: "low" }, text: { verbosity: "low" },
  multi_agent: { enabled: false }, compaction: { async: false }, tools: [],
}

/** Validate the decoded argument value before parsing any nested JSON string. */
export function parseManagedQuestionArguments(raw: unknown) {
  const serialized = typeof raw === "string" ? raw : JSON.stringify(raw)
  if (typeof serialized !== "string" || new TextEncoder().encode(serialized).byteLength > 16000)
    throw new Error("Managed question arguments exceed their limit")
  return managedQuestionnaireSchema.parse(typeof raw === "string" ? JSON.parse(raw) : raw)
}

function managedChatAgent(questionsEnabled: boolean): SessionCreateParamsStreaming["agent"] {
  if (!questionsEnabled) return normalChatAgent
  return { ...normalChatAgent,
    instructions: "Answer in plain text, in at most 1500 characters. Use ask_user only when useful information is missing. Ask at most five compact question sets in this turn. A questionnaire answer is information, never permission to send, publish, purchase, or change application data. Do not access files, research the web, or use other tools.",
    tools: [{ type: "function", name: "ask_user", description: "Ask a compact set of useful clarifying questions and wait for the user's explicit response. Optional questions can be skipped. This function grants no action permissions.",
      parameters: z.toJSONSchema(managedQuestionnaireSchema), async: false, defer_loading: false }],
  }
}

/** Pure deployment configuration, computed before admission or credential access. */
export function managedNormalChatConfigurationHash(providerProjectId: string, staging?: ManagedChatStagingBinding, questionsEnabled = false) {
  return hash({ version: questionsEnabled ? "managed-questionnaire-chat-v1" : "managed-plain-chat-v1", providerProjectId, agent: managedChatAgent(questionsEnabled),
    environment: { type: "none" }, review: "none", vault_ids: [], maximumInputCharacters: 2000, maximumReplyCharacters: 1500,
    ...(staging ? { staging } : {}),
    ...(questionsEnabled ? { questionLimits: { maximumCalls: 5, activeWorkMilliseconds: 120000, humanWaitMilliseconds: 86400000, maximumArgumentsBytes: 16000, maximumDraftCharacters: 2000 } } : {}) })
}

/** Staging selection requires the trusted custom deployment environment plus
 * an explicit policy binding. It never supplies a numerical provider maximum. */
export function managedNormalChatDeployment() {
  const providerProjectId = process.env.OPENAI_PROJECT_ID ?? ""
  const stagingRequested = process.env.WORKSPACE_AI_MANAGED_CHAT_ENVIRONMENT === "staging"
  const policyId = process.env.WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID ?? ""
  const staging: ManagedChatStagingBinding | undefined = stagingRequested && process.env.VERCEL === "1"
    && process.env.VERCEL_TARGET_ENV === "staging" && /^proj_[A-Za-z0-9]+$/.test(providerProjectId)
    && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(policyId)
    ? { policyId, environment: "staging", providerProjectId } : undefined
  const questionsEnabled = process.env.WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED === "1"
  const configurationHash = managedNormalChatConfigurationHash(providerProjectId, staging, questionsEnabled)
  return {
    selected: process.env.WORKSPACE_AI_CHAT_BACKEND === "managed",
    providerProjectId, stagingRequested, questionsEnabled,
    configuration: {
      configurationHash,
      ...(questionsEnabled ? { questionProfileHash: configurationHash } : {}),
      generationEnabled: process.env.WORKSPACE_AI_MANAGED_CHAT_ENABLED === "1",
      maximumProviderExposureMicrodollars: null, boundEvidence: null, maxCredits: staging ? 0 : 1, memberBillingEnabled: false as const,
      ...(staging ? { staging } : {}),
      tariff: { version: questionsEnabled ? "managed-questionnaire-staging-v1" : staging ? "managed-plain-chat-staging-v1" : "managed-plain-chat-v1-proposed", model: "gpt-6.1-sol", inputMicrodollarsPerMillion: 2_000_000,
        cachedMicrodollarsPerMillion: 100_000, outputMicrodollarsPerMillion: 10_000_000, microdollarsPerCredit: 2_000 },
    },
  }
}

/** Credential loading is deliberately separate from pure policy/configuration. */
export async function loadManagedNormalChatClient(providerProjectId: string) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey || !providerProjectId) throw new Error("Managed chat credentials unavailable")
  return new OpenAI({ apiKey, project: providerProjectId, organization: null, baseURL: "https://api.openai.com/v1",
    maxRetries: 0, timeout: 15_000, logLevel: "off", fetchOptions: { redirect: "error" } })
}

function normalChatUsage(value: unknown) {
  if (!value || typeof value !== "object") return null
  const token = (input: unknown) => typeof input === "number" && Number.isSafeInteger(input) && input >= 0 ? input : null
  const inputTokens = token("input_tokens" in value ? value.input_tokens : null)
  const outputTokens = token("output_tokens" in value ? value.output_tokens : null)
  const details = "input_tokens_details" in value ? value.input_tokens_details : null
  const cachedInputTokens = token(details && typeof details === "object" && "cached_tokens" in details ? details.cached_tokens : null)
  if (inputTokens !== null && cachedInputTokens !== null && cachedInputTokens > inputTokens) return null
  return { inputTokens, outputTokens, cachedInputTokens }
}

/** One production message through the official managed session, using P01's
 * composite transaction port. It never uses the evaluation ledger or loop. */
export async function runManagedNormalChatTurn(input: ManagedNormalChatInput): Promise<ManagedNormalChatResult> {
  const { port } = input, identity = { ...port.identity }, runId = identity.runId, prompt = port.prompt
  const denied = (reason: Extract<ManagedNormalChatResult, { state: "denied" }>["reason"], reserved = false): ManagedNormalChatResult =>
    ({ state: "denied", runId, reason, reserved })
  const unknown = (reserved: boolean): ManagedNormalChatResult => ({ state: "unknown", runId,
    failure: reserved ? "run_interrupted" : "reservation_uncertain", reserved: true })
  if (!prompt.trim() || prompt.length > 2000 || (input.configuration.staging && input.configuration.staging.providerProjectId !== input.providerProjectId)
    || input.configuration.configurationHash !== managedNormalChatConfigurationHash(input.providerProjectId, input.configuration.staging))
    return denied("invalid_request")
  let reserved = false, claimed = false, sessionId: string | null = null, rootTurnId: string | null = null, requestId: string | null = null
  let client: OpenAI | undefined, controller: AbortController | undefined, timer: ReturnType<typeof setTimeout> | undefined
  const stop = new AbortController()
  const read = async () => {
    const authority = await port.readAuthority()
    if (authority.state !== "authorized" || Object.entries(identity).some(([key, value]) => authority.identity[key as keyof typeof identity] !== value)
      || authority.identity.configurationHash !== input.configuration.configurationHash || (sessionId && authority.providerSessionId !== sessionId)
      || (rootTurnId && authority.rootTurnId !== rootTurnId)) throw new Error("Managed chat authority changed")
    return authority
  }
  const cancel = async () => {
    if (!client || client.project !== input.providerProjectId || client.baseURL !== "https://api.openai.com/v1") return
    await stopManagedNormalChatTurn({ port: { state: "managed", runId, cancel: value => port.cancel(value),
      bindStopReceipt: value => port.bindStopReceipt(value) }, operationId: managedNormalChatStopOperationId(runId), providerProjectId: input.providerProjectId,
      loadClient: async () => client! })
  }

  try {
    if (input.signal?.aborted) return denied("admission_closed")
    const admission = await port.reserve(input.configuration)
    if (admission.runId !== runId) return unknown(false)
    if (admission.state === "denied") return denied(admission.reason)
    if (admission.state === "existing") return { state: "existing", runId, reserved: true }
    if (admission.state !== "reserved") return unknown(false)
    reserved = true
    const authority = await read()
    sessionId = authority.providerSessionId
    if (authority.rootTurnId !== null) return unknown(true)
    const knownRoots = new Set("knownRootTurnIds" in authority && Array.isArray(authority.knownRootTurnIds) ? authority.knownRootTurnIds : [])
    const previousRoot = "previousRootTurnId" in authority ? authority.previousRootTurnId : null
    if (identity.parentRunId && (sessionId === null || typeof previousRoot !== "string")) return denied("conversation_changed", true)
    if (!identity.parentRunId && sessionId !== null) return denied("conversation_changed", true)
    if (typeof previousRoot === "string") knownRoots.add(previousRoot)
    if (input.signal?.aborted) return denied("admission_closed", true)
    const claim = await port.claim({ kind: sessionId ? "continue" : "start" })
    if (claim.runId !== runId || claim.state === "unknown") return unknown(true)
    if (claim.state === "existing") return { state: "existing", runId, reserved: true }
    if (claim.state === "denied") return denied(claim.reason, true)
    if (!claim.dispatch) return unknown(true)
    claimed = true
    // A disconnected browser does not reset, replay or cancel an admitted turn.
    timer = setTimeout(() => stop.abort(), 120_000)
    client = await input.loadClient()
    if (!input.providerProjectId || client.project !== input.providerProjectId || client.baseURL !== "https://api.openai.com/v1")
      throw new Error("Managed provider project unavailable")
    await read()
    const options = { maxRetries: 0, timeout: 15_000, signal: stop.signal }
    const api = client.beta.agents.sessions
    let events: AsyncIterable<AgentSessionEvent>
    if (sessionId) {
      const stream = await api.events.stream(sessionId, options)
      controller = stream.controller; events = stream
      await read()
      const sent = await api.events.create(sessionId, { "Idempotency-Key": runId,
        events: [{ type: "agent.session.input.message", input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }] }],
      }, options).withResponse()
      requestId = safeRequestId(sent.request_id)
      if ((await port.bind({ providerSessionId: sessionId, rootTurnId: null, providerRequestId: requestId, transport: "accepted" })).state !== "recorded")
        throw new Error("Managed submission receipt unknown")
    } else {
      const created = await api.create({ agent: normalChatAgent, environment: { type: "none" }, input: prompt,
        review: "none", vault_ids: [], stream: true }, { ...options, headers: { "Idempotency-Key": runId } }).withResponse()
      requestId = safeRequestId(created.request_id); controller = created.data.controller; events = created.data
    }
    let text = "", terminal: "completed" | "failed" | "cancelled" | undefined, usage: ReturnType<typeof normalChatUsage> = null
    for await (const event of events) {
      if (stop.signal.aborted) break
      await read()
      if (event.type === "agent.session.created") {
        if (sessionId && event.session.id !== sessionId) throw new Error("Managed session mismatch")
        sessionId = id(event.session.id)
        if ((await port.bind({ providerSessionId: sessionId, rootTurnId, providerRequestId: requestId, transport: "accepted" })).state !== "recorded")
          throw new Error("Managed session receipt unknown")
      }
      if (!sessionId || ("session_id" in event && event.session_id !== sessionId) || ("session" in event && event.session.id !== sessionId))
        throw new Error("Managed event session mismatch")
      if ("turn" in event && event.turn.subagent_id === null && !knownRoots.has(event.turn.id) && event.type === "agent.session.turn.created") {
        if (event.turn.session_id !== sessionId || (rootTurnId && rootTurnId !== event.turn.id)) throw new Error("Managed root mismatch")
        rootTurnId = id(event.turn.id)
        if ((await port.bind({ providerSessionId: sessionId, rootTurnId, providerRequestId: requestId, transport: "accepted" })).state !== "recorded")
          throw new Error("Managed root receipt unknown")
      }
      if (!rootTurnId || !isManagedTurnEvent(event, sessionId, rootTurnId)) continue
      if (event.type === "agent.session.turn.output_text.delta") {
        if (text.length + event.delta.length > 1500) { await cancel(); return denied("output_too_large", true) }
        text += event.delta
      }
      if (event.type === "agent.session.turn.completed" || event.type === "agent.session.turn.failed" || event.type === "agent.session.turn.cancelled") {
        if (event.turn.session_id !== sessionId) throw new Error("Managed terminal mismatch")
        const expected = event.type === "agent.session.turn.completed" ? "completed" : event.type === "agent.session.turn.cancelled" ? "cancelled" : "failed"
        if (event.turn.status !== expected) throw new Error("Managed terminal status mismatch")
        terminal = expected
        usage = normalChatUsage(event.turn.usage)
        break
      }
    }
    controller?.abort()
    if (!sessionId || !rootTurnId || !terminal || stop.signal.aborted) throw new Error("Managed turn outcome unknown")
    await read()
    const result = await port.complete(terminal === "completed" && text.trim() ? {
      outcome: "succeeded", replyKind: "answer", summary: text, usage, observationSequence: 1, providerSessionId: sessionId, rootTurnId,
    } : { outcome: terminal === "cancelled" ? "canceled" : "failed", replyKind: null, summary: null, usage,
      observationSequence: 1, providerSessionId: sessionId, rootTurnId })
    if (result.runId !== runId || result.state === "unknown") return unknown(true)
    if (result.state === "existing") return { state: "existing", runId, reserved: true }
    return { state: "recorded", runId, snapshot: result.snapshot }
  } catch (error) {
    requestId ??= safeRequestId(error instanceof OpenAI.APIError ? error.requestID : null)
    if (claimed) {
      try { await port.bind({ providerSessionId: sessionId, rootTurnId, providerRequestId: requestId, transport: "unknown" }) } catch { /* Retain the same app UUID. */ }
      try { await cancel() } catch { /* Unknown is never permission to retry. */ }
    }
    return unknown(reserved)
  } finally { clearTimeout(timer); controller?.abort() }
}

/** UUIDv5 identity shared by automatic and reload stops; distinct from create. */
export function managedNormalChatStopOperationId(runId: string) {
  const bytes = createHash("sha1").update(Buffer.from("6ba7b8109dad11d180b400c04fd430c8", "hex"))
    .update(`coach-house:managed-chat:${runId}:stop:v1`).digest()
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString("hex").slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Ownership-only cancellation after reload/disconnect; no prompt or source read.
 * An existing/unknown claim never permits a second provider stop submission. */
export async function stopManagedNormalChatTurn(input: ManagedNormalChatStopInput): Promise<ManagedNormalChatStopResult> {
  const { port } = input, runId = port.runId
  let sessionId: string | null = null, requestId: string | null = null
  try {
    const claim = await port.cancel({ operationId: input.operationId })
    if (claim.runId !== runId || claim.state === "unknown") return { state: "unknown", runId }
    if (claim.state === "existing" || claim.state === "unbound") return { state: claim.state, runId }
    if (!claim.dispatch) return { state: "unknown", runId }
    sessionId = claim.providerSessionId
    const client = await input.loadClient()
    if (!input.providerProjectId || client.project !== input.providerProjectId || client.baseURL !== "https://api.openai.com/v1")
      throw new Error("Managed stop project unavailable")
    const response = await client.beta.agents.sessions.events.create(sessionId, { "Idempotency-Key": input.operationId,
      events: [{ type: "agent.session.input.cancel" }] }, { maxRetries: 0, timeout: 15_000 }).withResponse()
    requestId = safeRequestId(response.request_id)
    const receipt = await port.bindStopReceipt({ operationId: input.operationId, providerSessionId: sessionId,
      providerRequestId: requestId, transport: "accepted" })
    return receipt.state === "recorded" && receipt.runId === runId ? { state: "requested", runId } : { state: "unknown", runId }
  } catch (error) {
    requestId ??= safeRequestId(error instanceof OpenAI.APIError ? error.requestID : null)
    if (sessionId) {
      try { await port.bindStopReceipt({ operationId: input.operationId, providerSessionId: sessionId, providerRequestId: requestId, transport: "unknown" }) }
      catch { /* The original claimed stop remains unresolved. */ }
    }
    return { state: "unknown", runId }
  }
}
