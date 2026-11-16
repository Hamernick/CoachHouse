import { describe, expect, it, vi } from "vitest"
import { evaluateManagedAdmission, evaluateManagedExceptionAdmission, evaluateDocumentedCreateAdmission, evaluateDocumentedQualificationAdmission, evaluateCancellationRequalificationAdmission, createManagedUsageProjection, reconcileManagedUsage, MANAGED_EVALUATION_CONTAINMENT, managedUsageRetrievalDue } from "@/features/ai-credits/server/managed-accounting"
import { MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, MANAGED_CANCELLATION_REQUALIFICATION_LIMITS } from "@/features/ai-credits/managed-types"
import type { ManagedCancellationRequalificationAuthorization, ManagedCancellationRequalificationExposure, ManagedDocumentedQualificationAuthorization, ManagedDocumentedQualificationExposure, ManagedDocumentedCreateAuthorization, ManagedDocumentedCreateExposure, ManagedEvaluationPolicy, ManagedEvaluationException, ManagedExposureSnapshot } from "@/features/ai-credits/managed-types"
import { managedAiAccounting } from "@/features/ai-credits/server/accounting"

const rpc = vi.hoisted(() => vi.fn())
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc }) }))

// Qualified bounds below are synthetic fixtures, never provider qualification.
const policy: ManagedEvaluationPolicy = {
  configurationHash: "fixture-config", model: "gpt-6.1-sol", authorizedMicrodollars: 100,
  maximumExposureMicrodollars: 60, boundEvidence: "synthetic-fixture-only",
  accountQualified: true, processingQualified: true, deadlineAt: 1000,
}
const exposure: ManagedExposureSnapshot = {
  outstandingMicrodollars: 40, activeEvaluations: 0, unresolvedOperations: 0,
  admittedAttempts: 0, cancelRequested: false,
}

describe("managed evaluation preflight (not a durable reservation)", () => {
  it("keeps actual unqualified configuration closed despite a session threshold", () => {
    expect(MANAGED_EVALUATION_CONTAINMENT.sessionSpendLimitCents).toBe(100)
    expect(evaluateManagedAdmission({ ...policy, authorizedMicrodollars: 0, maximumExposureMicrodollars: null }, exposure, 0))
      .toEqual({ allowed: false, reason: "spend_not_authorized" })
    expect(evaluateManagedAdmission({ ...policy, maximumExposureMicrodollars: null }, exposure, 0))
      .toEqual({ allowed: false, reason: "provider_exposure_unbounded" })
  })
  it("includes outstanding unknown operations instead of just new cost", () => {
    expect(evaluateManagedAdmission(policy, exposure, 0)).toEqual({ allowed: true, reserveMicrodollars: 60 })
    expect(evaluateManagedAdmission(policy, { ...exposure, outstandingMicrodollars: 41 }, 0))
      .toEqual({ allowed: false, reason: "budget_exhausted" })
  })
  it.each([
    { patch: { activeEvaluations: 1 }, reason: "concurrency_exhausted" },
    { patch: { unresolvedOperations: 1 }, reason: "reconciliation_backlog" },
    { patch: { admittedAttempts: 3 }, reason: "attempts_exhausted" },
    { patch: { cancelRequested: true }, reason: "admission_closed" },
    { patch: { outstandingMicrodollars: null }, reason: "outstanding_exposure_unknown" },
    { patch: { outstandingMicrodollars: -1 }, reason: "invalid_accounting_input" },
    { patch: { activeEvaluations: NaN }, reason: "invalid_accounting_input" },
  ])("denies $reason", ({ patch, reason }) => {
    expect(evaluateManagedAdmission(policy, { ...exposure, ...patch }, 0)).toEqual({ allowed: false, reason })
  })
  it.each([
    { patch: { accountQualified: false }, reason: "preflight_unqualified" },
    { patch: { processingQualified: false }, reason: "preflight_unqualified" },
    { patch: { maximumExposureMicrodollars: 0 }, reason: "provider_exposure_unbounded" },
    { patch: { boundEvidence: null }, reason: "provider_exposure_unbounded" },
    { patch: { model: "changed-model" }, reason: "configuration_changed" },
    { patch: { model: "gpt-6-astra" }, reason: "configuration_changed" },
  ])("denies changed/unqualified policy $reason", ({ patch, reason }) => {
    expect(evaluateManagedAdmission({ ...policy, ...patch }, exposure, 0)).toEqual({ allowed: false, reason })
  })
  it("closes at deadline without representing it as cancellation or cost cessation", () => {
    expect(evaluateManagedAdmission(policy, exposure, 1000)).toEqual({ allowed: false, reason: "admission_closed" })
    expect(exposure.outstandingMicrodollars).toBe(40)
  })
  it("uses finite retrieval only and retains liability after the window", () => {
    expect(managedUsageRetrievalDue({ startedAt: 0, now: 0, attempts: 0 }).action).toBe("retrieve_existing")
    expect(managedUsageRetrievalDue({ startedAt: 0, now: 500, attempts: 1 }).action).toBe("wait")
    expect(managedUsageRetrievalDue({ startedAt: 0, now: 1000, attempts: 1 }).action).toBe("retrieve_existing")
    expect(managedUsageRetrievalDue({ startedAt: 0, now: 60000, attempts: 1 }))
      .toEqual({ action: "accounting_review", retainExposure: true })
    expect(managedUsageRetrievalDue({ startedAt: 0, now: 31000, attempts: 6 }).action).toBe("accounting_review")
  })
})

