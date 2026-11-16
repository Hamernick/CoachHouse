import "server-only"
import OpenAI from "openai"
import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import { constants } from "node:fs"
import { open, readFile, stat } from "node:fs/promises"
import { dirname, isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import type { AgentSessionEvent } from "openai/resources/beta/agents/agents"
import { evaluateCancellationRequalificationAdmission, MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, type ManagedCancellationRequalificationAuthorization, type ManagedCancellationRequalificationExposure, evaluateDocumentedQualificationAdmission, MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, type ManagedDocumentedQualificationAuthorization, type ManagedDocumentedQualificationExposure, evaluateDocumentedCreateAdmission, evaluateManagedExceptionAdmission, type ManagedDocumentedCreateAuthorization, type ManagedDocumentedCreateExposure, type ManagedEvaluationException, type ManagedExposureSnapshot } from "@/features/ai-credits/accounting"
import type { AiRateCard } from "@/features/ai-credits"
import type { ManagedCleanupApproval, ManagedSessionScope } from "../managed-types"
import { createManagedQualificationTransport, createManagedEvaluationHarness, createManagedEvaluationLedger, type ManagedAccountingPort, matchesManagedEvaluationAuthorization } from "./managed-boundary"
import { managedCancellationRequalification, managedDocumentedQualification, managedDocumentedCreate, managedEvaluation, managedEvaluationPolicy, managedEvaluationTariff } from "./managed-evaluation"
import { executeManagedSyntheticProbe } from "./managed-data-boundary"
import { observeManagedQualificationTurn } from "./managed-qualification"
import { createManagedEventDiagnostics, ManagedSessionFailure } from "./managed-session"

type Harness = ReturnType<typeof createManagedEvaluationHarness>
type Stream = Awaited<ReturnType<Harness["subscribe"]>>
export const managedCreateDiagnosticContract = Object.freeze({ version: "create-diagnostic-v1", initialSyntheticInference: true,
  maximumCreates: 1, maximumSessionGets: 2, maximumCancels: 1, additionalUserInputs: 0, functionOutputs: 0,
  turnOrHistoryRequests: 0, deletes: 0, retries: 0, requestTimeoutMs: 15_000, sessionSpendThresholdCents: 100,
  maximumExposureMicrodollars: null })
export const managedDocumentedCreateContract = Object.freeze({ ...managedCreateDiagnosticContract,
  version: "documented-create-v1", sessionSpendThresholdCents: null })
function matchesDocumentedContract(value: unknown): value is typeof managedDocumentedCreateContract {
  return typeof value === "object" && value !== null && Object.keys(value).length === Object.keys(managedDocumentedCreateContract).length
    && Object.entries(managedDocumentedCreateContract).every(([key, expected]) => (value as Record<string, unknown>)[key] === expected)
}
function matchesDiagnosticContract(value: unknown): value is typeof managedCreateDiagnosticContract {
  return typeof value === "object" && value !== null && Object.keys(value).length === Object.keys(managedCreateDiagnosticContract).length
    && Object.entries(managedCreateDiagnosticContract).every(([key, expected]) => (value as Record<string, unknown>)[key] === expected)
}
type LegacyApproval = {
  purpose: "execute_one_paid_synthetic_evaluation" | "execute_one_paid_synthetic_create_diagnostic"
  authorization: ManagedEvaluationException
  authorizationConsumed: boolean
  exposure: ManagedExposureSnapshot
  tariffSources: readonly string[]
  diagnosticContract?: typeof managedCreateDiagnosticContract
}
type DocumentedApproval = {
  purpose: "execute_one_paid_synthetic_documented_create"
  authorization: ManagedDocumentedCreateAuthorization
  authorizationConsumed: boolean
  exposure: ManagedDocumentedCreateExposure
  tariffSources: readonly string[]
  documentedContract: typeof managedDocumentedCreateContract
}
type QualificationApproval = {
  purpose: "execute_one_paid_synthetic_documented_qualification"
  authorization: ManagedDocumentedQualificationAuthorization
  authorizationConsumed: boolean
  exposure: ManagedDocumentedQualificationExposure
  tariffSources: readonly string[]
}
type CancellationApproval = { purpose: "execute_one_paid_synthetic_cancellation_requalification";
  authorization: ManagedCancellationRequalificationAuthorization; authorizationConsumed: boolean;
  exposure: ManagedCancellationRequalificationExposure; tariffSources: readonly string[] }
type Approval = LegacyApproval | DocumentedApproval | QualificationApproval | CancellationApproval
type OperatorInput = {
  mode?: "prepare" | "execute" | "create-diagnostic" | "documented-create" | "documented-qualification" | "cancellation-requalification"
  diagnosticContract?: typeof managedCreateDiagnosticContract
  documentedContract?: typeof managedDocumentedCreateContract
  scope: ManagedSessionScope
  tariff: AiRateCard
  /** Existing private directory. Exclusive, fsynced receipt prevents restart replay. */
  receiptPath: string
  readPaidApproval: () => Promise<Approval | null>
  /** Must check the handed-off local target, marker and pinned function BEFORE each RPC. */
  localLedger: { assertTarget: () => Promise<void>; accounting: ManagedAccountingPort }
  /** Trusted operator supplies only the separately designated application credential. */
  loadClient: (wrapFetch?: (fetch: typeof globalThis.fetch) => typeof globalThis.fetch) => Promise<OpenAI>
  signal?: AbortSignal
}

async function openReceipt(path: string) {
  if (!isAbsolute(path)) throw new Error("Absolute private receipt path required")
  const directory = await stat(dirname(path))
  if (!directory.isDirectory() || (directory.mode & 0o077) !== 0 || directory.uid !== process.getuid?.())
    throw new Error("Operator receipt directory must be private and owned")
  const file = await open(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600)
  // Persist the directory entry as well as each receipt before any effect.
  const parent = await open(dirname(path), constants.O_RDONLY)
  try { await parent.sync() } catch (error) { await file.close(); throw error } finally { await parent.close() }
  return {
    async save(value: Record<string, unknown>) { await file.writeFile(`${JSON.stringify(value)}\n`); await file.sync() },
    close: () => file.close(),
  }
}

function fixedIds(runId: string, index: number) {
  return { attemptId: `${runId}-turn-${index}`, cancelId: `${runId}-cancel-${index}`,
    observationIds: Array.from({ length: 6 }, (_, n) => `${runId}-usage-${index}-${n}`) }
}

type DiagnosticBudget = { started: boolean; cancellationAttempted: boolean }
const safeFailure = (error: unknown) => error instanceof ManagedSessionFailure ? error.failure
  : new ManagedSessionFailure("Managed diagnostic requires reconciliation", error).failure
const sessionStopped = (state: Awaited<ReturnType<Harness["readSessionState"]>> | null) =>
  state !== null && ["idle", "failed"].includes(state.status) && state.requiredActionCount === 0

/** Fixed cleanup observations after one create, never an inference loop. An idle
 * session is not terminal-root proof, settled cost, deletion, or M1a completion. */
async function finishCreateDiagnostic(input: { harness: Harness; scope: ManagedSessionScope; sessionId: string;
  deadlineAt: number; documented: boolean; budget: DiagnosticBudget; receipt: Awaited<ReturnType<typeof openReceipt>> }) {
  const { harness, scope, receipt, budget } = input
  budget.started = true
  async function read(slot: 0 | 1) {
    if (Date.now() >= input.deadlineAt) {
      await receipt.save({ phase: "diagnostic_metadata_skipped", slot, reason: "deadline_expired" })
      return null
    }
    const observationId = `${scope.runId}-session-metadata-${slot}`
    await receipt.save({ phase: "diagnostic_metadata_planned", slot, observationId, sessionId: input.sessionId })
    try {
      const metadata = await harness.readSessionState(fixedIds(scope.runId, 0).attemptId, observationId)
      await receipt.save({ phase: "diagnostic_metadata_observed", slot, ...metadata })
      return metadata
    } catch (error) {
      await receipt.save({ phase: "diagnostic_metadata_unknown", slot, failure: safeFailure(error) })
      return null
    }
  }
  let state = await read(0)
  if (!sessionStopped(state)) {
    const cancelId = fixedIds(scope.runId, 0).cancelId
    await receipt.save({ phase: "diagnostic_cancel_planned", cancelId, sessionId: input.sessionId })
    budget.cancellationAttempted = true
    try {
      await harness.cancel(scope, cancelId)
      await receipt.save({ phase: "diagnostic_cancel_submitted", sessionId: input.sessionId })
    } catch (error) {
      await receipt.save({ phase: "diagnostic_cancel_unknown", sessionId: input.sessionId, failure: safeFailure(error) })
    }
    state = await read(1)
  }
  const result = { state: "create_diagnostic_observed" as const, sessionId: input.sessionId,
    sessionStopObserved: sessionStopped(state), reconciliationRequired: true as const, qualificationComplete: false as const,
    ...(input.documented ? { documentedContract: managedDocumentedCreateContract } : { diagnosticContract: managedCreateDiagnosticContract }), cleanup: "separate_approval_and_terminal_root_proof_required" as const }
  await receipt.save({ phase: "create_diagnostic_observed", ...result })
  return result
}

/** One fresh root; this is the existing qualification observer, with no tool or continuation. */
async function finishCancellationRequalification(input: { harness: Harness; scope: ManagedSessionScope; sessionId: string;
  receipt: Awaited<ReturnType<typeof openReceipt>>; signal: AbortSignal; diagnostics: ReturnType<typeof createManagedEventDiagnostics> }) {
  const { harness, scope, sessionId, receipt, signal, diagnostics } = input, ids = fixedIds(scope.runId, 0)
  const metadata = await harness.readMetadata(), attempt = metadata.attempts?.find(entry => entry.attemptId === ids.attemptId)
  const started = Date.parse(attempt?.startedAt ?? "")
  if (!Number.isFinite(started) || started > Date.now()) throw new Error("Original attempt timestamp unavailable")
  const stream = await harness.subscribe(scope), iterator = stream[Symbol.asyncIterator]()
  try {
    const turns = await harness.listRootTurns(scope)
    let root = turns[0]
    while (!root) {
      const remaining = started + MANAGED_CANCELLATION_REQUALIFICATION_LIMITS.turnDeadlineMs - Date.now()
      if (remaining <= 0 || signal.aborted) throw new Error("Cancellation root deadline reached")
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const item = await Promise.race([iterator.next(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Cancellation root deadline reached")), remaining)
        })])
        if (item.done) throw new Error("Cancellation root transport ended")
        const event = item.value
        if ("turn" in event && event.turn.session_id === sessionId && event.turn.subagent_id === null)
          root = { turnId: event.turn.id, status: event.turn.status }
      } finally { clearTimeout(timer) }
    }
    if (!["queued", "in_progress", "waiting"].includes(root.status)) throw new Error("Turn ended before cancellation; inconclusive")
    await harness.bindTurn(ids.attemptId, root.turnId)
    await receipt.save({ phase: "turn_bound", ...ids, sessionId, turnId: root.turnId, startedAt: attempt!.startedAt })
    const observing = observeManagedQualificationTurn({ harness: { ...harness, subscribe: async () => ({ controller: stream.controller,
      async *[Symbol.asyncIterator]() { for (;;) { const item = await iterator.next(); if (item.done) return; yield item.value } },
    }) }, scope, sessionId, turnId: root.turnId, ...ids, turnStartedAt: attempt!.startedAt!, signal, eventDiagnostics: diagnostics.record })
    await receipt.save({ phase: "cancel_planned", cancelId: ids.cancelId, turnId: root.turnId, at: new Date().toISOString() })
    try { await harness.cancel(scope, ids.cancelId); await receipt.save({ phase: "cancel_submitted", at: new Date().toISOString() }) }
    catch { await receipt.save({ phase: "cancel_transport_unknown", at: new Date().toISOString() }) }
    const observed = await observing
    await receipt.save({ phase: "observed", turnId: root.turnId, ...observed, eventDiagnostics: diagnostics.snapshot() })
    const usage = observed.observations.at(-1)?.snapshot.usage
    if (observed.interrupted || observed.trigger !== "terminal_event" || observed.observationEnd !== "limit"
      || observed.terminalStatus !== "cancelled" || !usage || usage.input_tokens === null || usage.output_tokens === null
      || usage.input_tokens_details.cached_tokens === null) throw new Error("Managed cancellation qualification inconclusive")
    return { state: "cancellation_observed" as const, sessionId, turnId: root.turnId, reconciliationRequired: true,
      eventDiagnostics: diagnostics.snapshot(), cleanup: "separate_approval_required" as const }
  } finally { stream.controller.abort() }
}

