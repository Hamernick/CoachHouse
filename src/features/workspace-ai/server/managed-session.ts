import "server-only"
import OpenAI from "openai"
import { createHash } from "node:crypto"
import type { ManagedApplicationBoundary, ManagedFunctionCall, ManagedProviderObservation, ManagedSessionBinding, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
import { assertManagedSyntheticAccess, executeManagedSyntheticProbe, type ManagedDataBinding } from "./managed-data-boundary"
import { managedEvaluation, managedEvaluationInput, managedEvaluationRequest } from "./managed-evaluation"

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const id = (value: string) => {
  if (!value || value.length > 256) throw new Error("Invalid managed operation identity")
  return value
}

/** Uses the official managed harness. No model loop, automatic dispatch retry,
 * tool scheduler, compactor, application writer, or settlement policy lives here.
 */
export function createManagedSessionAdapter(client: OpenAI, boundary: ManagedApplicationBoundary) {
  const api = client.beta.agents.sessions
  const options = { maxRetries: 0, timeout: 15_000 } as const
  const dataBinding = (scope: ManagedSessionScope, sessionId: string | null): ManagedDataBinding => ({
    actorId: scope.actorId, organizationId: scope.organizationId, conversationId: scope.conversationId,
    configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision, providerSessionId: sessionId,
  })
  async function dataAccess(scope: ManagedSessionScope, sessionId: string | null) {
    if (scope.configurationVersion !== managedEvaluation.version) throw new Error("Managed configuration changed")
    return assertManagedSyntheticAccess(dataBinding(scope, sessionId), await boundary.readDataAuthority(scope))
  }
  async function admit(scope: ManagedSessionScope, operation: Parameters<ManagedApplicationBoundary["admit"]>[1]) {
    const decision = await boundary.admit(scope, operation)
    if (decision?.dispatch !== true) throw new Error("Managed operation already claimed or denied; reconcile before dispatch")
  }
  async function binding(scope: ManagedSessionScope, purpose: "continue" | "read" | "function" | "cancel" | "usage") {
    await boundary.authorize(scope, purpose)
    const metadataOnly = purpose === "cancel" || purpose === "usage"
    const saved = await boundary.readBinding(scope, metadataOnly ? purpose : "read")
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
    send: () => Promise<{ request_id: string | null }>) {
    try {
      const response = await send()
      await boundary.observe(scope, { operationId, sessionId, requestId: response.request_id, state: "accepted" })
    } catch {
      // Keep the reservation and operation identity: transmission/persistence may
      // have succeeded. Retrieve/reconcile; never infer no cost or retry here.
      await boundary.observe(scope, { operationId, sessionId, requestId: null, state: "unknown" })
      throw new Error("Managed submission requires reconciliation")
    }
  }
  return {
    async start(scope: ManagedSessionScope, operationId: string) {
      id(operationId)
      await boundary.authorize(scope, "start")
      await dataAccess(scope, null)
      const request = managedEvaluationRequest(dataBinding(scope, null), await boundary.readDataAuthority(scope))
      await admit(scope, { operationId, kind: "start", payloadHash: hash(request) })
      await boundary.authorize(scope, "start")
      await dataAccess(scope, null)
      let observation: ManagedProviderObservation = { operationId, sessionId: null, requestId: null, state: "unknown" }
      try {
        const { data, request_id } = await api.create(request, options).withResponse()
        observation = { operationId, sessionId: data.id, requestId: request_id, state: "accepted" }
        await boundary.bind(scope, { ...observation, sessionId: data.id })
        await boundary.observe(scope, observation)
        await boundary.authorize(scope, "read")
        await dataAccess(scope, data.id)
        return data
      } catch {
        await boundary.observe(scope, { ...observation, state: "unknown" })
        throw new Error("Managed start requires reconciliation; do not create another session")
      }
    },
    async subscribe(scope: ManagedSessionScope) {
      const saved = await binding(scope, "read")
      const events = await api.events.stream(saved.sessionId, options)
      try { await boundary.authorize(scope, "read"); await dataAccess(scope, saved.sessionId) } catch (error) { events.controller.abort(); throw error }
      return {
        controller: events.controller,
        async *[Symbol.asyncIterator]() {
          try {
            for await (const event of events) {
              await boundary.authorize(scope, "read")
              await dataAccess(scope, saved.sessionId)
              if (("session_id" in event && event.session_id !== saved.sessionId) || ("session" in event && event.session.id !== saved.sessionId))
                throw new Error("Managed event session mismatch")
              yield event
            }
          } finally { events.controller.abort() }
        },
      }
    },
    /** Caller subscribes before sending. Admission durably binds key+payload and
     * serializes turns; active-turn steering is not silently substituted.
     */
    async continue(scope: ManagedSessionScope, operationId: string, fixtureId: "same-session-follow-up" | "cancellation") {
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
    /** Page, not a full-history claim. Keep cursors until hasMore is false.
     * Subscribe/buffer first when composing this into live UI recovery.
     */
    async retrieve(scope: ManagedSessionScope, after?: string) {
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
      const saved = await binding(scope, "usage")
      const turn = await api.turns.retrieve(id(turnId), { session_id: saved.sessionId }, options)
      if (turn.session_id !== saved.sessionId || turn.id !== turnId || turn.subagent_id !== null) throw new Error("Managed turn response mismatch")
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
    /** Recover pending calls from current required_actions, never historical items. */
    async answerFunction(scope: ManagedSessionScope, operationId: string, reference: Pick<ManagedFunctionCall, "turn_id" | "call_id">) {
      id(operationId)
      const saved: ManagedSessionBinding = await binding(scope, "function")
      const session = await api.retrieve(saved.sessionId, options)
      if (session.id !== saved.sessionId) throw new Error("Managed session response mismatch")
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
      }, options).withResponse())
    },
  }
}