describe("explicit synthetic exception preflight (never dispatch permission)", () => {
  const authorization: ManagedEvaluationException = {
    mode: "synthetic_one_test_exception", id: "one-test", approvalReference: "synthetic-approval",
    unknownExpenseAccepted: true, evaluationId: "evaluation", organizationId: "org", actorId: "actor",
    providerProjectId: "proj_fixture", configurationHash: "fixed", model: "gpt-6.1-sol",
    tariff: { model: "gpt-6.1-sol", version: "openai-gpt-6.1-sol-standard-2026-11-14", inputMicrodollarsPerMillion: 2000000,
      cachedMicrodollarsPerMillion: 100000, outputMicrodollarsPerMillion: 10000000, microdollarsPerCredit: 2000 },
    scope: { conversationId: "conversation", configurationVersion: "v1", accessRevision: "a1" },
    maximumExposureMicrodollars: null, boundEvidence: null, sessionSpendThresholdCents: 100,
    deadlineAt: 360000, accountQualified: true, processingQualified: true,
  }
  const input = () => ({ authorization, binding: { ...authorization, scope: { ...authorization.scope }, tariff: { ...authorization.tariff } },
    authorizationConsumed: false, exposure: { ...exposure, outstandingMicrodollars: 0 }, now: 0 })
  const diagnosticInput = () => {
    const diagnostic: NonNullable<ManagedEvaluationException["diagnostic"]> = { purpose: "create_only", retainedRunId: "retained-run",
      retainedAuthorizationId: "retained-approval", retainedConfigurationHash: "retained-config", acceptedConcurrentUnknownExposure: true }
    const prior: NonNullable<ManagedExposureSnapshot["retainedRun"]> = { runId: diagnostic.retainedRunId,
      authorizationId: diagnostic.retainedAuthorizationId, configurationHash: diagnostic.retainedConfigurationHash,
      organizationId: authorization.organizationId, actorId: authorization.actorId, providerProjectId: authorization.providerProjectId,
      model: authorization.model, status: "reconciling", providerCostState: "unconfirmed", maximumExposureMicrodollars: null,
      settled: false, memberChargeCredits: 0, providerSessionId: null, diagnostic: false, diagnosticAlreadyReserved: false }
    return { ...input(), authorization: { ...authorization, diagnostic }, binding: { ...input().binding, diagnostic: { ...diagnostic } },
      exposure: { outstandingMicrodollars: null, activeEvaluations: 1, unresolvedOperations: 1, admittedAttempts: 1,
        cancelRequested: false, retainedRun: prior } as ManagedExposureSnapshot }
  }
  it("permits only the named diagnostic preflight, preserving both unknown liability and the predecessor", () => {
    const request = diagnosticInput(), before = JSON.stringify(request)
    expect(evaluateManagedExceptionAdmission(request)).toEqual({ allowed: true, authorizationId: "one-test", maximumExposureMicrodollars: null })
    expect(JSON.stringify(request)).toBe(before)
    expect(evaluateManagedExceptionAdmission({ ...request, authorization }).allowed).toBe(false)
    expect(evaluateManagedAdmission(policy, request.exposure, 0).allowed).toBe(false)
  })
  it.each([
    { runId: "different" }, { authorizationId: "different" }, { configurationHash: "different" },
    { organizationId: "different" }, { actorId: "different" }, { providerProjectId: "proj_other" }, { model: "gpt-6-astra" },
    { status: "succeeded" }, { providerCostState: "measured" }, { maximumExposureMicrodollars: 0 },
    { settled: true }, { memberChargeCredits: 1 }, { providerSessionId: "now-known" },
    { diagnostic: true }, { diagnosticAlreadyReserved: true },
  ])("rejects altered predecessor, chain or consumed diagnostic %j", patch => {
    const request = diagnosticInput()
    request.exposure.retainedRun = { ...request.exposure.retainedRun, ...patch } as NonNullable<ManagedExposureSnapshot["retainedRun"]>
    expect(evaluateManagedExceptionAdmission(request).allowed).toBe(false)
  })
  it.each([
    { outstandingMicrodollars: 0 }, { activeEvaluations: 0 }, { activeEvaluations: 2 },
    { unresolvedOperations: 0 }, { unresolvedOperations: 2 }, { admittedAttempts: 0 }, { admittedAttempts: 2 },
    { retainedRun: undefined }, { cancelRequested: true },
  ])("cannot hide additional liability or override stopped admission %j", patch => {
    const request = diagnosticInput()
    expect(evaluateManagedExceptionAdmission({ ...request, exposure: { ...request.exposure, ...patch } }).allowed).toBe(false)
  })
  it("requires separate matching explicit acceptance, a fresh identity and an unused approval", () => {
    const request = diagnosticInput()
    expect(evaluateManagedExceptionAdmission({ ...request, binding: { ...request.binding, diagnostic: undefined } }).allowed).toBe(false)
    expect(evaluateManagedExceptionAdmission({ ...request, authorizationConsumed: true }).allowed).toBe(false)
    for (const patch of [{ evaluationId: "retained-run" }, { id: "retained-approval" }]) {
      const authz = { ...request.authorization, ...patch }
      expect(evaluateManagedExceptionAdmission({ ...request, authorization: authz, binding: { ...request.binding, ...patch } }).allowed).toBe(false)
    }
    const diagnostic = { ...request.authorization.diagnostic, acceptedConcurrentUnknownExposure: false } as unknown as NonNullable<ManagedEvaluationException["diagnostic"]>
    expect(evaluateManagedExceptionAdmission({ ...request, authorization: { ...request.authorization, diagnostic },
      binding: { ...request.binding, diagnostic } }).allowed).toBe(false)
  })
  it("is absent by default and never fabricates a numeric reservation", () => {
    expect(evaluateManagedExceptionAdmission({ ...input(), authorization: null }).allowed).toBe(false)
    expect(evaluateManagedExceptionAdmission(input())).toEqual({ allowed: true, authorizationId: "one-test", maximumExposureMicrodollars: null })
    expect(evaluateManagedAdmission({ ...policy, maximumExposureMicrodollars: null, boundEvidence: null }, exposure, 0).allowed).toBe(false)
  })
  it.each(["evaluationId", "organizationId", "actorId", "providerProjectId", "configurationHash"] as const)("binds %s", key => {
    const request = input(); request.binding[key] = "changed"
    expect(evaluateManagedExceptionAdmission(request).allowed).toBe(false)
  })
  it.each(["conversationId", "configurationVersion", "accessRevision"] as const)("binds scope %s", key => {
    const request = input(); request.binding.scope[key] = "changed"
    expect(evaluateManagedExceptionAdmission(request).allowed).toBe(false)
  })
  it.each([
    { approvalReference: "" }, { mode: "proven_bound" }, { unknownExpenseAccepted: false },
    { maximumExposureMicrodollars: 1000000 }, { boundEvidence: "100-cent threshold" },
    { sessionSpendThresholdCents: 101 }, { accountQualified: false }, { processingQualified: false },
    { deadlineAt: 360001 }, { deadlineAt: 0 }, { model: "other" }, { providerProjectId: "" },
  ])("rejects changed or missing qualification %j", patch => {
    expect(evaluateManagedExceptionAdmission({ ...input(), authorization: { ...authorization, ...patch } as ManagedEvaluationException }).allowed).toBe(false)
  })
  it("requires an unused authorization even after a lost reserve response", () => {
    expect(evaluateManagedExceptionAdmission({ ...input(), authorizationConsumed: true })).toEqual({ allowed: false, reason: "exception_consumed" })
  })
  it("rejects the previous Astra approval even when its binding and tariff agree", () => {
    const previous = { ...authorization, model: "gpt-6-astra", tariff: { ...authorization.tariff, model: "gpt-6-astra",
      version: "openai-gpt-6-astra-standard-2026-11-14", inputMicrodollarsPerMillion: 10000000,
      cachedMicrodollarsPerMillion: 1000000, outputMicrodollarsPerMillion: 50000000 } } as unknown as ManagedEvaluationException
    expect(evaluateManagedExceptionAdmission({ ...input(), authorization: previous, binding: previous }))
      .toEqual({ allowed: false, reason: "exception_configuration_conflict" })
  })
  it.each([
    { version: "synthetic-v1" }, { inputMicrodollarsPerMillion: 0 }, { cachedMicrodollarsPerMillion: 0 },
    { outputMicrodollarsPerMillion: 0 }, { microdollarsPerCredit: 10 }, { model: "different" },
    { webSearchMicrodollarsPerCall: 0 },
  ])("rejects tariff substitution against reviewed authorization %j", patch => {
    const request = input()
    expect(evaluateManagedExceptionAdmission({ ...request, binding: { ...request.binding, tariff: { ...request.binding.tariff, ...patch } } }).allowed).toBe(false)
  })
  it.each([
    { outstandingMicrodollars: null }, { activeEvaluations: 1 }, { unresolvedOperations: 1 },
    { admittedAttempts: 1 }, { cancelRequested: true }, { outstandingMicrodollars: -1 },
  ])("cannot override existing uncertain liability or stop state %j", patch => {
    const request = input()
    expect(evaluateManagedExceptionAdmission({ ...request, exposure: { ...request.exposure, ...patch } }).allowed).toBe(false)
  })
})

