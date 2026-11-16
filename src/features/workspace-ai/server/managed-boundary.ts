import "server-only"
import { z } from "zod"
import { createHash } from "node:crypto"
import type OpenAI from "openai"
import { MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, type ManagedCancellationRequalificationAuthorization, managedAiAccounting, type ManagedAccountingCommand, type ManagedUsageObservation, type ManagedEvaluationException, type ManagedDocumentedCreateAuthorization, type ManagedDocumentedQualificationAuthorization, MANAGED_DOCUMENTED_QUALIFICATION_LIMITS } from "@/features/ai-credits/accounting"
import type { AiRateCard } from "@/features/ai-credits"
import type { ManagedEventDiagnosticPort, ManagedApplicationBoundary, ManagedCleanupApproval, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
import { executeManagedSyntheticProbe, type ManagedDataBinding } from "./managed-data-boundary"
import { managedCancellationRequalification, managedDocumentedCreate, managedDocumentedQualification, managedEvaluation } from "./managed-evaluation"
import { createManagedSessionAdapter } from "./managed-session"

const storedBinding = z.object({
  runId: z.uuid(), actorId: z.uuid(), organizationId: z.uuid(), conversationId: z.uuid(),
  configurationVersion: z.string(), accessRevision: z.string(), configurationHash: z.string(), sessionId: z.string().nullable(),
})
const diagnosticProfile = z.object({ purpose: z.literal("create_only"), retainedRunId: z.string().min(1),
  retainedAuthorizationId: z.string().min(1), retainedConfigurationHash: z.string().min(1), acceptedConcurrentUnknownExposure: z.literal(true) }).strict()
const retainedReference = z.object({ runId: z.string().min(1), authorizationId: z.string().min(1), configurationHash: z.string().min(1) }).strict()
const retainedPair = z.object({ original: retainedReference, diagnostic: retainedReference, acceptedAggregateUnknownExposure: z.literal(true) }).strict()
const retainedRuns = z.object({ original: retainedReference, diagnostic: retainedReference,
  documentedCreate: retainedReference.extend({ providerSessionId: z.string().min(1) }).strict(),
  acceptedAggregateUnknownExposure: z.literal(true), acceptedPotentialConcurrentExpense: z.literal(true) }).strict()
const qualificationLimits = z.custom<typeof MANAGED_DOCUMENTED_QUALIFICATION_LIMITS>(value => typeof value === "object" && value !== null
  && Object.keys(value).length === Object.keys(MANAGED_DOCUMENTED_QUALIFICATION_LIMITS).length
  && Object.entries(MANAGED_DOCUMENTED_QUALIFICATION_LIMITS).every(([key, expected]) => (value as Record<string, unknown>)[key] === expected))
const hashedReference = retainedReference.extend({ wholeRowSha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
const retainedFour = z.object({ original: hashedReference, diagnostic: hashedReference,
  documentedCreate: hashedReference.extend({ providerSessionId: z.string().min(1) }).strict(),
  fullQualification: hashedReference.extend({ providerSessionId: z.string().min(1) }).strict(),
  acceptedAggregateUnknownExposure: z.literal(true), acceptedPotentialConcurrentExpense: z.literal(true) }).strict()
const cancellationLimits = z.custom<typeof MANAGED_CANCELLATION_REQUALIFICATION_LIMITS>(value => typeof value === "object" && value !== null
  && Object.keys(value).length === Object.keys(MANAGED_CANCELLATION_REQUALIFICATION_LIMITS).length
  && Object.entries(MANAGED_CANCELLATION_REQUALIFICATION_LIMITS).every(([key, expected]) => (value as Record<string, unknown>)[key] === expected))
const authorizationBase = z.object({ id: z.string(), approvalReference: z.string().nullable(),
  providerProjectId: z.string().nullable(), deadlineAt: z.string() })
const legacyAuthorization = authorizationBase.extend({ absentSessionThresholdAccepted: z.never().optional(), retainedPair: z.never().optional(), retainedRuns: z.never().optional(), limits: z.never().optional() })
const authorization = z.discriminatedUnion("mode", [
  authorizationBase.extend({ mode: z.literal("synthetic_cancellation_requalification_once"), sessionSpendThresholdCents: z.null(),
    absentSessionThresholdAccepted: z.literal(true), retainedRuns: retainedFour, limits: cancellationLimits,
    diagnostic: z.never().optional(), retainedPair: z.never().optional() }),
  legacyAuthorization.extend({ mode: z.literal("proven_bound"), diagnostic: z.never().optional() }),
  legacyAuthorization.extend({ mode: z.literal("synthetic_one_test_exception"), diagnostic: diagnosticProfile.optional() }),
  authorizationBase.extend({ mode: z.literal("synthetic_documented_create_once"), sessionSpendThresholdCents: z.null(),
    absentSessionThresholdAccepted: z.literal(true), retainedPair, diagnostic: z.never().optional(), retainedRuns: z.never().optional(), limits: z.never().optional() }),
  authorizationBase.extend({ mode: z.literal("synthetic_documented_qualification_once"), sessionSpendThresholdCents: z.null(),
    absentSessionThresholdAccepted: z.literal(true), retainedRuns, limits: qualificationLimits, diagnostic: z.never().optional(), retainedPair: z.never().optional() }),
])
type ExpectedAuthorization = Pick<ManagedCancellationRequalificationAuthorization, "mode" | "id" | "approvalReference" | "providerProjectId" | "deadlineAt" | "sessionSpendThresholdCents" | "absentSessionThresholdAccepted" | "retainedRuns" | "limits">
  | Pick<ManagedDocumentedQualificationAuthorization, "mode" | "id" | "approvalReference" | "providerProjectId" | "deadlineAt" | "sessionSpendThresholdCents" | "absentSessionThresholdAccepted" | "retainedRuns" | "limits">
  | Pick<ManagedEvaluationException, "id" | "approvalReference" | "providerProjectId" | "deadlineAt" | "diagnostic">
  | Pick<ManagedDocumentedCreateAuthorization, "mode" | "id" | "approvalReference" | "providerProjectId" | "deadlineAt" | "sessionSpendThresholdCents" | "absentSessionThresholdAccepted" | "retainedPair">

/** Compare the authoritative projection before credentials and on every operation. */
export function matchesManagedEvaluationAuthorization(actual: z.infer<typeof authorization> | undefined, expected: ExpectedAuthorization) {
  if (!actual || actual.id !== expected.id || actual.approvalReference !== expected.approvalReference
    || actual.providerProjectId !== expected.providerProjectId || Date.parse(actual.deadlineAt) !== expected.deadlineAt) return false
  if ("mode" in expected && expected.mode === "synthetic_cancellation_requalification_once") {
    return actual.mode === expected.mode && actual.sessionSpendThresholdCents === null && expected.sessionSpendThresholdCents === null
      && actual.absentSessionThresholdAccepted === true && expected.absentSessionThresholdAccepted === true
      && cancellationLimits.safeParse(expected.limits).success
      && JSON.stringify(actual.retainedRuns) === JSON.stringify(retainedFour.parse(expected.retainedRuns))
  }
  if ("mode" in expected && expected.mode === "synthetic_documented_qualification_once") {
    return actual.mode === expected.mode && actual.sessionSpendThresholdCents === null && expected.sessionSpendThresholdCents === null
      && actual.absentSessionThresholdAccepted === true && expected.absentSessionThresholdAccepted === true
      && qualificationLimits.safeParse(expected.limits).success
      && JSON.stringify(actual.retainedRuns) === JSON.stringify(retainedRuns.parse(expected.retainedRuns))
  }
  if ("mode" in expected && expected.mode === "synthetic_documented_create_once") {
    return actual.mode === expected.mode && actual.sessionSpendThresholdCents === null && expected.sessionSpendThresholdCents === null
      && actual.absentSessionThresholdAccepted === true && expected.absentSessionThresholdAccepted === true
      && JSON.stringify(actual.retainedPair) === JSON.stringify(retainedPair.parse(expected.retainedPair))
  }
  return actual.mode === "synthetic_one_test_exception"
    && JSON.stringify(actual.diagnostic) === JSON.stringify("diagnostic" in expected && expected.diagnostic ? diagnosticProfile.parse(expected.diagnostic) : undefined)
}
const readback = z.object({ binding: storedBinding, admissionOpen: z.boolean().optional(), authorization: authorization.optional(),
  attempts: z.array(z.object({ attemptId: z.string(), kind: z.string(), payloadHash: z.string(), startedAt: z.string().nullable(),
    turnId: z.string().nullable(), outcome: z.string() })).optional() })

export type ManagedAccountingPort = (command: ManagedAccountingCommand) => Promise<unknown>
type LedgerInput = { scope: ManagedSessionScope; configurationHash: string; tariff: AiRateCard }

/** Operator must supply a guarded isolated-local RPC port. No ambient DB fallback. */
export function createManagedEvaluationLedger(input: LedgerInput, accounting: ManagedAccountingPort) {
  const common = { operationId: input.scope.runId, actorId: input.scope.actorId, organizationId: input.scope.organizationId }
  return {
    async reserve() {
      const scope = input.scope
      return accounting({ ...common, action: "reserve", configurationHash: input.configurationHash, tariff: input.tariff,
        scope: { conversationId: scope.conversationId, configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision } })
    },
    async read(metadataOnly = false) {
      const result = readback.parse(await accounting({ ...common, action: metadataOnly ? "read_stop" : "read" }))
      for (const key of ["runId", "actorId", "organizationId", "conversationId"] as const) {
        if (result.binding[key] !== input.scope[key]) throw new Error("Managed durable identity mismatch")
      }
      if (!metadataOnly && (result.binding.configurationHash !== input.configurationHash ||
        result.binding.configurationVersion !== input.scope.configurationVersion || result.binding.accessRevision !== input.scope.accessRevision))
        throw new Error("Managed durable configuration mismatch")
      return result
    },
  }
}

/** One qualification's HTTP ceilings. Durable SQL tickets remain authoritative;
 * this transport guard never retries, starts work, or creates a second ledger. */
export function createManagedQualificationTransport(input: LedgerInput & {
  accounting: ManagedAccountingPort; authorization: ManagedDocumentedQualificationAuthorization | ManagedCancellationRequalificationAuthorization
}) {
  const ledger = createManagedEvaluationLedger(input, input.accounting)
  const cancellation = input.authorization.mode === "synthetic_cancellation_requalification_once"
  const limits = cancellation ? MANAGED_CANCELLATION_REQUALIFICATION_LIMITS : MANAGED_DOCUMENTED_QUALIFICATION_LIMITS
  const caps = { create: limits.maximumCreates, input: limits.maximumUserInputs, function: limits.maximumFunctionOutputs,
    cancel: limits.maximumCancels, events: limits.maximumEventStreams, root_list: limits.maximumRootLists,
    session: limits.maximumSessionGets, history: limits.maximumHistoryGets, usage: limits.maximumUsageGetsPerTurn * limits.maximumAdmittedTurns }
  type Kind = keyof typeof caps
  const used: Record<Kind, number> = { create: 0, input: 0, function: 0, cancel: 0, events: 0, root_list: 0, session: 0, history: 0, usage: 0 }
  const usageByTurn = new Map<string, number>()
  let attached = false
  const counts = () => ({ ...used, total: Object.values(used).reduce((a, b) => a + b, 0) })
  return {
    counts,
    assertAttached() { if (!attached) throw new Error("Qualification transport guard required") },
    wrapFetch(fetch: typeof globalThis.fetch): typeof globalThis.fetch {
      if (attached) throw new Error("Qualification transport already attached")
      attached = true
      return async (request, options) => {
        const url = new URL(typeof request === "string" ? request : request instanceof URL ? request.href : request.url)
        const method = (options?.method ?? "GET").toUpperCase(), headers = new Headers(options?.headers)
        if (url.origin !== "https://api.openai.com" || url.hash || headers.get("openai-project") !== input.authorization.providerProjectId
          || headers.get("openai-beta") !== "agents=v1") throw new Error("Qualification transport scope denied")
        const body = options?.body == null ? null : typeof options.body === "string" ? JSON.parse(options.body) : undefined
        const event = body?.events?.length === 1 ? body.events[0]?.type : undefined
        const isCancel = method === "POST" && event === "agent.session.input.cancel"
        const isUsage = method === "GET" && /\/turns\/[^/]+$/.test(url.pathname)
        const current = await ledger.read(isCancel || isUsage)
        if (!matchesManagedEvaluationAuthorization(current.authorization, input.authorization)) throw new Error("Qualification authority changed")
        const sessionId = current.binding.sessionId, base = `/v1/agents/sessions/${sessionId}`
        let kind: Kind
        if (method === "POST") {
          if (url.search || !body) throw new Error("Qualification request denied")
          if (url.pathname === "/v1/agents/sessions" && sessionId === null
            && createHash("sha256").update(String(options?.body)).digest("hex") === input.configurationHash) kind = "create"
          else if (sessionId && url.pathname === `${base}/events` && event === "agent.session.input.message") kind = "input"
          else if (sessionId && url.pathname === `${base}/events` && event === "agent.session.input.tool_result") kind = "function"
          else if (sessionId && url.pathname === `${base}/events` && isCancel) kind = "cancel"
          else throw new Error("Qualification request denied")
          if (kind !== "cancel" && current.admissionOpen !== true) throw new Error("Qualification admission closed")
        } else if (method === "GET" && sessionId && body === null) {
          if (url.pathname === base && !url.search) kind = "session"
          else if (url.pathname === `${base}/events` && !url.search) kind = "events"
          else if (url.pathname === `${base}/turns` && url.searchParams.get("limit") === (cancellation ? "2" : "4") && url.searchParams.get("order") === "asc"
            && [...url.searchParams.keys()].sort().join(",") === "limit,order") kind = "root_list"
          else if (url.pathname === `${base}/items` && url.searchParams.get("limit") === "100" && url.searchParams.get("order") === "asc"
            && [...url.searchParams.keys()].sort().join(",") === "limit,order") kind = "history"
          else if (url.pathname.startsWith(`${base}/turns/`) && /^[A-Za-z0-9_-]{1,200}$/.test(url.pathname.slice(`${base}/turns/`.length)) && !url.search) kind = "usage"
          else throw new Error("Qualification read or pagination denied")
        } else throw new Error("Qualification transport method denied")
        if (kind !== "cancel" && Date.now() >= input.authorization.deadlineAt) throw new Error("Qualification deadline reached")
        const total = counts().total
        if (used[kind] >= caps[kind] || total >= limits.maximumHttpRequests
          || (kind !== "cancel" && total - used.cancel >= limits.maximumHttpRequests - 1)) throw new Error("Qualification HTTP ceiling reached")
        if (kind === "usage") {
          const turnId = url.pathname.split("/").at(-1)!
          if ((!usageByTurn.has(turnId) && usageByTurn.size >= limits.maximumAdmittedTurns)
            || (usageByTurn.get(turnId) ?? 0) >= limits.maximumUsageGetsPerTurn) throw new Error("Qualification turn read ceiling reached")
          usageByTurn.set(turnId, (usageByTurn.get(turnId) ?? 0) + 1)
        }
        const ordinal = ++used[kind] // Nonrefundable even if the SQL ticket or transport is lost.
        if (kind === "events" || kind === "root_list" || kind === "session" || kind === "history") {
          const ticket = z.object({ retrieve: z.boolean(), sequence: z.number().int().positive().optional() }).parse(await input.accounting({
            operationId: input.scope.runId, actorId: input.scope.actorId, organizationId: input.scope.organizationId,
            action: "read_claim", kind, sessionId: sessionId!, observationId: `${input.scope.runId}-read-${kind}-${ordinal}`,
          }))
          if (!ticket.retrieve || ticket.sequence === undefined) throw new Error("Qualification read ticket denied")
        }
        return fetch(request, { ...options, redirect: "error" })
      }
    },
  }
}

type ManagedHarnessInput = {
  /** Identity must come from the existing authenticated server context. No route
   * or client action exposes this factory; SQL independently verifies it. */
  scope: ManagedSessionScope
  configurationHash: string
  tariff: AiRateCard
  client: OpenAI
  accounting?: ManagedAccountingPort
  /** Used only by the separately approved local operator. */
  exception?: ExpectedAuthorization
  eventDiagnostics?: ManagedEventDiagnosticPort
  authorizeCleanup?: (scope: ManagedSessionScope, approval: ManagedCleanupApproval) => Promise<void>
}

/** Concrete M1a-only bridge into the existing operation ledger. SQL owns claims,
 * receipts, authority and liability. No in-memory lock, retry or alternate ledger.
 */
export function createManagedEvaluationHarness(input: ManagedHarnessInput) {
  const accounting = input.accounting ?? managedAiAccounting
  const ledger = createManagedEvaluationLedger(input, accounting)
  const common = { operationId: input.scope.runId, actorId: input.scope.actorId, organizationId: input.scope.organizationId }
  async function read(metadataOnly = false) {
    const result = await ledger.read(metadataOnly)
    if (input.exception) {
      const expected = input.exception, actual = result.authorization
      if (!matchesManagedEvaluationAuthorization(actual, expected)
        || input.client.project !== actual?.providerProjectId || input.client.baseURL !== "https://api.openai.com/v1")
        throw new Error("Managed provider project or exception binding mismatch")
    }
    const cancellation = result.authorization?.mode === "synthetic_cancellation_requalification_once"
    if (cancellation && (!input.exception || !("mode" in input.exception) || input.exception.mode !== "synthetic_cancellation_requalification_once"))
      throw new Error("Cancellation qualification requires its exact operator authorization")
    const qualification = result.authorization?.mode === "synthetic_documented_qualification_once"
    if (qualification && (!input.exception || !("mode" in input.exception) || input.exception.mode !== "synthetic_documented_qualification_once"))
      throw new Error("Documented qualification requires its exact operator authorization")
    const documented = result.authorization?.mode === "synthetic_documented_create_once"
    if (documented && (!input.exception || !("mode" in input.exception) || input.exception.mode !== "synthetic_documented_create_once"))
      throw new Error("Documented create requires its exact operator authorization")
    if (input.scope.configurationVersion !== (cancellation ? managedCancellationRequalification.version : qualification ? managedDocumentedQualification.version : documented ? managedDocumentedCreate.version : managedEvaluation.version))
      throw new Error("Managed authorization configuration mismatch")
    return result
  }
  const dataBinding = (binding: z.infer<typeof storedBinding>): ManagedDataBinding => ({
    actorId: binding.actorId, organizationId: binding.organizationId, conversationId: binding.conversationId,
    configurationVersion: binding.configurationVersion, accessRevision: binding.accessRevision, providerSessionId: binding.sessionId,
  })
  const boundary: ManagedApplicationBoundary = {
    authorizeCleanup: input.authorizeCleanup,
    async authorize(_scope, purpose) {
      const current = await read(purpose === "cancel" || purpose === "usage")
      if (["start", "continue", "function"].includes(purpose) && current.admissionOpen !== true)
        throw new Error("Managed admission closed")
    },
    async readDataAuthority() {
      const current = await read()
      return { binding: dataBinding(current.binding), accessAllowed: true }
    },
    async readEventAuthority() {
      // read(false) is the same current read-purpose authorization used by
      // authorize("read") and readDataAuthority, including project/scope checks.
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
      const result = await accounting(operation.kind === "cancel"
        ? { ...common, action: "cancel", attemptId: operation.operationId }
        : operation.kind === "function" ? { ...common, action: "claim", attemptId: operation.operationId, kind: "function", payloadHash: operation.payloadHash,
          sessionId: operation.sessionId, turnId: operation.turnId, callId: operation.callId }
        : { ...common, action: "claim", attemptId: operation.operationId, kind: operation.kind, payloadHash: operation.payloadHash,
        })
      return z.object({ dispatch: z.boolean() }).parse(result)
    },
    async bind(_scope, observation) {
      await accounting({ ...common, action: "bind", attemptId: observation.operationId, sessionId: observation.sessionId })
    },
    async observe(_scope, observation) {
      await accounting({ ...common, action: "transport", attemptId: observation.operationId,
        state: observation.state, requestId: observation.requestId, sessionId: observation.sessionId })
    },
    async executeFunction(binding, call, attemptId) {
      const current = await read()
      const probe = executeManagedSyntheticProbe({ binding: dataBinding(current.binding), name: call.name, arguments: call.arguments },
        { binding: dataBinding(current.binding), accessAllowed: true })
      const output = JSON.stringify(probe)
      await accounting({ ...common, action: "function_result", attemptId, sessionId: binding.sessionId,
        turnId: call.turn_id, callId: call.call_id, output })
      return { success: true, output }
    },
  }
  const adapter = createManagedSessionAdapter(input.client, boundary, input.eventDiagnostics)
  return {
    subscribe: adapter.subscribe,
    continue: adapter.continue,
    retrieve: adapter.retrieve,
    answerFunction: adapter.answerFunction,
    cancel: adapter.cancel,
    listRootTurns: adapter.listRootTurns,
    cleanup: adapter.cleanup,
    readMetadata: () => read(true),
    /** SQL grants one of two nonrefundable session-metadata tickets. These are
     * never usage observations and do not require a fabricated root turn. */
    async readSessionState(attemptId: string, observationId: string) {
      const current = await read()
      if (!current.binding.sessionId || !(current.authorization?.mode === "synthetic_documented_create_once" || current.authorization?.diagnostic?.purpose === "create_only"))
        throw new Error("Managed create diagnostic binding unavailable")
      const ticket = z.object({ retrieve: z.boolean(), sequence: z.number().int().positive().max(2).optional() }).parse(
        await accounting({ ...common, action: "retrieve", scope: "session_metadata", attemptId,
          sessionId: current.binding.sessionId, observationId }))
      if (!ticket.retrieve || ticket.sequence === undefined) throw new Error("Managed diagnostic metadata ticket unavailable")
      return adapter.readSessionState(input.scope)
    },
    async start(scope: ManagedSessionScope, attemptId: string, onAccepted?: Parameters<typeof adapter.start>[2]) {
      if (JSON.stringify(scope) !== JSON.stringify(input.scope)) throw new Error("Managed harness scope mismatch")
      await ledger.reserve()
      return adapter.start(scope, attemptId, onAccepted)
    },
    async bindTurn(attemptId: string, turnId: string) {
      const { binding } = await read(true)
      if (!binding.sessionId) throw new Error("Managed provider session not bound")
      await accounting({ ...common, action: "bind", attemptId, sessionId: binding.sessionId, turnId })
    },
    /** Allocate the observation ticket durably BEFORE the provider GET. Lost or
     * repeated requests consume the existing bounded retrieval allowance. */
    async observeUsage(attemptId: string, turnId: string, observationId: string) {
      const { binding } = await read(true)
      if (!binding.sessionId) throw new Error("Managed provider session not bound")
      const identity = { ...common, attemptId, sessionId: binding.sessionId, turnId, observationId }
      const ticket = z.object({ retrieve: z.boolean(), sequence: z.number().int().positive().optional() }).parse(
        await accounting({ ...identity, action: "retrieve" }))
      if (!ticket.retrieve || ticket.sequence === undefined) return { retrieved: false }
      const snapshot = await adapter.retrieveTurn(input.scope, turnId)
      const observation = managedUsageObservation({ operationId: input.scope.runId, sequence: ticket.sequence,
        model: input.tariff.model, tariffVersion: input.tariff.version }, snapshot)
      await accounting({ ...identity, action: "observe", observation })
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
