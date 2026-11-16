import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash } from "node:crypto"
import OpenAI from "openai"
import { MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, type ManagedCancellationRequalificationAuthorization, type ManagedCancellationRequalificationExposure, MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, type ManagedDocumentedQualificationAuthorization, type ManagedDocumentedQualificationExposure, type ManagedDocumentedCreateAuthorization, type ManagedDocumentedCreateExposure, type ManagedAccountingCommand } from "../../src/features/ai-credits/accounting"
import { runManagedEvaluationOperator, runManagedEvaluationOperatorFromConfig, cleanupManagedEvaluation, managedDocumentedCreateContract, managedCreateDiagnosticContract } from "../../src/features/workspace-ai/server/managed-evaluation-operator"
import { managedCancellationRequalification, managedDocumentedQualification, managedDocumentedCreate, managedEvaluation, managedEvaluationPolicy, managedEvaluationRequest, managedEvaluationTariff } from "../../src/features/workspace-ai/server/managed-evaluation"

vi.mock("server-only", () => ({}))
const directories: string[] = []
afterEach(async () => { vi.useRealTimers(); await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
const scope = { organizationId: "11111111-1111-4111-8111-111111111111", actorId: "22222222-2222-4222-8222-222222222222",
  conversationId: "33333333-3333-4333-8333-333333333333", runId: "44444444-4444-4444-8444-444444444444",
  configurationVersion: managedEvaluation.version, accessRevision: "access-1" }
const tariff = { version: managedEvaluationTariff.version, model: managedEvaluationTariff.model,
  inputMicrodollarsPerMillion: 2_000_000, cachedMicrodollarsPerMillion: 100_000, outputMicrodollarsPerMillion: 10_000_000, microdollarsPerCredit: 2_000 }
const dataBinding = { actorId: scope.actorId, organizationId: scope.organizationId, conversationId: scope.conversationId,
  configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision, providerSessionId: null }
const configurationHash = managedEvaluationPolicy(dataBinding, { binding: dataBinding, accessAllowed: true }, 0).configurationHash
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "x-request-id": "req_fixture" } })