describe("managed metadata through the shared accounting port", () => {
  const metadata = () => ({ admissionOpen: false,
    authorization: { mode: "synthetic_one_test_exception", id: "fixture", approvalReference: "fixture-approval",
      providerProjectId: "proj_fixture", deadlineAt: "2026-11-14T12:06:00+00:00" },
    attempts: [{ attemptId: "attempt1", kind: "start", payloadHash: "a".repeat(64),
      startedAt: "2026-11-14T12:00:00.123456+00:00", turnId: "turn1", outcome: "running" }],
  })
  const read = (action: "read" | "read_stop" = "read") => managedAiAccounting({ action, operationId: "operation", organizationId: "org", actorId: "actor" })
  it("preserves the named diagnostic approval and sends a rootless metadata ticket without inventing a turn", async () => {
    const diagnostic = { purpose: "create_only", retainedRunId: "prior", retainedAuthorizationId: "prior-auth",
      retainedConfigurationHash: "prior-hash", acceptedConcurrentUnknownExposure: true }
    const data = metadata()
    rpc.mockResolvedValueOnce({ data: { ...data, authorization: { ...data.authorization, diagnostic } }, error: null })
    expect((await read()).authorization?.diagnostic).toEqual(diagnostic)
    rpc.mockResolvedValueOnce({ data: { retrieve: true, sequence: 1, retainExposure: true }, error: null })
    await managedAiAccounting({ action: "retrieve", scope: "session_metadata", operationId: "operation", organizationId: "org",
      actorId: "actor", attemptId: "start", sessionId: "saved-session", observationId: "get1" })
    expect(rpc).toHaveBeenLastCalledWith("managed_workspace_ai_accounting", { p_action: "retrieve", p_id: "operation", p_org_id: "org", p_actor_id: "actor",
      p_payload: { scope: "session_metadata", attemptId: "start", sessionId: "saved-session", observationId: "get1" } })
  })
  it.each(["read", "read_stop"] as const)("preserves original clock and approval metadata on %s, dropping unlisted fields", async action => {
    const data = metadata()
    rpc.mockResolvedValueOnce({ data: { ...data, privateText: "secret", authorization: { ...data.authorization, key: "secret" },
      attempts: [{ ...data.attempts[0], prompt: "secret" }] }, error: null })
    expect(await read(action)).toEqual(data)
    expect(rpc).toHaveBeenLastCalledWith("managed_workspace_ai_accounting", { p_action: action, p_id: "operation", p_org_id: "org", p_actor_id: "actor", p_payload: {} })
  })
  it("retains a missing legacy timestamp without inventing a new admission", async () => {
    const data = metadata()
    rpc.mockResolvedValueOnce({ data: { ...data, attempts: [{ ...data.attempts[0], startedAt: null }] }, error: null })
    expect((await read()).attempts?.[0].startedAt).toBeNull()
  })
  it.each([
    { field: "authorization", patch: { mode: "unrecognized" } },
    { field: "authorization", patch: { deadlineAt: "not-a-date" } },
    { field: "authorization", patch: { approvalReference: null } },
    { field: "authorization", patch: { providerProjectId: null } },
    { field: "attempt", patch: { startedAt: "not-a-date" } },
    { field: "attempt", patch: { kind: "function" } },
    { field: "attempt", patch: { payloadHash: "unknown" } },
  ])("fails closed on malformed metadata $patch", async ({ field, patch }) => {
    const data = metadata()
    rpc.mockResolvedValueOnce({ data: field === "authorization" ? { ...data, authorization: { ...data.authorization, ...patch } }
      : { ...data, attempts: [{ ...data.attempts[0], ...patch }] }, error: null })
    await expect(read()).rejects.toThrow()
  })
})