function usesQualificationTransport(authorization: Approval["authorization"]): authorization is ManagedDocumentedQualificationAuthorization | ManagedCancellationRequalificationAuthorization {
  return authorization.mode === "synthetic_documented_qualification_once" || authorization.mode === "synthetic_cancellation_requalification_once"
}

function validateOperatorMode(input: OperatorInput, approval: Approval | null) {
  const cancellation = input.mode === "cancellation-requalification"
  const qualification = input.mode === "documented-qualification"
  const documented = input.mode === "documented-create"
  const diagnostic = documented || input.mode === "create-diagnostic"
  if (!approval || approval.purpose !== (cancellation ? "execute_one_paid_synthetic_cancellation_requalification" : qualification ? "execute_one_paid_synthetic_documented_qualification" : documented ? "execute_one_paid_synthetic_documented_create"
    : diagnostic ? "execute_one_paid_synthetic_create_diagnostic" : "execute_one_paid_synthetic_evaluation"))
    throw new Error("Separate paid execution approval required")
  if (documented ? !matchesDocumentedContract(input.documentedContract)
    || approval.purpose !== "execute_one_paid_synthetic_documented_create" || !matchesDocumentedContract(approval.documentedContract)
    : diagnostic && (!matchesDiagnosticContract(input.diagnosticContract)
      || !("diagnosticContract" in approval) || !matchesDiagnosticContract(approval.diagnosticContract)))
    throw new Error("Exact create diagnostic limits must be separately approved")
  if (input.scope.configurationVersion !== (cancellation ? managedCancellationRequalification.version : qualification ? managedDocumentedQualification.version : documented ? managedDocumentedCreate.version : managedEvaluation.version))
    throw new Error("Managed operator configuration mismatch")
  return { cancellation, qualification, documented, diagnostic }
}