const defaultScope = scope
async function fixture(diagnostic = false, scope = diagnostic ? { ...defaultScope, runId: "55555555-5555-4555-8555-555555555555" } : defaultScope) {
  const directory = await mkdtemp(join(tmpdir(), "p02-operator-")); directories.push(directory)
  const authorization = { mode: "synthetic_one_test_exception" as const, id: diagnostic ? "diagnostic-approval-1" : "approval-1", approvalReference: "separate-paid-approval-fixture",
    unknownExpenseAccepted: true as const, evaluationId: scope.runId, organizationId: scope.organizationId, actorId: scope.actorId,
    providerProjectId: "proj_offline_fixture", configurationHash, model: "gpt-6.1-sol" as const,
    scope: { conversationId: scope.conversationId, configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision },
    maximumExposureMicrodollars: null, boundEvidence: null, sessionSpendThresholdCents: 100 as const,
    deadlineAt: Date.now() + 360_000, accountQualified: true, processingQualified: true, tariff,
    ...(diagnostic ? { diagnostic: { purpose: "create_only" as const, retainedRunId: defaultScope.runId,
      retainedAuthorizationId: "approval-1", retainedConfigurationHash: configurationHash, acceptedConcurrentUnknownExposure: true as const } } : {}) }
  const approval = { purpose: diagnostic ? "execute_one_paid_synthetic_create_diagnostic" as const : "execute_one_paid_synthetic_evaluation" as const,
    authorization, authorizationConsumed: false,
    exposure: { activeEvaluations: diagnostic ? 1 : 0, unresolvedOperations: diagnostic ? 1 : 0, admittedAttempts: diagnostic ? 1 : 0,
      outstandingMicrodollars: diagnostic ? null : 0, cancelRequested: false,
      ...(diagnostic ? { retainedRun: { runId: defaultScope.runId, authorizationId: "approval-1", configurationHash,
        organizationId: scope.organizationId, actorId: scope.actorId, providerProjectId: authorization.providerProjectId, model: tariff.model,
        status: "reconciling" as const, providerCostState: "unconfirmed" as const, maximumExposureMicrodollars: null, settled: false as const,
        memberChargeCredits: 0 as const, providerSessionId: null, diagnostic: false as const, diagnosticAlreadyReserved: false as const } } : {}) },
    tariffSources: managedEvaluationTariff.sources, ...(diagnostic ? { diagnosticContract: managedCreateDiagnosticContract } : {}) }
  const commands: ManagedAccountingCommand[] = [], http: Array<{ method: string; url: string; body: unknown }> = []
  const attempts: Array<{ attemptId: string; kind: string; payloadHash: string; startedAt: string | null; turnId: string | null; outcome: string }> = []
  const streamSignals: AbortSignal[] = []
  const readClaims = new Map<string, number>()
  const observations: unknown[] = [], tickets = new Map<string, number>()
  const claims = new Set<string>()
  let boundSession: string | null = null, active = 1, sequence = 0, access = true, admission = true
  let lostCreate = false, timestampMissing = false, unknownUsage = false, neverFinish = false, revokeAtFunction = false, revokeAtCreate = false
  let rejectedCreate = false, failedObservation = false, missingPending = false, silentCancel = false
  let rejectedParameter: unknown = "private-param", rejectedCode = "forbidden", rejectedStatus = 403
  let metadataFailure = false, cancelFailure = false, ticketDenied = false, diagnosticExpired = false, mismatchedDiagnostic = false
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
  const statuses = new Map<number, string>([[1, "waiting"]])
  const pending = { type: "function_call", turn_id: "turn_1", call_id: "call_1", name: "coach_house_synthetic_probe", arguments: { fixture: "m1a-fixed-probe-v1" } }
  const turn = (index: number, usage: unknown = null) => ({ id: `turn_${index}`, session_id: "sess_1", object: "agent.session.turn",
    subagent_id: null, status: statuses.get(index), usage, created_at: 0, started_at: 0, completed_at: 1, error: null, agent_id: "agent_fixture" })
  const session = () => ({ id: "sess_1", object: "agent.session", status: statuses.get(active) === "waiting" ? "requires_action" : statuses.get(active) === "in_progress" ? "in_progress" : "idle",
    required_actions: statuses.get(1) === "waiting" && !missingPending ? [pending] : [], agent: {}, environment: { type: "none" }, vault_ids: [], error: null, usage: null, metadata: {}, created_at: 0, last_active_at: 0 })
  const emit = (type: string, index: number) => streamController?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type,
    session_id: "sess_1", turn_id: `turn_${index}`, turn: turn(index), event_id: `event_${sequence++}` })}\n\n`))
  const accounting = vi.fn(async (command: ManagedAccountingCommand) => {
    commands.push(command)
    if (failedObservation && command.action === "transport") throw new Error("private accounting failure")
    if (command.action === "reserve") return { created: true }
    if (command.action === "read" || command.action === "read_stop") {
      if (!access && command.action === "read") throw new Error("Revoked")
      return { binding: { ...scope, configurationHash, sessionId: boundSession }, admissionOpen: admission,
        authorization: { ...authorization, deadlineAt: new Date(authorization.deadlineAt).toISOString(),
          ...(mismatchedDiagnostic ? { diagnostic: undefined } : {}) }, attempts }
    }
    if (command.action === "claim" || command.action === "cancel") {
      const id = command.attemptId!
      if (claims.has(id)) return { dispatch: false }
      if (command.action === "claim" && !admission) throw new Error("Admission closed")
      claims.add(id)
      if (command.action === "claim" && command.kind !== "function") attempts.push({ attemptId: id, kind: command.kind,
        payloadHash: command.payloadHash, startedAt: timestampMissing ? null : new Date().toISOString(), turnId: null, outcome: "running" })
      return { dispatch: true }
    }
    if (command.action === "bind") { boundSession = command.sessionId; if (command.turnId) attempts.find(a => a.attemptId === command.attemptId)!.turnId = command.turnId }
    if (command.action === "read_claim") {
      const n = (readClaims.get(command.kind) ?? 0) + 1; readClaims.set(command.kind, n)
      return { retrieve: !ticketDenied, sequence: n }
    }
    if (command.action === "retrieve") {
      const n = (tickets.get(command.attemptId) ?? 0) + 1; tickets.set(command.attemptId, n)
      return { retrieve: !ticketDenied && n <= ("scope" in command ? 2 : 6), sequence: n }
    }
    if (command.action === "observe") observations.push(command.observation)
    return { changed: true }
  })
  const fixtureFetch: typeof globalThis.fetch = async (url, options) => {
      const method = options?.method ?? "GET", path = new URL(String(url)).pathname
      const body = options?.body ? JSON.parse(String(options.body)) : null
      http.push({ method, url: String(url), body })
      if (path.endsWith("/sessions") && method === "POST") {
        if (lostCreate) throw new Error("Lost create")
        if (rejectedCreate) return new Response(JSON.stringify({ error: { code: rejectedCode, message: "private prompt sk-proj-secret",
          param: rejectedParameter, details: "private-body" } }), { status: rejectedStatus, headers: { "content-type": "application/json", "x-request-id": "req_denied_fixture" } })
        if (revokeAtCreate) { access = false; admission = false }
        if (diagnosticExpired) authorization.deadlineAt = Date.now() - 1
        return json(session())
      }
      if (path.endsWith("/events") && method === "GET" && options?.signal) streamSignals.push(options.signal)
      if (path.endsWith("/events") && method === "GET") return new Response(new ReadableStream<Uint8Array>({
        start(controller) { streamController = controller; if (missingPending) { emit("agent.session.requires_action", 1); emit("agent.session.requires_action", 1) } },
      }), { headers: { "content-type": "text/event-stream" } })
      if (path.endsWith("/events") && method === "POST") {
        const type = body.events[0].type
        if (type === "agent.session.input.tool_result") {
          if (revokeAtFunction) { access = false; admission = false }
          if (!neverFinish) { statuses.set(1, "completed"); emit("agent.session.turn.completed", 1) }
        }
        if (type === "agent.session.input.message") {
          active++; statuses.set(active, "in_progress"); emit("agent.session.turn.created", active)
          if (active === 2 && !neverFinish) { statuses.set(2, "completed"); emit("agent.session.turn.completed", 2) }
        }
        if (type === "agent.session.input.cancel") {
          if (cancelFailure) return new Response(JSON.stringify({ error: { code: "internal_error", message: "private cancel error" } }),
            { status: 500, headers: { "content-type": "application/json", "x-request-id": "req_cancel_unknown" } })
          statuses.set(active, "cancelled"); if (!silentCancel) emit("agent.session.turn.cancelled", active)
        }
        return new Response(null, { status: 202 })
      }
      if (path.endsWith("/turns")) return json({ data: [...statuses.keys()].map(index => turn(index)), has_more: false })
      if (/\/turns\/turn_\d$/.test(path)) {
        const index = Number(path.at(-1)), count = tickets.get(`${scope.runId}-turn-${index - 1}`) ?? 0
        return json(turn(index, unknownUsage || count === 1 ? null : { input_tokens: 10, input_tokens_details: { cached_tokens: 0 },
          output_tokens: count, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 10 + count }))
      }
      if (path.endsWith("/items")) return json({ data: [...statuses.keys()].map(index => ({ id: `item_${index}`, type: "message", turn_id: `turn_${index}`,
        role: "assistant", status: "completed", content: [{ type: "output_text", text: "synthetic-ok" }] })), has_more: false })
      if (metadataFailure) return new Response(JSON.stringify({ error: { code: "forbidden", message: "private metadata error" } }),
        { status: 403, headers: { "content-type": "application/json", "x-request-id": "req_metadata_unknown" } })
      return json(session())
    }
  const client = new OpenAI({ apiKey: "offline-fixture-key", project: authorization.providerProjectId, maxRetries: 0, fetch: fixtureFetch })
  const input = { mode: diagnostic ? "create-diagnostic" as const : "execute" as const, scope, tariff, receiptPath: join(directory, "evaluation.jsonl"),
    ...(diagnostic ? { diagnosticContract: managedCreateDiagnosticContract } : {}),
    readPaidApproval: vi.fn(async () => approval), localLedger: { assertTarget: vi.fn(async () => {}), accounting }, loadClient: vi.fn(async (wrapFetch?: (fetch: typeof globalThis.fetch) => typeof globalThis.fetch) => wrapFetch ? client.withOptions({ fetch: wrapFetch(fixtureFetch) }) : client) }
  return { input, approval, http, commands, observations, tickets, attempts, streamSignals, readClaims,
    lostCreate: () => { lostCreate = true }, revoke: () => { access = false; admission = false },
    missingPending: () => { missingPending = true }, missingTimestamp: () => { timestampMissing = true }, unknownUsage: () => { unknownUsage = true }, neverFinish: () => { neverFinish = true },
    revokeAtFunction: () => { revokeAtFunction = true },
    revokeAtCreate: () => { revokeAtCreate = true },
    rejectCreateAndFailObservation: () => { rejectedCreate = true; failedObservation = true },
    rejectCreateWithParameter: (parameter: unknown) => { rejectedCreate = true; rejectedCode = "unknown_parameter"; rejectedStatus = 400; rejectedParameter = parameter },
    failMetadata: () => { metadataFailure = true }, failCancel: () => { cancelFailure = true }, denyTicket: () => { ticketDenied = true },
    expireAtCreate: () => { diagnosticExpired = true }, mismatchDiagnostic: () => { mismatchedDiagnostic = true },
    cancellationOnly: () => { statuses.set(1, "in_progress") }, silentCancellation: () => { silentCancel = true },
    alreadyIdle: () => { statuses.set(1, "completed") },
    receipt: async () => (await readFile(input.receiptPath, "utf8")).trim().split("\n").map(line => JSON.parse(line)) }
}

async function documentedFixture() {
  const f = await fixture(true)
  const nextScope = { ...f.input.scope, runId: "66666666-6666-4666-8666-666666666666", configurationVersion: managedDocumentedCreate.version }
  const original = f.approval.exposure.retainedRun!
  const { diagnostic: _oldDiagnostic, ...common } = f.approval.authorization
  const authorization: ManagedDocumentedCreateAuthorization = { ...common, mode: "synthetic_documented_create_once",
    id: "documented-approval-1", evaluationId: nextScope.runId, configurationHash: managedDocumentedCreate.configurationHash,
    scope: { ...common.scope, configurationVersion: nextScope.configurationVersion }, sessionSpendThresholdCents: null,
    absentSessionThresholdAccepted: true, retainedPair: {
      original: { runId: original.runId, authorizationId: original.authorizationId, configurationHash },
      diagnostic: { runId: f.input.scope.runId, authorizationId: common.id, configurationHash }, acceptedAggregateUnknownExposure: true,
    } }
  const { diagnostic: _isDiagnostic, diagnosticAlreadyReserved: _reserved, ...previous } = original
  const predecessor = { ...previous, mode: "synthetic_one_test_exception" as const, admittedStarts: 1 as const,
    functionCalls: 0 as const, observedHighWaterMicrodollars: 0 }
  const exposure: ManagedDocumentedCreateExposure = { outstandingMicrodollars: null, activeEvaluations: 2,
    unresolvedOperations: 2, admittedAttempts: 2, cancelRequested: false, documentedCreateAlreadyReserved: false,
    original: predecessor, diagnostic: { ...predecessor, runId: f.input.scope.runId, authorizationId: common.id, diagnostic: _oldDiagnostic! } }
  const approval = { purpose: "execute_one_paid_synthetic_documented_create" as const, authorization, exposure,
    authorizationConsumed: false, tariffSources: managedEvaluationTariff.sources, documentedContract: managedDocumentedCreateContract }
  const authoritative = { ...authorization, retainedPair: structuredClone(authorization.retainedPair) }
  const accounting = async (command: ManagedAccountingCommand) => {
    const result = await f.input.localLedger.accounting(command)
    if (command.action === "read" || command.action === "read_stop") return { ...result,
      binding: { ...nextScope, configurationHash: managedDocumentedCreate.configurationHash, sessionId: result.binding!.sessionId },
      authorization: { ...authoritative, deadlineAt: new Date(authorization.deadlineAt).toISOString() } }
    return result
  }
  return { ...f, approval, authoritative, input: { ...f.input, mode: "documented-create" as const, scope: nextScope,
    documentedContract: managedDocumentedCreateContract, readPaidApproval: vi.fn(async () => approval),
    localLedger: { ...f.input.localLedger, accounting } } }
}

async function qualificationFixture() {
  const f = await documentedFixture(), previous = f.approval.authorization
  const nextScope = { ...f.input.scope, runId: "77777777-7777-4777-8777-777777777777", configurationVersion: managedDocumentedQualification.version }
  const { retainedPair, ...common } = previous
  const authorization: ManagedDocumentedQualificationAuthorization = { ...common, mode: "synthetic_documented_qualification_once",
    id: "qualification-approval-1", evaluationId: nextScope.runId, scope: { ...common.scope, configurationVersion: nextScope.configurationVersion },
    limits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, retainedRuns: { original: retainedPair.original, diagnostic: retainedPair.diagnostic,
      documentedCreate: { runId: previous.evaluationId, authorizationId: previous.id, configurationHash: previous.configurationHash, providerSessionId: "sess_previous" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true } }
  const { documentedCreateAlreadyReserved: _used, ...priorExposure } = f.approval.exposure
  const exposure: ManagedDocumentedQualificationExposure = { ...priorExposure, activeEvaluations: 3, unresolvedOperations: 3, admittedAttempts: 3,
    qualificationAlreadyReserved: false, documentedCreate: { ...priorExposure.original, mode: "synthetic_documented_create_once",
      runId: previous.evaluationId, authorizationId: previous.id, configurationHash: previous.configurationHash,
      providerSessionId: "sess_previous", cancelRequested: true, retainedPair } }
  const approval = { purpose: "execute_one_paid_synthetic_documented_qualification" as const, authorization, authorizationConsumed: false,
    exposure, tariffSources: managedEvaluationTariff.sources }
  const authoritative = { ...authorization, retainedRuns: structuredClone(authorization.retainedRuns) }
  const accounting = async (command: ManagedAccountingCommand) => {
    const result = await f.input.localLedger.accounting(command)
    if (command.action === "read" || command.action === "read_stop") return { ...result,
      binding: { ...nextScope, configurationHash: managedDocumentedQualification.configurationHash, sessionId: result.binding!.sessionId },
      authorization: { ...authoritative, deadlineAt: new Date(authorization.deadlineAt).toISOString() } }
    return result
  }
  return { ...f, approval, authoritative, input: { ...f.input, mode: "documented-qualification" as const, scope: nextScope,
    readPaidApproval: vi.fn(async () => approval), localLedger: { ...f.input.localLedger, accounting } } }
}

async function cancellationFixture() {
  const f = await qualificationFixture(), previous = f.approval.authorization
  f.cancellationOnly()
  const scope = { ...f.input.scope, runId: "88888888-8888-4888-8888-888888888888", configurationVersion: managedCancellationRequalification.version }
  const reference = (value: { runId: string; authorizationId: string; configurationHash: string }) => ({ ...value, wholeRowSha256: "a".repeat(64) })
  const authorization: ManagedCancellationRequalificationAuthorization = { ...previous, mode: "synthetic_cancellation_requalification_once",
    id: "cancel-approval", evaluationId: scope.runId, deadlineAt: Date.now() + 180_000, configurationHash: managedCancellationRequalification.configurationHash,
    scope: { ...previous.scope, configurationVersion: scope.configurationVersion }, limits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS,
    retainedRuns: { original: reference(previous.retainedRuns.original), diagnostic: reference(previous.retainedRuns.diagnostic),
      documentedCreate: { ...reference(previous.retainedRuns.documentedCreate), providerSessionId: previous.retainedRuns.documentedCreate.providerSessionId },
      fullQualification: { ...reference({ runId: previous.evaluationId, authorizationId: previous.id, configurationHash: previous.configurationHash }), providerSessionId: "sess_prior_full" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true } }
  const { qualificationAlreadyReserved: _used, ...old } = f.approval.exposure
  const { retainedPair: _pair, ...oldRun } = old.documentedCreate
  const exposure: ManagedCancellationRequalificationExposure = { ...old, activeEvaluations: 4, unresolvedOperations: 4, admittedAttempts: 6,
    requalificationAlreadyReserved: false, original: { ...old.original, wholeRowSha256: "a".repeat(64) }, diagnostic: { ...old.diagnostic, wholeRowSha256: "a".repeat(64) },
    documentedCreate: { ...old.documentedCreate, wholeRowSha256: "a".repeat(64) },
    fullQualification: { ...oldRun, mode: "synthetic_documented_qualification_once", runId: previous.evaluationId, authorizationId: previous.id,
      providerSessionId: "sess_prior_full", admittedContinues: 2, functionCalls: 1, wholeRowSha256: "a".repeat(64), retainedRuns: previous.retainedRuns } }
  const approval = { purpose: "execute_one_paid_synthetic_cancellation_requalification" as const, authorization, authorizationConsumed: false,
    exposure, tariffSources: managedEvaluationTariff.sources }
  const authoritative = structuredClone(authorization)
  const accounting = async (command: ManagedAccountingCommand) => {
    const result = await f.input.localLedger.accounting(command)
    if (command.action === "read" || command.action === "read_stop") return { ...result,
      binding: { ...scope, configurationHash: authorization.configurationHash, sessionId: result.binding!.sessionId },
      authorization: { ...authoritative, deadlineAt: new Date(authorization.deadlineAt).toISOString() } }
    return result
  }
  return { ...f, approval, authoritative, input: { ...f.input, mode: "cancellation-requalification" as const, scope,
    readPaidApproval: vi.fn(async () => approval), localLedger: { ...f.input.localLedger, accounting } } }
}

async function finishObservation(f: { input: { scope: { runId: string } }; tickets: Map<string, number> }, index: number) {
  await vi.waitFor(() => expect(f.tickets.get(`${f.input.scope.runId}-turn-${index}`)).toBe(1))
  await vi.advanceTimersByTimeAsync(16_001)
}

describe("default-off fixed managed evaluation operator", () => {
  it("requalifies cancellation with one fresh counting turn and exactly ten requests", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await cancellationFixture(), task = runManagedEvaluationOperator(f.input)
    await finishObservation(f, 0)
    const result = await task
    expect(result).toMatchObject({ state: "cancellation_observed", httpCounts: { create: 1, input: 0, function: 0, cancel: 1,
      events: 1, root_list: 1, session: 0, history: 0, usage: 6, total: 10 }, eventDiagnostics: {
        source: "SDK_decoded_not_wire_arrival", counts: { decoded: 1, authorized: 1, observer_matched: 1, stream_abort: 1 } } })
    expect(f.http).toHaveLength(10)
    expect(f.http[0].body).toMatchObject({ agent: { tools: [] } })
    expect(createHash("sha256").update(JSON.stringify(f.http[0].body)).digest("hex")).toBe(managedCancellationRequalification.configurationHash)
    expect(f.commands.filter(c => c.action === "read_claim")).toHaveLength(2)
    expect(f.commands.filter(c => c.action === "retrieve")).toHaveLength(6)
    expect(f.commands.filter(c => c.action === "claim")).toMatchObject([{ kind: "start" }])
    expect(f.commands.some(c => c.action === "function_result")).toBe(false)
    expect(f.streamSignals.every(signal => signal.aborted)).toBe(true)
  })
  it("retains cancellation-only exposure when metadata cancels but no terminal event arrives", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await cancellationFixture(); f.silentCancellation()
    const task = runManagedEvaluationOperator(f.input)
    await vi.waitFor(() => expect(f.http.filter(r => r.method === "POST")).toHaveLength(2))
    await vi.advanceTimersByTimeAsync(137_000)
    expect(await task).toMatchObject({ state: "reconciliation_required" })
    expect(f.http).toHaveLength(10)
    expect(f.http.filter(r => r.method === "POST")).toHaveLength(2)
    const observed = (await f.receipt()).find(r => r.phase === "observed")
    expect(observed).toMatchObject({ trigger: "deadline", terminalStatus: "cancelled" })
  })
  it.each(["limits", "snapshot", "priorCount", "consent", "consumed"])("denies cancellation qualification before credentials: %s", async invalid => {
    const f = await cancellationFixture()
    if (invalid === "limits") Object.assign(f.approval.authorization, { limits: { ...MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, maximumHttpRequests: 11 } })
    if (invalid === "snapshot") f.approval.exposure.fullQualification.wholeRowSha256 = "b".repeat(64)
    if (invalid === "priorCount") f.approval.exposure.admittedAttempts = 4
    if (invalid === "consent") Object.assign(f.approval.authorization.retainedRuns, { acceptedPotentialConcurrentExpense: false })
    if (invalid === "consumed") f.approval.authorizationConsumed = true
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.commands).toHaveLength(0)
  })
  it("runs complete documented qualification through durable read tickets and the HTTP guard", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await qualificationFixture(), running = runManagedEvaluationOperator(f.input)
    await finishObservation(f, 0); await finishObservation(f, 1); await finishObservation(f, 2)
    expect(await running).toMatchObject({ state: "sequence_observed", activeStreamReplayQualified: false,
      httpCounts: { create: 1, input: 2, function: 1, cancel: 1, events: 4, root_list: 3, session: 5, history: 4, usage: 18, total: 39 } })
    expect(f.http).toHaveLength(39)
    expect(createHash("sha256").update(JSON.stringify(f.http[0].body)).digest("hex")).toBe(managedDocumentedQualification.configurationHash)
    expect(f.commands.filter(c => c.action === "read_claim")).toHaveLength(16)
    expect(f.commands.filter(c => c.action === "retrieve")).toHaveLength(18)
    expect(f.streamSignals).toHaveLength(4); expect(f.streamSignals.every(signal => signal.aborted)).toBe(true)
    expect((await f.receipt()).find(r => r.phase === "application_access_denied")).toMatchObject({ evidenceScope: "local_synthetic_boundary_negative_assertion" })
  })
  it.each(["consent", "limits", "priorSession", "priorCount", "consumed"])("denies qualification before ledger/client: %s", async invalid => {
    const f = await qualificationFixture()
    if (invalid === "consent") Object.assign(f.approval.authorization.retainedRuns, { acceptedPotentialConcurrentExpense: false })
    if (invalid === "limits") Object.assign(f.approval.authorization, { limits: { ...MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, maximumHttpRequests: 42 } })
    if (invalid === "priorSession") f.approval.exposure.documentedCreate.providerSessionId = "other"
    if (invalid === "priorCount") f.approval.exposure.unresolvedOperations = 2
    if (invalid === "consumed") f.approval.authorizationConsumed = true
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled()
  })
  it("caps pending-action retrieval at two pairs before cancelling", async () => {
    const f = await qualificationFixture(); f.missingPending()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.readClaims.get("session")).toBe(2); expect(f.readClaims.get("history")).toBe(2)
    expect(f.commands.some(c => c.action === "function_result")).toBe(false)
    expect(f.http.filter(r => r.method === "POST")).toHaveLength(2)
    expect(f.commands.filter(c => c.action === "cancel")).toHaveLength(1)
  })
  it("requires the qualification fetch guard before any provider request", async () => {
    const f = await qualificationFixture(), loader = f.input.loadClient
    f.input.loadClient = vi.fn(async () => loader())
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.http).toHaveLength(0)
  })
  it("denies a changed authoritative retained session before loading credentials", async () => {
    const f = await qualificationFixture()
    f.authoritative.retainedRuns.documentedCreate.providerSessionId = "different_session"
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
  })
  it("keeps qualification read tickets spent and uses only stop after ticket denial", async () => {
    const f = await qualificationFixture(); f.denyTicket()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.http.map(r => r.method)).toEqual(["POST", "POST"])
    expect(f.commands.filter(c => c.action === "read_claim")).toHaveLength(1)
    expect(f.commands.filter(c => c.action === "cancel")).toHaveLength(1)
  })
  it("uses the documented request only with its separate approval and bounded create-only sequence", async () => {
    const f = await documentedFixture()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "create_diagnostic_observed", qualificationComplete: false,
      reconciliationRequired: true, documentedContract: { sessionSpendThresholdCents: null } })
    expect(f.http).toHaveLength(4)
    expect(f.http.filter(x => x.method === "GET").every(x => x.url.endsWith("/sessions/sess_1"))).toBe(true)
    expect(createHash("sha256").update(JSON.stringify(f.http[0].body)).digest("hex")).toBe(managedDocumentedCreate.configurationHash)
    expect(f.http[0].body).not.toHaveProperty("spend_control")
    expect(f.commands.filter(c => c.action === "claim").map(c => c.kind)).toEqual(["start"])
    expect(f.commands.some(c => c.action === "function_result" || c.action === "observe")).toBe(false)
    expect((await f.receipt())[0]).toMatchObject({ sessionSpendThreshold: "ABSENT", maximumExpense: "UNKNOWN" })
  })
  it.each(["oldApproval", "oldMode", "missingLimits", "changedLimits"])("rejects incompatible documented approval: %s", async invalid => {
    const f = await documentedFixture()
    if (invalid === "oldApproval") Object.assign(f.approval, { purpose: "execute_one_paid_synthetic_create_diagnostic" })
    if (invalid === "oldMode") Object.assign(f.input, { mode: "create-diagnostic" })
    if (invalid === "missingLimits") Object.assign(f.input, { documentedContract: undefined })
    if (invalid === "changedLimits") Object.assign(f.approval, { documentedContract: { ...managedDocumentedCreateContract, maximumCreates: 2 } })
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
  })
  it("preserves documented stop authority after revocation without exposing content", async () => {
    const f = await documentedFixture(); f.revokeAtCreate()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "create_diagnostic_observed", qualificationComplete: false })
    expect(f.http).toHaveLength(2)
    expect(f.http.every(x => x.method === "POST")).toBe(true)
    expect(f.commands.some(c => c.action === "cancel")).toBe(true)
    expect(f.commands.some(c => c.action === "retrieve" || c.action === "function_result" || c.action === "observe")).toBe(false)
  })
  it.each(["absentConsent", "aggregateConsent", "hash", "threshold", "consumed", "thirdLiability", "successor", "oldVersion"])(
    "denies documented create before ledger or credentials: %s", async invalid => {
      const f = await documentedFixture(), a = f.approval.authorization
      if (invalid === "absentConsent") Object.assign(a, { absentSessionThresholdAccepted: false })
      if (invalid === "aggregateConsent") Object.assign(a.retainedPair, { acceptedAggregateUnknownExposure: false })
      if (invalid === "hash") a.configurationHash = configurationHash
      if (invalid === "threshold") Object.assign(a, { sessionSpendThresholdCents: 100 })
      if (invalid === "consumed") f.approval.authorizationConsumed = true
      if (invalid === "thirdLiability") f.approval.exposure.unresolvedOperations = 3
      if (invalid === "successor") f.approval.exposure.documentedCreateAlreadyReserved = true
      if (invalid === "oldVersion") Object.assign(f.input.scope, { configurationVersion: managedEvaluation.version })
      await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
      expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
    })
  it.each(["pair", "threshold", "mode"])("rejects altered authoritative documented contract before credentials: %s", async invalid => {
    const f = await documentedFixture()
    if (invalid === "pair") f.authoritative.retainedPair.diagnostic.runId = "77777777-7777-4777-8777-777777777777"
    if (invalid === "threshold") Object.assign(f.authoritative, { sessionSpendThresholdCents: 100 })
    if (invalid === "mode") Object.assign(f.authoritative, { mode: "synthetic_one_test_exception" })
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
  })
  it.each(["lostCreate", "rejectCreateAndFailObservation"] as const)("never retries an uncertain documented create: %s", async failure => {
    const f = await documentedFixture(); f[failure]()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.http).toHaveLength(1)
  })
  it("rejects full M1a approval for create-only before any ledger, credential or HTTP work", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input, mode: "create-diagnostic", diagnosticContract: managedCreateDiagnosticContract }))
      .rejects.toThrow("Separate paid execution approval required")
    expect(f.commands).toEqual([]); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toEqual([])
  })
  it("requires the exact separately approved create-only limits, including initial paid inference", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input, mode: "create-diagnostic", diagnosticContract: managedCreateDiagnosticContract,
      readPaidApproval: async () => ({ ...f.approval, purpose: "execute_one_paid_synthetic_create_diagnostic" }) }))
      .rejects.toThrow("Exact create diagnostic limits must be separately approved")
    expect(managedCreateDiagnosticContract).toMatchObject({ initialSyntheticInference: true, maximumCreates: 1,
      maximumSessionGets: 2, maximumCancels: 1, additionalUserInputs: 0, functionOutputs: 0, turnOrHistoryRequests: 0,
      deletes: 0, retries: 0, requestTimeoutMs: 15_000, sessionSpendThresholdCents: 100, maximumExposureMicrodollars: null })
    expect(f.commands).toEqual([]); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toEqual([])
  })
  it("rejects create-only approval without explicit retained-predecessor consent", async () => {
    const f = await fixture(true)
    delete f.approval.authorization.diagnostic
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow("diagnostic authorization mode mismatch")
    expect(f.commands).toEqual([]); expect(f.input.localLedger.assertTarget).not.toHaveBeenCalled()
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toEqual([])
    await expect(readFile(f.input.receiptPath)).rejects.toMatchObject({ code: "ENOENT" })
  })
  it("does not accept create-only approval for the full M1a sequence", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input,
      readPaidApproval: async () => ({ ...f.approval, purpose: "execute_one_paid_synthetic_create_diagnostic",
        diagnosticContract: managedCreateDiagnosticContract }) })).rejects.toThrow("Separate paid execution approval required")
    expect(f.commands).toEqual([]); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toEqual([])
  })
  it("runs one initial synthetic inference then only two ticketed state reads and one cancellation", async () => {
    const f = await fixture(true), predecessor = structuredClone(f.approval.exposure.retainedRun)
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "create_diagnostic_observed",
      sessionStopObserved: true, qualificationComplete: false, reconciliationRequired: true, diagnosticContract: managedCreateDiagnosticContract })
    expect(f.http.map(r => [r.method, new URL(r.url).pathname])).toEqual([
      ["POST", "/v1/agents/sessions"], ["GET", "/v1/agents/sessions/sess_1"],
      ["POST", "/v1/agents/sessions/sess_1/events"], ["GET", "/v1/agents/sessions/sess_1"],
    ])
    expect(createHash("sha256").update(JSON.stringify(f.http[0].body)).digest("hex")).toBe(configurationHash)
    expect(f.http[2].body).toEqual({ events: [{ type: "agent.session.input.cancel" }] })
    expect(f.commands.filter(c => c.action === "retrieve")).toEqual([0, 1].map(slot => ({ action: "retrieve", scope: "session_metadata",
      operationId: f.input.scope.runId, organizationId: scope.organizationId, actorId: scope.actorId,
      attemptId: `${f.input.scope.runId}-turn-0`, sessionId: "sess_1", observationId: `${f.input.scope.runId}-session-metadata-${slot}` })))
    expect(f.commands.every(c => c.operationId === f.input.scope.runId)).toBe(true)
    expect(f.commands.some(c => c.action === "observe" || c.action === "function_result")).toBe(false)
    expect(f.approval.exposure.retainedRun).toEqual(predecessor)
    expect(f.approval.exposure.outstandingMicrodollars).toBeNull()
    expect(await f.receipt()).toContainEqual({ phase: "diagnostic_create_accepted", httpStatus: 200, providerRequestId: "req_fixture" })
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.http).toHaveLength(4)
  })
  it("does not cancel an already idle diagnostic session and still withholds qualification", async () => {
    const f = await fixture(true); f.alreadyIdle()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ sessionStopObserved: true, qualificationComplete: false })
    expect(f.http.map(r => r.method)).toEqual(["POST", "GET"])
    expect(f.commands.filter(c => c.action === "retrieve")).toHaveLength(1)
  })
  it.each(["lostCreate", "rejectCreateAndFailObservation"] as const)("never reads or cancels a diagnostic without a known session: %s", async failure => {
    const f = await fixture(true); f[failure]()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: null })
    expect(f.http).toHaveLength(1)
    expect(f.commands.some(c => c.action === "retrieve" || c.action === "cancel")).toBe(false)
    expect(JSON.stringify(await f.receipt())).not.toMatch(/private prompt|private-param|private-body|sk-proj-secret|private accounting failure/)
  })
  it.each(["failMetadata", "failCancel"] as const)("retains unknown diagnostic outcomes without retries: %s", async failure => {
    const f = await fixture(true); f[failure]()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ sessionStopObserved: false, reconciliationRequired: true })
    expect(f.http).toHaveLength(4)
    expect(f.http.filter(r => r.method === "POST" && r.url.endsWith("/events"))).toHaveLength(1)
    expect(f.commands.filter(c => c.action === "retrieve")).toHaveLength(2)
    expect(JSON.stringify(await f.receipt())).not.toMatch(/private metadata error|private cancel error/)
  })
  it.each(["denyTicket", "revokeAtCreate", "expireAtCreate"] as const)("cancels only its saved session while withholding forbidden reads: %s", async block => {
    const f = await fixture(true); f[block]()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ sessionId: "sess_1", sessionStopObserved: false, reconciliationRequired: true })
    expect(f.http.map(r => r.method)).toEqual(["POST", "POST"])
    expect(f.http[1].url).toBe("https://api.openai.com/v1/agents/sessions/sess_1/events")
    expect(f.http[1].body).toEqual({ events: [{ type: "agent.session.input.cancel" }] })
  })
  it("rejects diagnostic trusted-policy mismatch before loading credentials", async () => {
    const f = await fixture(true); f.mismatchDiagnostic()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: null })
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toEqual([])
  })
  it("keeps the concrete entry blocked with absent paid approval, before bridge or credential file reads", async () => {
    const f = await fixture(), path = join(directories.at(-1)!, "operator-config.json")
    const config = { mode: "prepare", paidApprovalPath: null, scope, tariff, receiptPath: f.input.receiptPath,
      credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3", path: "/must-not-read/bridge.py",
        custodyPath: "/must-not-read/custody.json", sha256: "4f29fd23a937c77bf918dbd33d78ef0ba7b7e334dbc6b3cfecb71c002345db1c",
        custodySha256: "c6a2eb78ecaadbb4afacbf3ad3460cf79b7c976b32070e1cb73bdd36dd4ec69a" } }
    await writeFile(path, JSON.stringify(config), { mode: 0o600 })
    expect(await runManagedEvaluationOperatorFromConfig(path)).toMatchObject({ state: "prepared", dispatchAllowed: false })
    await writeFile(path, JSON.stringify({ ...config, mode: "execute" }))
    await expect(runManagedEvaluationOperatorFromConfig(path)).rejects.toThrow("Separate paid execution approval required")
    expect(f.http).toHaveLength(0); expect(f.commands).toHaveLength(0)
  })
  it.each([
    ["create-diagnostic", true, false], ["prepare", true, false], ["execute", false, true], ["prepare", false, true],
  ] as const)("rejects a bridge from the other execution mode before any approval or bridge read: %s/%s/%s", async (mode, diagnostic, newBridge) => {
    const f = await fixture(), configPath = join(directories.at(-1)!, "mode-pins.json")
    await writeFile(configPath, JSON.stringify({ mode, paidApprovalPath: "/must-not-read/approval.json", scope, tariff,
      ...(diagnostic ? { diagnosticContract: managedCreateDiagnosticContract } : {}), receiptPath: f.input.receiptPath,
      credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3", path: "/must-not-read/bridge.py",
        custodyPath: "/must-not-read/custody.json",
        sha256: newBridge ? "cd872a289f255adc2a13324b25a4713e98e9e14935af35e6f63f9280f67d8fb0" : "4f29fd23a937c77bf918dbd33d78ef0ba7b7e334dbc6b3cfecb71c002345db1c",
        custodySha256: newBridge ? "9771527ec5dfe1d291d555d1cb9c4f916d0c5fb922380125437088cd4b6303a3" : "c6a2eb78ecaadbb4afacbf3ad3460cf79b7c976b32070e1cb73bdd36dd4ec69a" } }), { mode: 0o600 })
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Mode-specific bridge custody mismatch")
  })
  it("verifies diagnostic preparation files but still requires paid approval before execution reads them", async () => {
    const f = await fixture(), dir = directories.at(-1)!, configPath = join(dir, "diagnostic-pins.json")
    const bridgePath = join(dir, "changed-bridge.py"), custodyPath = join(dir, "changed-custody.json")
    await writeFile(bridgePath, "changed bridge", { mode: 0o600 }); await writeFile(custodyPath, "{}", { mode: 0o600 })
    const config = { mode: "prepare", paidApprovalPath: null, diagnosticContract: managedCreateDiagnosticContract, scope, tariff,
      receiptPath: f.input.receiptPath, credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3",
        path: bridgePath, custodyPath, sha256: "cd872a289f255adc2a13324b25a4713e98e9e14935af35e6f63f9280f67d8fb0",
        custodySha256: "9771527ec5dfe1d291d555d1cb9c4f916d0c5fb922380125437088cd4b6303a3" } }
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Local bridge custody changed")
    await writeFile(configPath, JSON.stringify({ ...config, mode: "create-diagnostic" }))
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Separate paid execution approval required")
  })
  it.each(["oldBridge", "oldCustody", "oldVersion", "documentedContract", "diagnosticContract", "oldMode", "prepareHybrid"])(
    "rejects incompatible cancellation concrete configuration before any file capability: %s", async invalid => {
      const f = await cancellationFixture(), configPath = join(directories.at(-1)!, "qualification-config.json")
      const config = { mode: "cancellation-requalification", paidApprovalPath: "/must-not-read/approval.json", scope: f.input.scope, tariff,
        receiptPath: f.input.receiptPath, credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3",
          path: "/must-not-read/bridge.py", custodyPath: "/must-not-read/custody.json",
          sha256: "de6fc0c99731f5e6a7b0b4e6e72c05bf61b99fcdee8bd54b4f70810daa078a88",
          custodySha256: "e3192ae6829f5482338856eeb96775b52787c386b889919668e4a2a5ce880494" } }
      if (invalid === "oldBridge") config.bridge.sha256 = "2814c0e6ad88292dcd76efbb23f4520c9b56f1a8eddf28d182e2f4149388b5c3"
      if (invalid === "oldCustody") config.bridge.custodySha256 = "056df1921a655a0940a36c12e30c2c31d4db5f4aaa39f3b819469baae275c224"
      if (invalid === "oldVersion") Object.assign(config.scope, { configurationVersion: managedDocumentedCreate.version })
      if (invalid === "documentedContract") Object.assign(config, { documentedContract: managedDocumentedCreateContract })
      if (invalid === "diagnosticContract") Object.assign(config, { diagnosticContract: managedCreateDiagnosticContract })
      if (invalid === "oldMode") config.mode = "execute"
      if (invalid === "prepareHybrid") Object.assign(config, { mode: "prepare", documentedContract: managedDocumentedCreateContract })
      await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
      await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Mode-specific bridge custody mismatch")
      expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
    })
  it("verifies cancellation preparation pins while missing approval prevents execution file access", async () => {
    const f = await cancellationFixture(), dir = directories.at(-1)!, configPath = join(dir, "qualification-prepare.json")
    const bridgePath = join(dir, "changed-bridge.py"), custodyPath = join(dir, "changed-custody.json")
    await writeFile(bridgePath, "changed bridge", { mode: 0o600 }); await writeFile(custodyPath, "{}", { mode: 0o600 })
    const config = { mode: "prepare", paidApprovalPath: null, scope: f.input.scope, tariff, receiptPath: f.input.receiptPath,
      credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3", path: bridgePath, custodyPath,
        sha256: "de6fc0c99731f5e6a7b0b4e6e72c05bf61b99fcdee8bd54b4f70810daa078a88",
        custodySha256: "e3192ae6829f5482338856eeb96775b52787c386b889919668e4a2a5ce880494" } }
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Local bridge custody changed")
    await writeFile(configPath, JSON.stringify({ ...config, mode: "cancellation-requalification" }))
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Separate paid execution approval required")
    expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
  })
  it.each(["oldBridge", "oldCustody", "oldVersion", "documentedContract", "diagnosticContract", "oldMode", "prepareHybrid"])(
    "rejects incompatible qualification concrete configuration before any file capability: %s", async invalid => {
      const f = await qualificationFixture(), configPath = join(directories.at(-1)!, "qualification-config.json")
      const config = { mode: "documented-qualification", paidApprovalPath: "/must-not-read/approval.json", scope: f.input.scope, tariff,
        receiptPath: f.input.receiptPath, credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3",
          path: "/must-not-read/bridge.py", custodyPath: "/must-not-read/custody.json",
          sha256: "2dfa48a8c31484999645663884d5fe3b1d614451da534b4e55af93a3c407c152",
          custodySha256: "22a6e5170d9941061ded7a8ce8aff2406dc3886cc98132db8b13619a3d2a105b" } }
      if (invalid === "oldBridge") config.bridge.sha256 = "2814c0e6ad88292dcd76efbb23f4520c9b56f1a8eddf28d182e2f4149388b5c3"
      if (invalid === "oldCustody") config.bridge.custodySha256 = "056df1921a655a0940a36c12e30c2c31d4db5f4aaa39f3b819469baae275c224"
      if (invalid === "oldVersion") Object.assign(config.scope, { configurationVersion: managedDocumentedCreate.version })
      if (invalid === "documentedContract") Object.assign(config, { documentedContract: managedDocumentedCreateContract })
      if (invalid === "diagnosticContract") Object.assign(config, { diagnosticContract: managedCreateDiagnosticContract })
      if (invalid === "oldMode") config.mode = "execute"
      if (invalid === "prepareHybrid") Object.assign(config, { mode: "prepare", documentedContract: managedDocumentedCreateContract })
      await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
      await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Mode-specific bridge custody mismatch")
      expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
    })
  it("verifies qualification preparation pins while missing approval prevents execution file access", async () => {
    const f = await qualificationFixture(), dir = directories.at(-1)!, configPath = join(dir, "qualification-prepare.json")
    const bridgePath = join(dir, "changed-bridge.py"), custodyPath = join(dir, "changed-custody.json")
    await writeFile(bridgePath, "changed bridge", { mode: 0o600 }); await writeFile(custodyPath, "{}", { mode: 0o600 })
    const config = { mode: "prepare", paidApprovalPath: null, scope: f.input.scope, tariff, receiptPath: f.input.receiptPath,
      credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3", path: bridgePath, custodyPath,
        sha256: "2dfa48a8c31484999645663884d5fe3b1d614451da534b4e55af93a3c407c152",
        custodySha256: "22a6e5170d9941061ded7a8ce8aff2406dc3886cc98132db8b13619a3d2a105b" } }
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Local bridge custody changed")
    await writeFile(configPath, JSON.stringify({ ...config, mode: "documented-qualification" }))
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Separate paid execution approval required")
    expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
  })
  it.each(["oldBridge", "oldCustody", "oldVersion", "dualContract", "missingContract", "oldMode"])(
    "rejects incompatible documented concrete configuration before any file capability: %s", async invalid => {
      const f = await documentedFixture(), configPath = join(directories.at(-1)!, "documented-config.json")
      const config = { mode: "documented-create", paidApprovalPath: "/must-not-read/approval.json", scope: f.input.scope, tariff,
        documentedContract: managedDocumentedCreateContract, receiptPath: f.input.receiptPath, credentialPath: "/must-not-read/provider.env",
        bridge: { python: "/usr/local/bin/python3", path: "/must-not-read/bridge.py", custodyPath: "/must-not-read/custody.json",
          sha256: "2814c0e6ad88292dcd76efbb23f4520c9b56f1a8eddf28d182e2f4149388b5c3",
          custodySha256: "056df1921a655a0940a36c12e30c2c31d4db5f4aaa39f3b819469baae275c224" } }
      if (invalid === "oldBridge") config.bridge.sha256 = "cd872a289f255adc2a13324b25a4713e98e9e14935af35e6f63f9280f67d8fb0"
      if (invalid === "oldCustody") config.bridge.custodySha256 = "9771527ec5dfe1d291d555d1cb9c4f916d0c5fb922380125437088cd4b6303a3"
      if (invalid === "oldVersion") Object.assign(config.scope, { configurationVersion: managedEvaluation.version })
      if (invalid === "dualContract") Object.assign(config, { diagnosticContract: managedCreateDiagnosticContract })
      if (invalid === "missingContract") Object.assign(config, { documentedContract: undefined })
      if (invalid === "oldMode") config.mode = "execute"
      await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
      await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Mode-specific bridge custody mismatch")
      expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
    })
  it("verifies documented preparation pins while missing approval prevents execution file access", async () => {
    const f = await documentedFixture(), dir = directories.at(-1)!, configPath = join(dir, "documented-prepare.json")
    const bridgePath = join(dir, "changed-bridge.py"), custodyPath = join(dir, "changed-custody.json")
    await writeFile(bridgePath, "changed bridge", { mode: 0o600 }); await writeFile(custodyPath, "{}", { mode: 0o600 })
    const config = { mode: "prepare", paidApprovalPath: null, documentedContract: managedDocumentedCreateContract, scope: f.input.scope,
      tariff, receiptPath: f.input.receiptPath, credentialPath: "/must-not-read/provider.env", bridge: { python: "/usr/local/bin/python3",
        path: bridgePath, custodyPath, sha256: "2814c0e6ad88292dcd76efbb23f4520c9b56f1a8eddf28d182e2f4149388b5c3",
        custodySha256: "056df1921a655a0940a36c12e30c2c31d4db5f4aaa39f3b819469baae275c224" } }
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Local bridge custody changed")
    await writeFile(configPath, JSON.stringify({ ...config, mode: "documented-create" }))
    await expect(runManagedEvaluationOperatorFromConfig(configPath)).rejects.toThrow("Separate paid execution approval required")
    expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
  })
  it("prepares without ports, credentials, ledger or network", async () => {
    expect(await runManagedEvaluationOperator()).toEqual({ state: "prepared", dispatchAllowed: false, maximumExposureMicrodollars: null })
    const f = await fixture()
    expect(await runManagedEvaluationOperator({ ...f.input, mode: "prepare" })).toMatchObject({ dispatchAllowed: false })
    expect(f.input.readPaidApproval).not.toHaveBeenCalled(); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.commands).toHaveLength(0)
  })
  it("requires separate paid approval before any DB or credential access", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input, readPaidApproval: async () => null })).rejects.toThrow("Separate paid")
    expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.commands).toHaveLength(0); expect(f.http).toHaveLength(0)
  })
  it("honors an already stopped operator before approval or credential reads", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input, signal: AbortSignal.abort() })).rejects.toThrow("operator stopped")
    expect(f.input.readPaidApproval).not.toHaveBeenCalled(); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.commands).toHaveLength(0)
  })
  it("rejects synthetic pricing before reservation or credential use", async () => {
    const f = await fixture()
    await expect(runManagedEvaluationOperator({ ...f.input, tariff: { ...tariff, version: "synthetic-v1" } })).rejects.toThrow("preflight denied")
    expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled()
  })
  it("rejects the previous Astra request hash while retaining the v1 behavior contract", async () => {
    const f = await fixture()
    const request = managedEvaluationRequest(dataBinding, { binding: dataBinding, accessAllowed: true })
    const oldRequest = { ...request, agent: { ...request.agent, model: "gpt-6-astra" } }
    f.approval.authorization.configurationHash = createHash("sha256").update(JSON.stringify(oldRequest)).digest("hex")
    expect(f.approval.authorization.configurationHash).not.toBe(configurationHash)
    expect(managedEvaluation.version).toBe("m1a-synthetic-v1")
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow("preflight denied")
    expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
  })
  it("reserves and verifies authoritative project before credentials; mismatch sends no HTTP", async () => {
    const f = await fixture()
    const client = await f.input.loadClient(); client.project = "wrong_project"; f.input.loadClient.mockClear()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.commands.map(c => c.action)).toEqual(["reserve", "read"])
    expect(f.input.loadClient).toHaveBeenCalledTimes(1); expect(f.http).toHaveLength(0)
    expect(f.input.localLedger.assertTarget).toHaveBeenCalledTimes(2)
  })
  it("retains a lost create and refuses restarting its receipt without another POST", async () => {
    const f = await fixture(); f.lostCreate()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: null })
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.http).toHaveLength(1); expect(f.commands.filter(c => c.action === "transport")).toMatchObject([{ state: "unknown" }])
    expect((await f.receipt()).at(-1)).toMatchObject({ sessionId: null, maximumExposureMicrodollars: null })
  })
  it("persists only the original sanitized provider failure when ledger observation also fails", async () => {
    const f = await fixture(); f.rejectCreateAndFailObservation()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: null })
    const rows = await f.receipt()
    expect(rows.at(-1)).toMatchObject({ phase: "reconciliation_required", maximumExposureMicrodollars: null,
      failure: { httpStatus: 403, providerRequestId: "req_denied_fixture", providerErrorCode: "forbidden" } })
    expect(JSON.stringify(rows)).not.toMatch(/private prompt|private-param|private-body|sk-proj-secret|private accounting failure/)
    expect(f.http).toHaveLength(1)
    expect(f.commands.filter(c => c.action === "transport")).toMatchObject([{ state: "unknown", requestId: "req_denied_fixture" }])
    await expect(runManagedEvaluationOperator(f.input)).rejects.toThrow()
    expect(f.http).toHaveLength(1)
  })
  it.each([["spend_control", "spend_control"], ["spend_control.limit", "spend_control.limit"],
    ["spend_control sk-proj-secret", null], ["agent.unrecognized", null]])(
    "persists only allowlisted provider parameter names without changing the paid request: %s", async (parameter, expected) => {
      const f = await fixture(true); f.rejectCreateWithParameter(parameter)
      expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: null })
      const rows = await f.receipt()
      expect(rows.at(-1)).toMatchObject({ failure: { httpStatus: 400, providerRequestId: "req_denied_fixture",
        providerErrorCode: "unknown_parameter", providerErrorParameter: expected } })
      expect(JSON.stringify(rows)).not.toMatch(/private prompt|private-body|sk-proj-secret|agent.unrecognized/)
      expect(f.http).toHaveLength(1)
      expect(createHash("sha256").update(JSON.stringify(f.http[0].body)).digest("hex")).toBe(configurationHash)
      expect(f.commands.some(c => c.action === "retrieve" || c.action === "cancel")).toBe(false)
    })
  it("stops on missing original timestamps and preserves stop-only cancellation", async () => {
    const f = await fixture(); f.missingTimestamp()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.http.filter(r => r.method === "POST")).toHaveLength(2)
    expect(f.http.at(-1)?.body).toMatchObject({ events: [{ type: "agent.session.input.cancel" }] })
  })
  it("recovers a durably saved create after access revocation and cancels only that session", async () => {
    const f = await fixture(); f.revokeAtCreate()
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required", sessionId: "sess_1" })
    expect(f.http.map(r => r.method)).toEqual(["POST", "POST"])
    expect(f.http[1].url).toBe("https://api.openai.com/v1/agents/sessions/sess_1/events")
    expect(f.http[1].body).toEqual({ events: [{ type: "agent.session.input.cancel" }] })
  })
  it("stops before provider work if the local-target guard fails", async () => {
    const f = await fixture(); f.input.localLedger.assertTarget.mockRejectedValue(new Error("Wrong DB"))
    expect(await runManagedEvaluationOperator(f.input)).toMatchObject({ state: "reconciliation_required" })
    expect(f.commands).toHaveLength(0); expect(f.input.loadClient).not.toHaveBeenCalled(); expect(f.http).toHaveLength(0)
  })
  it("runs exactly one session, one function, two followups, completed-turn recovery and cancellation", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await fixture(), running = runManagedEvaluationOperator(f.input)
    await finishObservation(f, 0); await finishObservation(f, 1); await finishObservation(f, 2)
    expect(await running).toMatchObject({ state: "sequence_observed", recoveryScope: "completed_turn_history_only", activeStreamReplayQualified: false,
      reconciliationRequired: true, cleanup: "separate_approval_required" })
    const posts = f.http.filter(r => r.method === "POST")
    expect(posts).toHaveLength(5)
    expect(posts[0].url).toBe("https://api.openai.com/v1/agents/sessions")
    expect(f.observations).toHaveLength(18)
    expect(f.observations.slice(0, 3)).toMatchObject([{ usage: null }, { usage: { outputTokens: 2 } }, { usage: { outputTokens: 3 } }])
    const receipt = await f.receipt()
    expect(receipt.find(r => r.phase === "application_access_denied")).toMatchObject({ handlerInvoked: false })
    expect(receipt.filter(r => r.phase === "turn_bound").map(r => r.startedAt)).toEqual(f.attempts.map(a => a.startedAt))
    expect(JSON.stringify(receipt)).not.toContain("offline-fixture-key")
    expect(f.commands.filter(c => c.action === "reserve")).toHaveLength(2) // Same-run readback, not replacement permission.
  })
  it("keeps unknown usage unresolved and never starts the next turn", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await fixture(); f.unknownUsage(); const running = runManagedEvaluationOperator(f.input)
    await finishObservation(f, 0)
    expect(await running).toMatchObject({ state: "reconciliation_required" })
    expect(f.attempts).toHaveLength(1); expect(f.observations).toHaveLength(6)
  })
  it("uses the original deadline, cancels once and does not continue after timeout", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await fixture(); f.neverFinish(); const running = runManagedEvaluationOperator(f.input)
    await vi.waitFor(() => expect(f.http.filter(r => r.method === "POST")).toHaveLength(2))
    await vi.advanceTimersByTimeAsync(120_001)
    await vi.waitFor(() => expect(f.tickets.size).toBe(1)); await vi.advanceTimersByTimeAsync(16_001)
    expect(await running).toMatchObject({ state: "reconciliation_required" })
    expect(f.http.filter(r => JSON.stringify(r.body).includes("input.cancel"))).toHaveLength(1)
    expect(f.attempts).toHaveLength(1)
  })
  it("withholds history after revocation and retains metadata-only cancellation/usage", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
    const f = await fixture(); f.revokeAtFunction(); const running = runManagedEvaluationOperator(f.input)
    await finishObservation(f, 0)
    expect(await running).toMatchObject({ state: "reconciliation_required" })
    expect(f.attempts).toHaveLength(1)
    expect(f.http.filter(r => JSON.stringify(r.body).includes("input.cancel"))).toHaveLength(1)
    expect((await f.receipt()).some(r => r.phase === "reconnected")).toBe(false)
  })
  it("requires separate cleanup approval and never repeats a claimed deletion", async () => {
    const f = await fixture(), cleanup = vi.fn(async () => ({ publicRemovalVerified: true as const, reconciliationRequired: true as const }))
    const input = { scope, savedSessionId: "sess_1", receiptPath: join(directories.at(-1)!, "cleanup.jsonl"), harness: { cleanup }, approval: null }
    await expect(cleanupManagedEvaluation(input)).rejects.toThrow("Separate exact")
    expect(cleanup).not.toHaveBeenCalled()
    const approved = { ...input, approval: { purpose: "delete_saved_synthetic_session" as const, approvalReference: "separate-cleanup", runId: scope.runId, sessionId: "sess_1" } }
    expect(await cleanupManagedEvaluation(approved)).toMatchObject({ publicRemovalVerified: true, reconciliationRequired: true })
    await expect(cleanupManagedEvaluation(approved)).rejects.toThrow()
    expect(cleanup).toHaveBeenCalledTimes(1); expect(f.http).toHaveLength(0)
  })
})

/** Explicit P10-only opt-in. A configured prepare run stays inert; execution also
 * needs the separate paid receipt and activated exact local P09 authorization.
 * No default .env, native fixture, account mutation or cleanup is installed here. */
it.skipIf(!process.env.P02_MANAGED_OPERATOR_CONFIG)("explicitly configured M1a operator entry", async () => {
  const result = await runManagedEvaluationOperatorFromConfig(process.env.P02_MANAGED_OPERATOR_CONFIG)
  expect(["prepared", "sequence_observed", "create_diagnostic_observed", "cancellation_observed"]).toContain(result.state)
  if (result.state === "create_diagnostic_observed")
    expect(result).toMatchObject({ qualificationComplete: false, reconciliationRequired: true })
  if (result.state === "prepared" && ("diagnosticContract" in result || "documentedContract" in result || "qualificationLimits" in result || "cancellationLimits" in result))
    expect(result).toMatchObject({ dispatchAllowed: false, bridgeFilesVerified: true, databaseInspected: false })
  if (result.state === "prepared" && "cancellationLimits" in result)
    expect(result).toMatchObject({ cancellationLimits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS,
      configurationVersion: managedCancellationRequalification.version, configurationHash: managedCancellationRequalification.configurationHash,
      sessionSpendThreshold: "ABSENT", maximumExpense: "UNKNOWN", requestBytes: 498, credentialRead: false, providerIO: false })
  if (result.state === "prepared" && "qualificationLimits" in result)
    expect(result).toMatchObject({ qualificationLimits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS,
      configurationVersion: managedDocumentedQualification.version, configurationHash: managedDocumentedQualification.configurationHash,
      sessionSpendThreshold: "ABSENT", maximumExpense: "UNKNOWN", requestBytes: 832, credentialRead: false, providerIO: false })
  if (result.state === "prepared" && "documentedContract" in result)
    expect(result).toMatchObject({ documentedContract: managedDocumentedCreateContract, configurationHash: managedDocumentedCreate.configurationHash,
      sessionSpendThreshold: "ABSENT", maximumExpense: "UNKNOWN", requestBytes: 832, credentialRead: false, providerIO: false })
}, 420_000)