describe("documented create once with two retained unknown liabilities", () => {
  const input = () => {
    const retainedPair: ManagedDocumentedCreateAuthorization["retainedPair"] = {
      original: { runId: "original", authorizationId: "original-approval", configurationHash: "old-hash" },
      diagnostic: { runId: "diagnostic", authorizationId: "diagnostic-approval", configurationHash: "old-hash" },
      acceptedAggregateUnknownExposure: true,
    }
    const authorization: ManagedDocumentedCreateAuthorization = {
      mode: "synthetic_documented_create_once", id: "new-approval", approvalReference: "separately-reviewed",
      evaluationId: "new-run", organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      configurationHash: "new-hash", model: "gpt-6.1-sol", scope: { conversationId: "c", configurationVersion: "v1", accessRevision: "a1" },
      tariff: { version: "fixture", model: "gpt-6.1-sol", inputMicrodollarsPerMillion: 2, cachedMicrodollarsPerMillion: 1,
        outputMicrodollarsPerMillion: 10, microdollarsPerCredit: 2000 },
      maximumExposureMicrodollars: null, boundEvidence: null, unknownExpenseAccepted: true,
      sessionSpendThresholdCents: null, absentSessionThresholdAccepted: true, retainedPair,
      deadlineAt: 360000, accountQualified: true, processingQualified: true,
    }
    const common = { mode: "synthetic_one_test_exception" as const, organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      model: "gpt-6.1-sol", status: "reconciling" as const, providerCostState: "unconfirmed" as const,
      maximumExposureMicrodollars: null, settled: false as const, memberChargeCredits: 0 as const, providerSessionId: null,
      admittedStarts: 1 as const, functionCalls: 0 as const, observedHighWaterMicrodollars: 500 }
    const exposure: ManagedDocumentedCreateExposure = {
      outstandingMicrodollars: null, activeEvaluations: 2, unresolvedOperations: 2, admittedAttempts: 2,
      cancelRequested: false, documentedCreateAlreadyReserved: false,
      original: { ...common, ...retainedPair.original },
      diagnostic: { ...common, ...retainedPair.diagnostic, diagnostic: { purpose: "create_only",
        retainedRunId: "original", retainedAuthorizationId: "original-approval", retainedConfigurationHash: "old-hash", acceptedConcurrentUnknownExposure: true } },
    }
    return { authorization, binding: { ...authorization, retainedPair: structuredClone(retainedPair) }, exposure, authorizationConsumed: false, now: 0 }
  }
  it("retains both immutable liabilities and rejects old profile downgrade", () => {
    const request = input(), before = JSON.stringify(request)
    expect(evaluateDocumentedCreateAdmission(request)).toEqual({ allowed: true, authorizationId: "new-approval", maximumExposureMicrodollars: null })
    expect(JSON.stringify(request)).toBe(before)
    expect(evaluateManagedExceptionAdmission(request as unknown as Parameters<typeof evaluateManagedExceptionAdmission>[0]).allowed).toBe(false)
    expect(evaluateManagedAdmission(policy, request.exposure, 0).allowed).toBe(false)
  })
  it.each([
    { sessionSpendThresholdCents: 100 }, { absentSessionThresholdAccepted: false }, { unknownExpenseAccepted: false },
    { mode: "synthetic_one_test_exception" }, { maximumExposureMicrodollars: 0 }, { boundEvidence: "estimate" },
    { approvalReference: "" }, { id: "original-approval" }, { id: "diagnostic-approval" }, { evaluationId: "original" },
    { model: "gpt-6-astra" }, { accountQualified: false }, { processingQualified: false }, { deadlineAt: 360001 },
    { deadlineAt: 0 }, { diagnostic: {} }, { retainedPair: null },
  ])("rejects absent acceptance, changed contract or reused authorization %j", patch => {
    const request = input()
    request.authorization = { ...request.authorization, ...patch } as ManagedDocumentedCreateAuthorization
    expect(evaluateDocumentedCreateAdmission(request).allowed).toBe(false)
  })
  it.each([
    { outstandingMicrodollars: 0 }, { activeEvaluations: 3 }, { unresolvedOperations: 3 }, { admittedAttempts: 3 },
    { documentedCreateAlreadyReserved: true }, { cancelRequested: true }, { original: null }, { diagnostic: null },
  ])("rejects missing pair, extra backlog or any previous successor %j", patch => {
    const request = input()
    request.exposure = { ...request.exposure, ...patch } as ManagedDocumentedCreateExposure
    expect(evaluateDocumentedCreateAdmission(request).allowed).toBe(false)
  })
  it.each([
    { runId: "wrong" }, { authorizationId: "wrong" }, { configurationHash: "wrong" }, { mode: "synthetic_documented_create_once" },
    { organizationId: "wrong" }, { actorId: "wrong" }, { providerProjectId: "wrong" }, { model: "wrong" },
    { status: "succeeded" }, { settled: true }, { providerCostState: "measured" }, { maximumExposureMicrodollars: 0 },
    { providerSessionId: "known" }, { memberChargeCredits: 1 }, { admittedStarts: 2 }, { functionCalls: 1 }, { observedHighWaterMicrodollars: -1 },
  ])("rejects altered predecessors %j", patch => {
    for (const role of ["original", "diagnostic"] as const) {
      const request = input()
      Object.assign(request.exposure[role], patch)
      expect(evaluateDocumentedCreateAdmission(request).allowed).toBe(false)
    }
  })
  it("rejects broken predecessor relationship, altered scope/rates, consumed authorization and pair binding", () => {
    const request = input()
    request.exposure.diagnostic.diagnostic.retainedRunId = "different"
    expect(evaluateDocumentedCreateAdmission(request).allowed).toBe(false)
    for (const mutate of [
      (r: ReturnType<typeof input>) => { r.authorizationConsumed = true },
      (r: ReturnType<typeof input>) => { r.binding.retainedPair.original.configurationHash = "wrong" },
      (r: ReturnType<typeof input>) => { r.binding.scope = { ...r.binding.scope, accessRevision: "new" } },
      (r: ReturnType<typeof input>) => { r.binding.tariff = { ...r.binding.tariff, outputMicrodollarsPerMillion: 11 } },
    ]) { const r = input(); mutate(r); expect(evaluateDocumentedCreateAdmission(r).allowed).toBe(false) }
  })
  it("parses explicit readback and rejects missing acceptance and old-mode contamination", async () => {
    const request = input(), { retainedPair } = request.authorization
    const authorization = { mode: "synthetic_documented_create_once", id: "new-approval", approvalReference: "approval",
      providerProjectId: "proj_fixture", deadlineAt: "2026-11-15T12:00:00Z", sessionSpendThresholdCents: null,
      absentSessionThresholdAccepted: true, retainedPair }
    const read = () => managedAiAccounting({ action: "read", operationId: "new-run", organizationId: "org", actorId: "actor" })
    rpc.mockResolvedValueOnce({ data: { authorization }, error: null })
    expect((await read()).authorization).toEqual(authorization)
    for (const patch of [{ sessionSpendThresholdCents: undefined }, { absentSessionThresholdAccepted: undefined },
      { retainedPair: undefined }, { mode: "synthetic_one_test_exception" }, { diagnostic: {} }]) {
      rpc.mockResolvedValueOnce({ data: { authorization: { ...authorization, ...patch } }, error: null })
      await expect(read()).rejects.toThrow()
    }
  })
})