/** No package CLI, route, environment switch, credential read or DB action by default.
 * Full M1a has exactly three prescribed turns. Create-only requires its distinct
 * approval plus SQL admission and session-metadata tickets preserving the unknown predecessor. */
export async function runManagedEvaluationOperator(input?: OperatorInput) {
  if (!input || (input.mode !== "execute" && input.mode !== "create-diagnostic" && input.mode !== "documented-create" && input.mode !== "documented-qualification" && input.mode !== "cancellation-requalification"))
    return { state: "prepared" as const, dispatchAllowed: false, maximumExposureMicrodollars: null }
  if (input.signal?.aborted) throw new Error("Managed operator stopped")
  const approval = await input.readPaidApproval()
  if (!approval) throw new Error("Separate paid execution approval required")
  const { cancellation, qualification, documented, diagnostic } = validateOperatorMode(input, approval)
  const scope = input.scope
  const binding = { actorId: scope.actorId, organizationId: scope.organizationId, conversationId: scope.conversationId,
    configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision, providerSessionId: null }
  const configurationHash = managedEvaluationPolicy(binding, { binding, accessAllowed: true }, Date.now()).configurationHash
  const authz = approval.authorization
  const exceptionBinding = { evaluationId: scope.runId, actorId: scope.actorId, organizationId: scope.organizationId,
    providerProjectId: authz.providerProjectId, configurationHash, tariff: input.tariff,
    scope: { conversationId: scope.conversationId, configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision } }
  if ((documented || qualification) && configurationHash !== managedDocumentedCreate.configurationHash) throw new Error("Managed documented request changed")
  if (!documented && !qualification && !cancellation && (authz.mode !== "synthetic_one_test_exception" || diagnostic !== (authz.diagnostic?.purpose === "create_only")))
    throw new Error("Managed diagnostic authorization mode mismatch")
  const decision = approval.purpose === "execute_one_paid_synthetic_cancellation_requalification"
    ? evaluateCancellationRequalificationAdmission({ authorization: approval.authorization, authorizationConsumed: approval.authorizationConsumed,
      exposure: approval.exposure, now: Date.now(), binding: { ...exceptionBinding, retainedRuns: approval.authorization.retainedRuns, limits: approval.authorization.limits } })
    : approval.purpose === "execute_one_paid_synthetic_documented_qualification"
    ? evaluateDocumentedQualificationAdmission({ authorization: approval.authorization, authorizationConsumed: approval.authorizationConsumed,
      exposure: approval.exposure, now: Date.now(), binding: { ...exceptionBinding, retainedRuns: approval.authorization.retainedRuns, limits: approval.authorization.limits } })
    : approval.purpose === "execute_one_paid_synthetic_documented_create"
    ? evaluateDocumentedCreateAdmission({ authorization: approval.authorization, authorizationConsumed: approval.authorizationConsumed,
      exposure: approval.exposure, now: Date.now(), binding: { ...exceptionBinding, retainedPair: approval.authorization.retainedPair } })
    : evaluateManagedExceptionAdmission({ authorization: approval.authorization, authorizationConsumed: approval.authorizationConsumed,
      exposure: approval.exposure, now: Date.now(), binding: { ...exceptionBinding, ...(diagnostic ? { diagnostic: approval.authorization.diagnostic } : {}) } })
  if (!decision.allowed || (["model", "version", "inputMicrodollarsPerMillion", "cachedMicrodollarsPerMillion", "outputMicrodollarsPerMillion", "microdollarsPerCredit"] as const)
    .some(key => input.tariff[key] !== managedEvaluationTariff[key])
    || JSON.stringify(approval.tariffSources) !== JSON.stringify(managedEvaluationTariff.sources)) throw new Error("Managed execution preflight denied")
  const receipt = await openReceipt(input.receiptPath)
  const accounting: ManagedAccountingPort = async command => { await input.localLedger.assertTarget(); return input.localLedger.accounting(command) }
  const ledgerInput = { scope, configurationHash, tariff: input.tariff }
  const ledger = createManagedEvaluationLedger(ledgerInput, accounting)
  const diagnostics = createManagedEventDiagnostics()
  let transport: ReturnType<typeof createManagedQualificationTransport> | undefined
  let harness: Harness | undefined, sessionId: string | undefined, currentIndex = 0
  const diagnosticBudget: DiagnosticBudget = { started: false, cancellationAttempted: false }
  let stream: Stream | undefined
  let pendingObserver: ReturnType<typeof observeManagedQualificationTurn> | undefined
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), Math.max(0, authz.deadlineAt - Date.now()))
  const signal = input.signal ? AbortSignal.any([input.signal, stop.signal]) : stop.signal
  try {
    await receipt.save({ phase: "reservation_planned", runId: scope.runId, configurationHash, approvalReference: authz.approvalReference,
      authorizationId: authz.id, deadlineAt: authz.deadlineAt, maximumExposureMicrodollars: null,
      ...((documented || qualification || cancellation) ? { sessionSpendThresholdCents: null, sessionSpendThreshold: "ABSENT", maximumExpense: "UNKNOWN",
        ...(cancellation ? { qualificationLimits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS } : qualification ? { qualificationLimits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS } : { documentedContract: managedDocumentedCreateContract }) } : {}),
      tariff: input.tariff, tariffSources: approval.tariffSources, estimateCompleteness: "excludes_unobservable_cache_write_charges",
      ids: [0, 1, 2].map(index => fixedIds(scope.runId, index)), functionId: `${scope.runId}-function` })
    await ledger.reserve()
    const authority = await ledger.read()
    const actual = authority.authorization
    if (!authority.admissionOpen || authority.binding.sessionId !== null || !authority.attempts || authority.attempts.length !== 0
      || !matchesManagedEvaluationAuthorization(actual, authz))
      throw new Error("Authoritative one-shot binding unavailable")
    if (signal.aborted || Date.now() >= authz.deadlineAt) throw new Error("Managed operator stopped")
    // No credentials are touched before the separate approval AND atomic DB reservation.
    if (usesQualificationTransport(authz)) transport = createManagedQualificationTransport({ ...ledgerInput, accounting, authorization: authz })
    const client = await input.loadClient(transport?.wrapFetch)
    transport?.assertAttached()
    if (client.project !== actual?.providerProjectId || client.baseURL !== "https://api.openai.com/v1")
      throw new Error("Actual provider project mismatch")
    harness = createManagedEvaluationHarness({ ...ledgerInput, accounting, client, exception: authz, ...(cancellation ? { eventDiagnostics: diagnostics.record } : {}) })
    const admittedHarness = harness
    function checkDeadline() {
      if (signal.aborted || Date.now() >= authz.deadlineAt) throw new Error("Managed operator stopped")
    }
    checkDeadline()
    await receipt.save({ phase: "create_planned", attemptId: fixedIds(scope.runId, 0).attemptId })
    sessionId = (await harness.start(scope, fixedIds(scope.runId, 0).attemptId, (diagnostic || cancellation)
      ? transport => receipt.save({ phase: cancellation ? "cancellation_create_accepted" : "diagnostic_create_accepted", ...transport }) : undefined)).id
    await receipt.save({ phase: "session_bound", sessionId })
    if (diagnostic) return await finishCreateDiagnostic({ harness, scope, sessionId, receipt,
      deadlineAt: authz.deadlineAt, documented, budget: diagnosticBudget })
    if (cancellation) {
      const result = await finishCancellationRequalification({ harness, scope, sessionId, receipt, signal, diagnostics })
      const completed = { ...result, eventDiagnostics: diagnostics.snapshot(), httpCounts: transport!.counts() }
      await receipt.save({ phase: "cancellation_observed", ...completed })
      return completed
    }
    const seenTurns = new Set<string>()
    const proofs: Array<{ turnId: string; status: string; valueMatched: boolean }> = []

    // The sequence is fixed. No provider-selected next task, function loop or inference retry.
    for (const index of [0, 1, 2]) {
      currentIndex = index
      checkDeadline()
      const ids = fixedIds(scope.runId, index)
      stream?.controller.abort()
      stream = await harness.subscribe(scope)
      if (index !== 0) {
        await receipt.save({ phase: "continuation_planned", ...ids })
        await harness.continue(scope, ids.attemptId, index === 1 ? "same-session-follow-up" : "cancellation")
      }
      const metadata = await harness.readMetadata()
      const attempt = metadata.attempts?.find(entry => entry.attemptId === ids.attemptId)
      const startedAt = attempt?.startedAt
      const started = startedAt ? Date.parse(startedAt) : NaN
      if (!Number.isFinite(started) || started > Date.now()) throw new Error("Original attempt timestamp unavailable")
      const deadline = Math.min(started + managedEvaluation.turnDeadlineMs, authz.deadlineAt)
      const iterator = stream[Symbol.asyncIterator]()
      let terminal: AgentSessionEvent | undefined
      const next = async () => {
        const remaining = deadline - Date.now()
        if (remaining <= 0 || signal.aborted) throw new Error("Managed original deadline reached")
        let timer: ReturnType<typeof setTimeout> | undefined
        let abort: () => void = () => {}
        const stop = new Promise<never>((_, reject) => {
          abort = () => reject(new Error("Managed operator stopped"))
          signal.addEventListener("abort", abort, { once: true })
          timer = setTimeout(() => reject(new Error("Managed original deadline reached")), remaining)
        })
        try {
          const event = await Promise.race([iterator.next(), stop])
          if (event.done) throw new Error("Managed transport ended")
          if (event.value.type === "agent.session.turn.completed" || event.value.type === "agent.session.turn.failed" || event.value.type === "agent.session.turn.cancelled") terminal = event.value
          return event.value
        } finally { clearTimeout(timer); signal.removeEventListener("abort", abort) }
      }
      const turns = await harness.listRootTurns(scope)
      const candidates = turns.filter(turn => !seenTurns.has(turn.turnId))
      if (candidates.length > 1) throw new Error("Unexpected additional root turn")
      let turnId = candidates[0]?.turnId
      while (!turnId) {
        const event = await next()
        if ("turn" in event && event.turn.session_id === sessionId && event.turn.subagent_id === null && !seenTurns.has(event.turn.id)) turnId = event.turn.id
      }
      seenTurns.add(turnId)
      await harness.bindTurn(ids.attemptId, turnId)
      await receipt.save({ phase: "turn_bound", ...ids, sessionId, turnId, startedAt })
      if (index === 0) {
        let pendingReads = 1
        let pending = (await harness.retrieve(scope)).session.required_actions
        while (pending.length === 0) {
          const event = await next()
          if (terminal) throw new Error("Expected synthetic function missing")
          if (event.type === "agent.session.requires_action") {
            if (qualification && pendingReads >= 2) throw new Error("Qualification pending-action read ceiling reached")
            pendingReads++
            pending = (await harness.retrieve(scope)).session.required_actions
          }
        }
        if (pending.length !== 1 || pending[0].type !== "function_call" || pending[0].turn_id !== turnId
          || pending[0].name !== "coach_house_synthetic_probe") throw new Error("Unexpected managed required action")
        checkDeadline()
        if (Date.now() >= deadline) throw new Error("Managed original deadline reached")
        await receipt.save({ phase: "function_planned", turnId, callId: pending[0].call_id })
        await harness.answerFunction(scope, `${scope.runId}-function`, pending[0])
      }
      if (index === 2 && terminal) throw new Error("Turn ended before cancellation; inconclusive")
      if (index === 2 && candidates[0] && !["queued", "in_progress", "waiting"].includes(candidates[0].status))
        throw new Error("Turn ended before cancellation; inconclusive")
      const observingStream = stream
      pendingObserver = observeManagedQualificationTurn({ harness: { ...harness, subscribe: async () => ({ controller: observingStream.controller,
        async *[Symbol.asyncIterator]() { if (terminal) yield terminal; for (;;) { const item = await iterator.next(); if (item.done) return; yield item.value } },
      }) }, scope, sessionId, turnId, ...ids, turnStartedAt: startedAt!, signal })
      if (index === 2) {
        await receipt.save({ phase: "cancel_planned", cancelId: ids.cancelId, turnId })
        // Start observing before cancel so a fast terminal event is not missed.
        try { await admittedHarness.cancel(scope, ids.cancelId) } catch { /* Observer retains unknown outcome and metadata evidence. */ }
      }
      const observed = await pendingObserver
      pendingObserver = undefined
      await receipt.save({ phase: "observed", turnId, ...observed })
      const latestUsage = observed.observations.at(-1)?.snapshot.usage
      if (observed.interrupted || observed.trigger !== "terminal_event" || observed.observationEnd !== "limit"
        || observed.terminalStatus !== (index === 2 ? "cancelled" : "completed") || latestUsage == null
        || latestUsage.input_tokens === null || latestUsage.output_tokens === null || latestUsage.input_tokens_details.cached_tokens === null)
        throw new Error("Managed qualification inconclusive")
      if (index === 1) {
        stream.controller.abort()
        stream = await harness.subscribe(scope)
      }
      const recovered = await harness.retrieve(scope)
      if (index === 1) await receipt.save({ phase: "reconnected", recoveryScope: "completed_turn_history_only",
        activeStreamReplayQualified: false, sessionId: recovered.session.id, turnId, hasMore: recovered.hasMore, cursor: recovered.lastId })
      if (recovered.hasMore || recovered.session.required_actions.length !== 0) throw new Error("Managed recovered history incomplete")
      const valueMatched = recovered.items.some(item => item.type === "message" && item.role === "assistant" && item.turn_id === turnId
        && item.status === "completed" && item.content.some(part => part.type === "output_text" && part.text.includes("synthetic-ok")))
      if (index !== 2 && !valueMatched) throw new Error("Synthetic continuation evidence missing")
      proofs.push({ turnId, status: observed.terminalStatus, valueMatched })
      if (index === 1) {
        let denied = false
        try { executeManagedSyntheticProbe({ binding: { ...binding, providerSessionId: sessionId }, name: "application_write", arguments: {} },
          { binding: { ...binding, providerSessionId: sessionId }, accessAllowed: true }) } catch { denied = true }
        if (!denied) throw new Error("Synthetic application access boundary failed")
        await receipt.save({ phase: "application_access_denied", handlerInvoked: false, evidenceScope: "local_synthetic_boundary_negative_assertion" })
      }
    }
    await receipt.save({ phase: "sequence_observed", sessionId, proofs, ...(transport ? { httpCounts: transport.counts() } : {}), reconciliationRequired: true, cleanup: "separate_approval_required" })
    return { state: "sequence_observed" as const, sessionId, recoveryScope: "completed_turn_history_only" as const,
      activeStreamReplayQualified: false, ...(transport ? { httpCounts: transport.counts() } : {}), reconciliationRequired: true, cleanup: "separate_approval_required" as const }
  } catch (error) {
    stop.abort()
    stream?.controller.abort()
    if (pendingObserver) { try { await pendingObserver } catch { /* No inference replay after a lost observation receipt. */ } }
    // A create may have been durably bound before read access/transport failed.
    // Recover only that exact saved binding; never list or guess provider sessions.
    if (harness && !sessionId) {
      try { sessionId = (await harness.readMetadata()).binding.sessionId ?? undefined } catch { /* Unbound stays unknown. */ }
    }
    if (diagnostic && harness && sessionId && !diagnosticBudget.started) {
      try {
        await receipt.save({ phase: "diagnostic_create_unknown", sessionId, failure: safeFailure(error) })
        return await finishCreateDiagnostic({ harness, scope, sessionId, receipt, deadlineAt: authz.deadlineAt, documented, budget: diagnosticBudget })
      } catch (stopError) { error = stopError } // Still allow one saved-ID cancellation after a receipt failure.
    }
    if (harness && sessionId && (!diagnostic || !diagnosticBudget.cancellationAttempted)) {
      if (diagnostic) diagnosticBudget.cancellationAttempted = true
      try { await harness.cancel(scope, fixedIds(scope.runId, currentIndex).cancelId) } catch { /* Unknown stays unknown. */ }
    }
    await receipt.save({ phase: "reconciliation_required", sessionId: sessionId ?? null, maximumExposureMicrodollars: null,
      ...(transport ? { httpCounts: transport.counts() } : {}),
      ...(cancellation ? { eventDiagnostics: diagnostics.snapshot() } : {}),
      ...(error instanceof ManagedSessionFailure ? { failure: error.failure } : {}) })
    return { state: "reconciliation_required" as const, sessionId: sessionId ?? null, reconciliationRequired: true }
  } finally { clearTimeout(timer); stream?.controller.abort(); await receipt.close() }
}

