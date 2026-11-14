import "server-only"
import { z } from "zod"
import type OpenAI from "openai"
import { managedAiAccounting, type ManagedUsageObservation } from "@/features/ai-credits/accounting"
import type { AiRateCard } from "@/features/ai-credits"
import type { ManagedApplicationBoundary, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
import { executeManagedSyntheticProbe, type ManagedDataBinding } from "./managed-data-boundary"
import { createManagedSessionAdapter } from "./managed-session"

const storedBinding = z.object({
  runId: z.uuid(), actorId: z.uuid(), organizationId: z.uuid(), conversationId: z.uuid(),
  configurationVersion: z.string(), accessRevision: z.string(), configurationHash: z.string(), sessionId: z.string().nullable(),
})
const readback = z.object({ binding: storedBinding, admissionOpen: z.boolean().optional() })

type ManagedHarnessInput = {
  /** Identity must come from the existing authenticated server context. No route
   * or client action exposes this factory; SQL independently verifies it. */
  scope: ManagedSessionScope
  configurationHash: string
  tariff: AiRateCard
  client: OpenAI
}

/** Concrete M1a-only bridge into the existing operation ledger. SQL owns claims,
 * receipts, authority and liability. No in-memory lock, retry or alternate ledger.
 */
export function createManagedEvaluationHarness(input: ManagedHarnessInput) {
  const common = { operationId: input.scope.runId, actorId: input.scope.actorId, organizationId: input.scope.organizationId }
  async function read(metadataOnly = false) {
    const result = readback.parse(await managedAiAccounting({ ...common, action: metadataOnly ? "read_stop" : "read" }))
    for (const key of ["runId", "actorId", "organizationId", "conversationId"] as const) {
      if (result.binding[key] !== input.scope[key]) throw new Error("Managed durable identity mismatch")
    }
    if (!metadataOnly && (result.binding.configurationHash !== input.configurationHash ||
      result.binding.configurationVersion !== input.scope.configurationVersion || result.binding.accessRevision !== input.scope.accessRevision))
      throw new Error("Managed durable configuration mismatch")
    return result
  }
  const dataBinding = (binding: z.infer<typeof storedBinding>): ManagedDataBinding => ({
    actorId: binding.actorId, organizationId: binding.organizationId, conversationId: binding.conversationId,
    configurationVersion: binding.configurationVersion, accessRevision: binding.accessRevision, providerSessionId: binding.sessionId,
  })
  const boundary: ManagedApplicationBoundary = {
    async authorize(_scope, purpose) {
      const current = await read(purpose === "cancel" || purpose === "usage")
      if (["start", "continue", "function"].includes(purpose) && current.admissionOpen !== true)
        throw new Error("Managed admission closed")
    },
    async readDataAuthority() {
      const current = await read()
      return { binding: dataBinding(current.binding), accessAllowed: true }
    },
    async readBinding(_scope, purpose) {
      const { binding } = await read(purpose === "cancel" || purpose === "usage")
      if (!binding.sessionId) throw new Error("Managed provider session not bound")
      return { ...binding, sessionId: binding.sessionId }
    },
    async admit(_scope, operation) {
      if (operation.kind === "start" && operation.payloadHash !== input.configurationHash) throw new Error("Managed request configuration mismatch")
      const result = await managedAiAccounting(operation.kind === "cancel"
        ? { ...common, action: "cancel", attemptId: operation.operationId }
        : operation.kind === "function" ? { ...common, action: "claim", attemptId: operation.operationId, kind: "function", payloadHash: operation.payloadHash,
          sessionId: operation.sessionId, turnId: operation.turnId, callId: operation.callId }
        : { ...common, action: "claim", attemptId: operation.operationId, kind: operation.kind, payloadHash: operation.payloadHash,
        })
      return z.object({ dispatch: z.boolean() }).parse(result)
    },
    async bind(_scope, observation) {
      await managedAiAccounting({ ...common, action: "bind", attemptId: observation.operationId, sessionId: observation.sessionId })
    },
    async observe(_scope, observation) {
      await managedAiAccounting({ ...common, action: "transport", attemptId: observation.operationId,
        state: observation.state, requestId: observation.requestId, sessionId: observation.sessionId })
    },
    async executeFunction(binding, call, attemptId) {
      const current = await read()
      const probe = executeManagedSyntheticProbe({ binding: dataBinding(current.binding), name: call.name, arguments: call.arguments },
        { binding: dataBinding(current.binding), accessAllowed: true })
      const output = JSON.stringify(probe)
      await managedAiAccounting({ ...common, action: "function_result", attemptId, sessionId: binding.sessionId,
        turnId: call.turn_id, callId: call.call_id, output })
      return { success: true, output }
    },
  }
  const adapter = createManagedSessionAdapter(input.client, boundary)
  return {
    subscribe: adapter.subscribe,
    continue: adapter.continue,
    retrieve: adapter.retrieve,
    answerFunction: adapter.answerFunction,
    cancel: adapter.cancel,
    async start(scope: ManagedSessionScope, attemptId: string) {
      if (JSON.stringify(scope) !== JSON.stringify(input.scope)) throw new Error("Managed harness scope mismatch")
      await managedAiAccounting({ ...common, action: "reserve", configurationHash: input.configurationHash, tariff: input.tariff,
        scope: { conversationId: scope.conversationId, configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision } })
      return adapter.start(scope, attemptId)
    },
    async bindTurn(attemptId: string, turnId: string) {
      const { binding } = await read(true)
      if (!binding.sessionId) throw new Error("Managed provider session not bound")
      await managedAiAccounting({ ...common, action: "bind", attemptId, sessionId: binding.sessionId, turnId })
    },
    /** Allocate the observation ticket durably BEFORE the provider GET. Lost or
     * repeated requests consume the existing bounded retrieval allowance. */
    async observeUsage(attemptId: string, turnId: string, observationId: string) {
      const { binding } = await read(true)
      if (!binding.sessionId) throw new Error("Managed provider session not bound")
      const identity = { ...common, attemptId, sessionId: binding.sessionId, turnId, observationId }
      const ticket = z.object({ retrieve: z.boolean(), sequence: z.number().int().positive().optional() }).parse(
        await managedAiAccounting({ ...identity, action: "retrieve" }))
      if (!ticket.retrieve || ticket.sequence === undefined) return { retrieved: false }
      const snapshot = await adapter.retrieveTurn(input.scope, turnId)
      const observation = managedUsageObservation({ operationId: input.scope.runId, sequence: ticket.sequence,
        model: input.tariff.model, tariffVersion: input.tariff.version }, snapshot)
      await managedAiAccounting({ ...identity, action: "observe", observation })
      return { retrieved: true, snapshot }
    },
  }
}

/** Provider token categories are normalized once; no session aggregate, raw
 * output, error text, reasoning text or invented provider revision is retained. */
export function managedUsageObservation(identity: Pick<ManagedUsageObservation, "operationId" | "sequence" | "model" | "tariffVersion">,
  snapshot: ManagedUsageSnapshot & { status: string }): ManagedUsageObservation {
  const outcomes: Record<string, ManagedUsageObservation["outcome"]> = {
    queued: "running", in_progress: "running", waiting: "running", completed: "succeeded", failed: "failed", cancelled: "canceled",
  }
  const outcome = outcomes[snapshot.status]
  if (!outcome) throw new Error("Managed usage outcome unavailable")
  return { ...identity, sessionId: snapshot.sessionId, turnId: snapshot.turnId, provider: "openai", scope: "root_turn",
    retrievedAt: snapshot.retrievedAt, outcome,
    usage: snapshot.usage === null ? null : { inputTokens: snapshot.usage.input_tokens ?? null,
      cachedInputTokens: snapshot.usage.input_tokens_details?.cached_tokens ?? null, outputTokens: snapshot.usage.output_tokens ?? null } }
}