describe("one fresh complete documented qualification with three retained liabilities", () => {
  const originalInput = () => {
    const retainedPair: ManagedDocumentedCreateAuthorization["retainedPair"] = {
      original: { runId: "original", authorizationId: "original-approval", configurationHash: "old-hash" },
      diagnostic: { runId: "diagnostic", authorizationId: "diagnostic-approval", configurationHash: "old-hash" },
      acceptedAggregateUnknownExposure: true,
    }
    const authorization: ManagedDocumentedCreateAuthorization = {
      mode: "synthetic_documented_create_once", id: "new-approval", approvalReference: "separately-reviewed",
      evaluationId: "new-run", organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      configurationHash: "new-hash", model: "gpt-6.1-sol", scope: { conversationId: "c", configurationVersion: "v1", accessRevision: "a1" },
      tariff: { version: "fixture", model: "gpt-6.1-sol", inputMicrodollarsPerMillion: 2, cachedMicrodollarsPerMillion: 1,
        outputMicrodollarsPerMillion: 10, microdollarsPerCredit: 2000 },
      maximumExposureMicrodollars: null, boundEvidence: null, unknownExpenseAccepted: true,
      sessionSpendThresholdCents: null, absentSessionThresholdAccepted: true, retainedPair,
      deadlineAt: 360000, accountQualified: true, processingQualified: true,
    }
    const common = { mode: "synthetic_one_test_exception" as const, organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      model: "gpt-6.1-sol", status: "reconciling" as const, providerCostState: "unconfirmed" as const,
      maximumExposureMicrodollars: null, settled: false as const, memberChargeCredits: 0 as const, providerSessionId: null,
      admittedStarts: 1 as const, functionCalls: 0 as const, observedHighWaterMicrodollars: 500 }
    const exposure: ManagedDocumentedCreateExposure = {
      outstandingMicrodollars: null, activeEvaluations: 2, unresolvedOperations: 2, admittedAttempts: 2,
      cancelRequested: false, documentedCreateAlreadyReserved: false,
      original: { ...common, ...retainedPair.original },
      diagnostic: { ...common, ...retainedPair.diagnostic, diagnostic: { purpose: "create_only",
        retainedRunId: "original", retainedAuthorizationId: "original-approval", retainedConfigurationHash: "old-hash", acceptedConcurrentUnknownExposure: true } },
    }
    return { authorization, binding: { ...authorization, retainedPair: structuredClone(retainedPair) }, exposure, authorizationConsumed: false, now: 0 }
  }
  const input = () => {
    const previous = originalInput(), pair = previous.authorization.retainedPair
    const retainedRuns: ManagedDocumentedQualificationAuthorization["retainedRuns"] = {
      original: pair.original, diagnostic: pair.diagnostic,
      documentedCreate: { runId: "documented", authorizationId: "documented-approval", configurationHash: "documented-hash", providerSessionId: "saved-session" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true,
    }
    const { retainedPair: _pair, ...base } = previous.authorization
    const authorization: ManagedDocumentedQualificationAuthorization = { ...base, mode: "synthetic_documented_qualification_once",
      id: "qualification-approval", evaluationId: "qualification-run", retainedRuns, limits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS }
    const { documentedCreateAlreadyReserved: _reserved, ...exposureBase } = previous.exposure
    const exposure: ManagedDocumentedQualificationExposure = { ...exposureBase, activeEvaluations: 3, unresolvedOperations: 3, admittedAttempts: 3,
      qualificationAlreadyReserved: false, documentedCreate: { ...previous.exposure.original, ...retainedRuns.documentedCreate,
        mode: "synthetic_documented_create_once", cancelRequested: true, retainedPair: pair } }
    return { authorization, binding: { ...authorization, retainedRuns: structuredClone(retainedRuns), limits: { ...authorization.limits } },
      exposure, authorizationConsumed: false, now: 0 }
  }
  it("accepts exact mixed-hash predecessors without modifying, settling or downgrading them", () => {
    const request = input(), before = JSON.stringify(request)
    expect(evaluateDocumentedQualificationAdmission(request)).toEqual({ allowed: true, authorizationId: "qualification-approval", maximumExposureMicrodollars: null })
    expect(JSON.stringify(request)).toBe(before)
    expect(evaluateDocumentedCreateAdmission(request as unknown as Parameters<typeof evaluateDocumentedCreateAdmission>[0]).allowed).toBe(false)
    expect(evaluateManagedExceptionAdmission(request as unknown as Parameters<typeof evaluateManagedExceptionAdmission>[0]).allowed).toBe(false)
    expect(evaluateManagedAdmission(policy, request.exposure, 0).allowed).toBe(false)
  })
  it.each([
    { absentSessionThresholdAccepted: false }, { sessionSpendThresholdCents: 100 }, { unknownExpenseAccepted: false },
    { maximumExposureMicrodollars: 0 }, { boundEvidence: "estimate" }, { accountQualified: false }, { processingQualified: false },
    { mode: "synthetic_documented_create_once" }, { model: "gpt-6-astra" }, { approvalReference: "" }, { retainedRuns: null },
    { id: "documented-approval" }, { evaluationId: "documented" }, { retainedPair: {} }, { diagnostic: {} }, { deadlineAt: 360001 },
  ])("denies reused/changed approval or absent risk acceptance %j", patch => {
    const request = input(); Object.assign(request.authorization, patch)
    expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false)
  })
  it("requires exact literal ceilings and both aggregate/concurrent-expense acceptances", () => {
    for (const key of Object.keys(MANAGED_DOCUMENTED_QUALIFICATION_LIMITS)) {
      for (const side of ["authorization", "binding"] as const) {
        const request = input(); request[side].limits = { ...request[side].limits, [key]: 999 }
        expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false)
      }
    }
    for (const key of ["acceptedAggregateUnknownExposure", "acceptedPotentialConcurrentExpense"]) {
      const request = input(); Object.assign(request.authorization.retainedRuns, { [key]: false })
      expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false)
    }
  })
  it.each([
    { runId: "wrong" }, { authorizationId: "wrong" }, { configurationHash: "old-hash" }, { providerSessionId: null },
    { cancelRequested: false }, { mode: "synthetic_documented_qualification_once" }, { retainedPair: null }, { settled: true },
    { maximumExposureMicrodollars: 0 }, { providerCostState: "measured" }, { memberChargeCredits: 1 }, { functionCalls: 1 },
    { admittedStarts: 2 }, { organizationId: "wrong" }, { actorId: "wrong" }, { observedHighWaterMicrodollars: -1 },
  ])("rejects changed third liability, unknown session or a qualification chain %j", patch => {
    const request = input(); Object.assign(request.exposure.documentedCreate, patch)
    expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false)
  })
  it.each([
    { outstandingMicrodollars: 0 }, { activeEvaluations: 2 }, { unresolvedOperations: 4 }, { admittedAttempts: 4 },
    { qualificationAlreadyReserved: true }, { cancelRequested: true },
  ])("denies reused exception or any unlisted liability %j", patch => {
    const request = input(); Object.assign(request.exposure, patch)
    expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false)
  })
  it("denies incorrect pair linkage, session binding, tariff, scope and consumed approval", () => {
    for (const mutate of [
      (r: ReturnType<typeof input>) => { r.exposure.documentedCreate.retainedPair = { ...r.exposure.documentedCreate.retainedPair,
        original: { ...r.exposure.documentedCreate.retainedPair.original, configurationHash: "wrong" } } },
      (r: ReturnType<typeof input>) => { r.binding.retainedRuns.documentedCreate.providerSessionId = "wrong" },
      (r: ReturnType<typeof input>) => { r.binding.tariff = { ...r.binding.tariff, outputMicrodollarsPerMillion: 900 } },
      (r: ReturnType<typeof input>) => { r.binding.scope = { ...r.binding.scope, accessRevision: "changed" } },
      (r: ReturnType<typeof input>) => { r.authorizationConsumed = true },
    ]) { const request = input(); mutate(request); expect(evaluateDocumentedQualificationAdmission(request).allowed).toBe(false) }
  })
  it("validates full readback and keeps new fields out of old approvals", async () => {
    const request = input(), authorization = { mode: request.authorization.mode, id: request.authorization.id, approvalReference: "approval",
      providerProjectId: "proj_fixture", deadlineAt: "2026-11-15T12:00:00Z", sessionSpendThresholdCents: null,
      absentSessionThresholdAccepted: true, retainedRuns: request.authorization.retainedRuns, limits: request.authorization.limits }
    const read = () => managedAiAccounting({ action: "read", operationId: "qualification", organizationId: "org", actorId: "actor" })
    rpc.mockResolvedValueOnce({ data: { authorization }, error: null })
    expect((await read()).authorization).toEqual(authorization)
    for (const patch of [{ limits: undefined }, { retainedRuns: undefined }, { absentSessionThresholdAccepted: undefined },
      { mode: "synthetic_documented_create_once" }, { retainedPair: {} }, { sessionSpendThresholdCents: 100 }]) {
      rpc.mockResolvedValueOnce({ data: { authorization: { ...authorization, ...patch } }, error: null }); await expect(read()).rejects.toThrow()
    }
  })
  it("uses existing provisional accounting without converting missing usage into zero expense", () => {
    const request = input(), projection = createManagedUsageProjection({ operationId: "qualification", sessionId: "fresh-session",
      model: "gpt-6.1-sol", tariff: request.authorization.tariff, reservedMicrodollars: null, exposureMode: "synthetic_documented_qualification_once" })
    const observed = reconcileManagedUsage(projection, { operationId: "qualification", sessionId: "fresh-session", turnId: "root",
      provider: "openai", model: "gpt-6.1-sol", tariffVersion: request.authorization.tariff.version, sequence: 1,
      retrievedAt: "2026-11-15T12:00:00Z", scope: "root_turn", outcome: "failed", usage: null })
    expect(observed.projection).toMatchObject({ estimatedMicrodollars: null, retainedExposureMicrodollars: null, memberChargeCredits: 0,
      providerCostState: "unconfirmed" })
  })
})


