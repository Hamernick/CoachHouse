import "server-only"
import OpenAI from "openai"
import type { AgentSessionEvent } from "openai/resources/beta/agents/agents"
import { isManagedTurnEvent } from "../managed-types"
import { createHash } from "node:crypto"
import type { ManagedEventDiagnostic, ManagedEventDiagnosticPort, ManagedApplicationBoundary, ManagedCleanupApproval, ManagedFunctionCall, ManagedProviderObservation, ManagedSessionBinding, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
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


export { managedNormalChatConfigurationHash, managedNormalChatDeployment, loadManagedNormalChatClient,
  parseManagedQuestionArguments, runManagedNormalChatTurn, runManagedQuestionResponse,
  managedNormalChatStopOperationId, stopManagedNormalChatTurn } from "./managed-chat-session"