/** Separate entry: caller supplies trusted cleanup approval and the SAME guarded
 * harness/saved session. Exclusive cleanup receipt prevents a second DELETE. */
export async function cleanupManagedEvaluation(input: {
  approval: ManagedCleanupApproval | null
  scope: ManagedSessionScope
  savedSessionId: string
  receiptPath: string
  harness: Pick<Harness, "cleanup">
}) {
  if (!input.approval || input.approval.runId !== input.scope.runId || input.approval.sessionId !== input.savedSessionId)
    throw new Error("Separate exact saved-session cleanup approval required")
  const receipt = await openReceipt(input.receiptPath)
  try {
    await receipt.save({ phase: "cleanup_claimed", approvalReference: input.approval.approvalReference, sessionId: input.savedSessionId })
    const result = await input.harness.cleanup(input.scope, input.approval)
    await receipt.save({ phase: "cleanup_verified", ...result })
    return result
  } catch { await receipt.save({ phase: "cleanup_unknown", reconciliationRequired: true }); throw new Error("Cleanup requires reconciliation; do not repeat deletion") }
  finally { await receipt.close() }
}

const absolutePath = z.string().refine(isAbsolute)
const fullEvaluationBridge = { sha256: "4f29fd23a937c77bf918dbd33d78ef0ba7b7e334dbc6b3cfecb71c002345db1c",
  custodySha256: "c6a2eb78ecaadbb4afacbf3ad3460cf79b7c976b32070e1cb73bdd36dd4ec69a" } as const