describe("single cancellation requalification retains four exact snapshots", () => {
  const originalInput = () => {
    const retainedPair: ManagedDocumentedCreateAuthorization["retainedPair"] = {
      original: { runId: "original", authorizationId: "original-approval", configurationHash: "old-hash" },
      diagnostic: { runId: "diagnostic", authorizationId: "diagnostic-approval", configurationHash: "old-hash" },
      acceptedAggregateUnknownExposure: true,
    }
    const authorization: ManagedDocumentedCreateAuthorization = {
      mode: "synthetic_documented_create_once", id: "new-approval", approvalReference: "separately-reviewed",
      evaluationId: "new-run", organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      configurationHash: "new-hash", model: "gpt-6.1-sol", scope: { conversationId: "c", configurationVersion: "v1", accessRevision: "a1" },
      tariff: { version: "fixture", model: "gpt-6.1-sol", inputMicrodollarsPerMillion: 2, cachedMicrodollarsPerMillion: 1,
        outputMicrodollarsPerMillion: 10, microdollarsPerCredit: 2000 },
      maximumExposureMicrodollars: null, boundEvidence: null, unknownExpenseAccepted: true,
      sessionSpendThresholdCents: null, absentSessionThresholdAccepted: true, retainedPair,
      deadlineAt: 360000, accountQualified: true, processingQualified: true,
    }
    const common = { mode: "synthetic_one_test_exception" as const, organizationId: "org", actorId: "actor", providerProjectId: "proj_fixture",
      model: "gpt-6.1-sol", status: "reconciling" as const, providerCostState: "unconfirmed" as const,
      maximumExposureMicrodollars: null, settled: false as const, memberChargeCredits: 0 as const, providerSessionId: null,
      admittedStarts: 1 as const, functionCalls: 0 as const, observedHighWaterMicrodollars: 500 }
    const exposure: ManagedDocumentedCreateExposure = {
      outstandingMicrodollars: null, activeEvaluations: 2, unresolvedOperations: 2, admittedAttempts: 2,
      cancelRequested: false, documentedCreateAlreadyReserved: false,
      original: { ...common, ...retainedPair.original },
      diagnostic: { ...common, ...retainedPair.diagnostic, diagnostic: { purpose: "create_only",
        retainedRunId: "original", retainedAuthorizationId: "original-approval", retainedConfigurationHash: "old-hash", acceptedConcurrentUnknownExposure: true } },
    }
    return { authorization, binding: { ...authorization, retainedPair: structuredClone(retainedPair) }, exposure, authorizationConsumed: false, now: 0 }
  }
  const fullInput = () => {
    const previous = originalInput(), pair = previous.authorization.retainedPair
    const retainedRuns: ManagedDocumentedQualificationAuthorization["retainedRuns"] = {
      original: pair.original, diagnostic: pair.diagnostic,
      documentedCreate: { runId: "documented", authorizationId: "documented-approval", configurationHash: "documented-hash", providerSessionId: "saved-session" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true,
    }
    const { retainedPair: _pair, ...base } = previous.authorization
    const authorization: ManagedDocumentedQualificationAuthorization = { ...base, mode: "synthetic_documented_qualification_once",
      id: "qualification-approval", evaluationId: "qualification-run", retainedRuns, limits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS }
    const { documentedCreateAlreadyReserved: _reserved, ...exposureBase } = previous.exposure
    const exposure: ManagedDocumentedQualificationExposure = { ...exposureBase, activeEvaluations: 3, unresolvedOperations: 3, admittedAttempts: 3,
      qualificationAlreadyReserved: false, documentedCreate: { ...previous.exposure.original, ...retainedRuns.documentedCreate,
        mode: "synthetic_documented_create_once", cancelRequested: true, retainedPair: pair } }
    return { authorization, binding: { ...authorization, retainedRuns: structuredClone(retainedRuns), limits: { ...authorization.limits } },
      exposure, authorizationConsumed: false, now: 0 }
  }
  const input = () => {
    const prior = fullInput(), refs = prior.authorization.retainedRuns
    const snap = (r: { runId: string; authorizationId: string; configurationHash: string }) => ({ ...r, wholeRowSha256: "a".repeat(64) })
    const retainedRuns: ManagedCancellationRequalificationAuthorization["retainedRuns"] = { original: snap(refs.original), diagnostic: snap(refs.diagnostic),
      documentedCreate: { ...snap(refs.documentedCreate), providerSessionId: refs.documentedCreate.providerSessionId },
      fullQualification: { ...snap({ runId: "full", authorizationId: "full-approval", configurationHash: "full-hash" }), providerSessionId: "full-session" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true }
    const authorization: ManagedCancellationRequalificationAuthorization = { ...prior.authorization, mode: "synthetic_cancellation_requalification_once",
      retainedRuns, limits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, id: "cancel-approval", evaluationId: "cancel-run",
      configurationHash: "6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93",
      scope: { ...prior.authorization.scope, configurationVersion: "m1a-cancellation-requalification-v1" }, deadlineAt: 180000 }
    const { qualificationAlreadyReserved: _old, ...base } = prior.exposure
    const exposure: ManagedCancellationRequalificationExposure = { ...base, requalificationAlreadyReserved: false, activeEvaluations: 4,
      unresolvedOperations: 4, admittedAttempts: 6, original: { ...base.original, wholeRowSha256: "a".repeat(64) },
      diagnostic: { ...base.diagnostic, wholeRowSha256: "a".repeat(64) }, documentedCreate: { ...base.documentedCreate, wholeRowSha256: "a".repeat(64) },
      fullQualification: { ...base.documentedCreate, ...retainedRuns.fullQualification, mode: "synthetic_documented_qualification_once",
        admittedStarts: 1, admittedContinues: 2, functionCalls: 1, observedHighWaterMicrodollars: 22387, retainedRuns: refs } }
    return { authorization, binding: structuredClone(authorization), exposure, authorizationConsumed: false, now: 0 }
  }
  it("accepts exactly one new counting request and preserves all snapshots/unknown expense", () => {
    const r = input(), before = JSON.stringify(r)
    expect(evaluateCancellationRequalificationAdmission(r)).toEqual({ allowed: true, authorizationId: "cancel-approval", maximumExposureMicrodollars: null })
    expect(JSON.stringify(r)).toBe(before)
    expect(evaluateDocumentedQualificationAdmission(r as unknown as Parameters<typeof evaluateDocumentedQualificationAdmission>[0]).allowed).toBe(false)
  })
  it.each(["original", "diagnostic", "documentedCreate", "fullQualification"] as const)("requires exact whole snapshot for %s", role => {
    const r = input(); r.exposure[role].wholeRowSha256 = "b".repeat(64)
    expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
  })
  it("requires exact ten-request ceilings, never broader prior limits", () => {
    for (const key of Object.keys(MANAGED_CANCELLATION_REQUALIFICATION_LIMITS)) {
      const r = input(); r.authorization.limits = { ...r.authorization.limits, [key]: 999 }
      expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
    }
  })
  it.each([{ deadlineAt: 180001 }, { sessionSpendThresholdCents: 100 }, { absentSessionThresholdAccepted: false },
    { maximumExposureMicrodollars: 1 }, { unknownExpenseAccepted: false }, { id: "full-approval" }, { evaluationId: "full" },
    { mode: "synthetic_documented_qualification_once" }, { configurationHash: "changed" }])("denies altered or reused authorization %j", patch => {
    const r = input(); Object.assign(r.authorization, patch); expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
  })
  it.each([{ requalificationAlreadyReserved: true }, { admittedAttempts: 4 }, { unresolvedOperations: 5 }, { activeEvaluations: 5 },
    { outstandingMicrodollars: 0 }, { cancelRequested: true }])("denies extra liability/repeated attempt %j", patch => {
    const r = input(); Object.assign(r.exposure, patch); expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
  })
  it("rejects broken full predecessor links, unknown session, settled liability and reused approval", () => {
    for (const patch of [{ retainedRuns: null }, { providerSessionId: null }, { settled: true }, { admittedContinues: 1 },
      { functionCalls: 0 }, { mode: "synthetic_cancellation_requalification_once" }, { maximumExposureMicrodollars: 0 }]) {
      const r = input(); Object.assign(r.exposure.fullQualification, patch); expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
    }
    const r = input(); r.authorizationConsumed = true; expect(evaluateCancellationRequalificationAdmission(r).allowed).toBe(false)
  })
  it("validates authoritative cancellation readback and rejects profile downgrade", async () => {
    const r = input(), authorization = { mode: r.authorization.mode, id: r.authorization.id, approvalReference: "approval", providerProjectId: "proj_fixture",
      deadlineAt: "2026-11-15T12:00:00Z", sessionSpendThresholdCents: null, absentSessionThresholdAccepted: true,
      retainedRuns: r.authorization.retainedRuns, limits: r.authorization.limits }
    const read = () => managedAiAccounting({ action: "read", operationId: "cancel-run", organizationId: "org", actorId: "actor" })
    rpc.mockResolvedValueOnce({ data: { authorization }, error: null }); expect((await read()).authorization).toEqual(authorization)
    for (const patch of [{ limits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS }, { mode: "synthetic_documented_qualification_once" }, { retainedRuns: undefined }]) {
      rpc.mockResolvedValueOnce({ data: { authorization: { ...authorization, ...patch } }, error: null }); await expect(read()).rejects.toThrow()
    }
  })
})
