import { describe, expect, it } from "vitest"
import { evaluateManagedAdmission, evaluateManagedExceptionAdmission, MANAGED_EVALUATION_CONTAINMENT, managedUsageRetrievalDue } from "@/features/ai-credits/server/managed-accounting"
import type { ManagedEvaluationPolicy, ManagedEvaluationException, ManagedExposureSnapshot } from "@/features/ai-credits/managed-types"

// Qualified bounds below are synthetic fixtures, never provider qualification.
const policy: ManagedEvaluationPolicy = {
  configurationHash: "fixture-config", model: "gpt-6-astra", authorizedMicrodollars: 100,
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
    providerProjectId: "proj_fixture", configurationHash: "fixed", model: "gpt-6-astra",
    scope: { conversationId: "conversation", configurationVersion: "v1", accessRevision: "a1" },
    maximumExposureMicrodollars: null, boundEvidence: null, sessionSpendThresholdCents: 100,
    deadlineAt: 360000, accountQualified: true, processingQualified: true,
  }
  const input = () => ({ authorization, binding: { ...authorization, scope: { ...authorization.scope } },
    authorizationConsumed: false, exposure: { ...exposure, outstandingMicrodollars: 0 }, now: 0 })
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
  it.each([
    { outstandingMicrodollars: null }, { activeEvaluations: 1 }, { unresolvedOperations: 1 },
    { admittedAttempts: 1 }, { cancelRequested: true }, { outstandingMicrodollars: -1 },
  ])("cannot override existing uncertain liability or stop state %j", patch => {
    const request = input()
    expect(evaluateManagedExceptionAdmission({ ...request, exposure: { ...request.exposure, ...patch } }).allowed).toBe(false)
  })
})