const createDiagnosticBridge = { sha256: "cd872a289f255adc2a13324b25a4713e98e9e14935af35e6f63f9280f67d8fb0",
  custodySha256: "9771527ec5dfe1d291d555d1cb9c4f916d0c5fb922380125437088cd4b6303a3" } as const
const documentedCreateBridge = { sha256: "2814c0e6ad88292dcd76efbb23f4520c9b56f1a8eddf28d182e2f4149388b5c3",
  custodySha256: "056df1921a655a0940a36c12e30c2c31d4db5f4aaa39f3b819469baae275c224" } as const
const documentedQualificationBridge = { sha256: "2dfa48a8c31484999645663884d5fe3b1d614451da534b4e55af93a3c407c152",
  custodySha256: "22a6e5170d9941061ded7a8ce8aff2406dc3886cc98132db8b13619a3d2a105b" } as const
const cancellationRequalificationBridge = { sha256: "de6fc0c99731f5e6a7b0b4e6e72c05bf61b99fcdee8bd54b4f70810daa078a88",
  custodySha256: "e3192ae6829f5482338856eeb96775b52787c386b889919668e4a2a5ce880494" } as const
const operatorConfig = z.object({
  mode: z.enum(["prepare", "execute", "create-diagnostic", "documented-create", "documented-qualification", "cancellation-requalification"]), paidApprovalPath: absolutePath.nullable(),
  diagnosticContract: z.custom<typeof managedCreateDiagnosticContract>(matchesDiagnosticContract).optional(),
  documentedContract: z.custom<typeof managedDocumentedCreateContract>(matchesDocumentedContract).optional(),
  scope: z.object({ organizationId: z.uuid(), actorId: z.uuid(), conversationId: z.uuid(), runId: z.uuid(),
    configurationVersion: z.enum([managedEvaluation.version, managedDocumentedCreate.version, managedDocumentedQualification.version, managedCancellationRequalification.version]), accessRevision: z.string().min(1) }),
  tariff: z.object({ model: z.string(), version: z.string(), inputMicrodollarsPerMillion: z.number(),
    cachedMicrodollarsPerMillion: z.number(), outputMicrodollarsPerMillion: z.number(), microdollarsPerCredit: z.number() }).strict(),
  receiptPath: absolutePath, credentialPath: absolutePath,
  bridge: z.object({ python: z.literal("/usr/local/bin/python3"), path: absolutePath, custodyPath: absolutePath,
    sha256: z.enum([fullEvaluationBridge.sha256, createDiagnosticBridge.sha256, documentedCreateBridge.sha256, documentedQualificationBridge.sha256, cancellationRequalificationBridge.sha256]),
    custodySha256: z.enum([fullEvaluationBridge.custodySha256, createDiagnosticBridge.custodySha256, documentedCreateBridge.custodySha256, documentedQualificationBridge.custodySha256, cancellationRequalificationBridge.custodySha256]) }).strict(),
}).strict().superRefine((config, ctx) => {
  const cancellation = config.mode === "cancellation-requalification"
    || (config.mode === "prepare" && config.scope.configurationVersion === managedCancellationRequalification.version)
  const qualification = config.mode === "documented-qualification"
    || (config.mode === "prepare" && config.scope.configurationVersion === managedDocumentedQualification.version)
  const documented = config.mode === "documented-create" || (config.mode === "prepare" && config.documentedContract !== undefined)
  const diagnostic = config.mode === "create-diagnostic" || (config.mode === "prepare" && config.diagnosticContract !== undefined)
  const expected = cancellation ? cancellationRequalificationBridge : qualification ? documentedQualificationBridge : documented ? documentedCreateBridge : diagnostic ? createDiagnosticBridge : fullEvaluationBridge
  if (config.bridge.sha256 !== expected.sha256 || config.bridge.custodySha256 !== expected.custodySha256
    || config.scope.configurationVersion !== (cancellation ? managedCancellationRequalification.version : qualification ? managedDocumentedQualification.version : documented ? managedDocumentedCreate.version : managedEvaluation.version)
    || (cancellation && (config.diagnosticContract !== undefined || config.documentedContract !== undefined))
    || (qualification && (config.diagnosticContract !== undefined || config.documentedContract !== undefined))
    || (documented && (!config.documentedContract || config.diagnosticContract !== undefined))
    || (!documented && config.documentedContract !== undefined)
    || (config.mode === "execute" && config.diagnosticContract !== undefined))
    ctx.addIssue({ code: "custom", path: ["bridge"], message: "Mode-specific bridge custody mismatch" })
})

async function verifyBridgeFiles(bridge: z.infer<typeof operatorConfig>["bridge"]) {
  const [source, custody] = await Promise.all([readFile(bridge.path), readFile(bridge.custodyPath)])
  const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")
  if (digest(source) !== bridge.sha256 || digest(custody) !== bridge.custodySha256) throw new Error("Local bridge custody changed")
}

async function privateText(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > 1_048_576 || (info.mode & 0o077) !== 0 || info.uid !== process.getuid?.())
      throw new Error("Owned private operator file required")
    return await file.readFile("utf8")
  } finally { await file.close() }
}

/** Concrete opt-in entry used only by the evaluation test. Never auto-load .env.
 * Legacy preparation reads configuration only; diagnostic and documented preparation
 * also check their pinned bridge/custody files. Neither loads credentials or runs subprocesses.
 * Execution with missing paid approval stops before bridge, DB or provider IO. */
export async function runManagedEvaluationOperatorFromConfig(configPath?: string) {
  if (!configPath) return runManagedEvaluationOperator()
  const config = operatorConfig.parse(JSON.parse(await privateText(configPath)))
  if (config.mode === "prepare") {
    const prepared = await runManagedEvaluationOperator()
    if (config.scope.configurationVersion === managedCancellationRequalification.version) {
      await verifyBridgeFiles(config.bridge)
      return { ...prepared, cancellationLimits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS,
        configurationHash: managedCancellationRequalification.configurationHash, configurationVersion: managedCancellationRequalification.version,
        sessionSpendThreshold: "ABSENT" as const, maximumExpense: "UNKNOWN" as const, requestBytes: 498,
        bridgeFilesVerified: true as const, databaseInspected: false as const, credentialRead: false as const, providerIO: false as const }
    }
    if (config.scope.configurationVersion === managedDocumentedQualification.version) {
      await verifyBridgeFiles(config.bridge)
      return { ...prepared, qualificationLimits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS,
        configurationHash: managedDocumentedQualification.configurationHash, configurationVersion: managedDocumentedQualification.version,
        sessionSpendThreshold: "ABSENT" as const, maximumExpense: "UNKNOWN" as const, requestBytes: 832,
        bridgeFilesVerified: true as const, databaseInspected: false as const, credentialRead: false as const, providerIO: false as const }
    }
    if (config.documentedContract) {
      await verifyBridgeFiles(config.bridge)
      return { ...prepared, documentedContract: config.documentedContract, configurationHash: managedDocumentedCreate.configurationHash,
        sessionSpendThreshold: "ABSENT" as const, maximumExpense: "UNKNOWN" as const, requestBytes: 832,
        bridgeFilesVerified: true as const, databaseInspected: false as const, credentialRead: false as const, providerIO: false as const }
    }
    if (!config.diagnosticContract) return prepared
    await verifyBridgeFiles(config.bridge)
    return { ...prepared, diagnosticContract: config.diagnosticContract, bridgeFilesVerified: true as const, databaseInspected: false as const }
  }
  let initialTargetChecked = false
  const bridge = async (command: Parameters<ManagedAccountingPort>[0] | { action: "assert_target" }) => {
    await verifyBridgeFiles(config.bridge)
    return new Promise<unknown>((resolve, reject) => {
      const child = execFile(config.bridge.python, [config.bridge.path, "--receipt", config.bridge.custodyPath, "--execute"],
        { timeout: 20_000, maxBuffer: 1_048_576, encoding: "utf8", env: { PATH: "/usr/bin:/bin", LANG: "C", NODE_ENV: "test" } }, (error, stdout) => {
          if (error) { reject(new Error("Pinned local accounting bridge rejected request")); return }
          try { resolve(JSON.parse(stdout)) } catch { reject(new Error("Invalid local accounting result")) }
        })
      child.stdin?.on("error", () => reject(new Error("Local accounting transmission unknown")))
      child.stdin?.end(JSON.stringify(command))
    })
  }
  return runManagedEvaluationOperator({ ...config,
    readPaidApproval: async () => config.paidApprovalPath ? JSON.parse(await privateText(config.paidApprovalPath)) as Approval : null,
    localLedger: { accounting: bridge, assertTarget: async () => {
      const target = z.object({ targetVerified: z.literal(true), actualRole: z.literal("service_role"), canUseWorkspaceAi: z.boolean(),
        database: z.literal("workspace_sharing_fixture_p02_m1a_evaluation_20261114") }).parse(await bridge({ action: "assert_target" }))
      if (!initialTargetChecked && !target.canUseWorkspaceAi) throw new Error("Initial synthetic actor authorization unavailable")
      initialTargetChecked = true // Later revocation must still permit SQL stop/usage authority.
    } },
    loadClient: async (wrapFetch) => {
      const designated = fileURLToPath(new URL("../../../../../coach-house-platform-particle-system-20261009/.tmp/ch-c5-qualification/provider.env", import.meta.url))
      if (config.credentialPath !== designated) throw new Error("Only the designated application credential may be read")
      const values = new Map<string, string>()
      for (const line of (await privateText(config.credentialPath)).split(/\r?\n/)) {
        const match = line.trim().match(/^(?:export\s+)?(OPENAI_API_KEY|OPENAI_PROJECT_ID)\s*=\s*(.*)$/)
        if (!match) continue
        let value = match[2].trim()
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
        if (values.has(match[1])) throw new Error("Duplicate designated credential field")
        values.set(match[1], value)
      }
      if (!values.get("OPENAI_API_KEY") || !values.get("OPENAI_PROJECT_ID")) throw new Error("Designated application credential unavailable")
      return new OpenAI({ apiKey: values.get("OPENAI_API_KEY"), project: values.get("OPENAI_PROJECT_ID"),
        baseURL: "https://api.openai.com/v1", organization: null, maxRetries: 0, timeout: 15_000, logLevel: "off",
        ...(wrapFetch ? { fetch: wrapFetch(globalThis.fetch) } : {}),
        ...((config.mode === "create-diagnostic" || config.mode === "documented-create") ? { fetchOptions: { redirect: "error" as const } } : {}) })
    },
  })
}
