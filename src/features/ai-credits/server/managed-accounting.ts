import "server-only"
import { priceAiUsage } from "../lib"
import { MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, MANAGED_CANCELLATION_REQUALIFICATION_LIMITS } from "../managed-types"
import type { AiRateCard } from "../types"
import type {
  ManagedAdmissionDecision, ManagedEvaluationPolicy, ManagedExposureSnapshot,
  ManagedUsageObservation, ManagedUsageProjection,
  ManagedEvaluationException, ManagedExceptionBinding, ManagedExceptionDecision,
  ManagedDocumentedCreateAuthorization, ManagedDocumentedCreateBinding, ManagedDocumentedCreateExposure,
  ManagedDocumentedQualificationAuthorization, ManagedDocumentedQualificationBinding, ManagedDocumentedQualificationExposure,
  ManagedCancellationRequalificationAuthorization, ManagedCancellationRequalificationBinding, ManagedCancellationRequalificationExposure,
} from "../managed-types"

/** Proposed containment, NOT authorization or a proven maximum provider cost. */
export const MANAGED_EVALUATION_CONTAINMENT = Object.freeze({
  model: "gpt-6.1-sol",
  sessionSpendLimitCents: 100,
  maxEvaluations: 1,
  maxConcurrentEvaluations: 1,
  maxAdmittedAttempts: 3,
  maxUnresolvedOperations: 1,
  maxFunctionCalls: 3,
  functionName: "coach_house_synthetic_probe",
  functionFixture: "m1a-fixed-probe-v1",
  functionValue: "synthetic-ok",
  turnDeadlineMs: 120_000,
  evaluationDeadlineMs: 360_000,
  requestTimeoutMs: 15_000,
  inferenceRetries: 0,
  observationWindowMs: 60_000,
  retrievalDelaysMs: Object.freeze([0, 1_000, 2_000, 4_000, 8_000, 16_000]),
  customerBillingEnabled: false,
})

function natural(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid managed accounting amount")
  return value
}

function identity(value: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 200)
    throw new Error("Invalid managed accounting identity")
  return value
}

/**
 * Preflight only. A pass is NOT a reservation or dispatch permission. The same
 * checks must run under the existing ledger's admission lock before dispatch.
 * No in-process mutex or caller-owned snapshot can establish atomic admission.
 */
export function evaluateManagedAdmission(
  policy: ManagedEvaluationPolicy, exposure: ManagedExposureSnapshot, now: number,
): ManagedAdmissionDecision {
  const deny = (reason: string): ManagedAdmissionDecision => ({ allowed: false, reason })
  try {
    identity(policy.configurationHash)
    if (policy.model !== MANAGED_EVALUATION_CONTAINMENT.model) return deny("configuration_changed")
    natural(now); natural(policy.deadlineAt); natural(policy.authorizedMicrodollars)
    for (const n of [exposure.activeEvaluations, exposure.unresolvedOperations, exposure.admittedAttempts]) natural(n)
    if (policy.authorizedMicrodollars === 0) return deny("spend_not_authorized")
    if (!policy.accountQualified || !policy.processingQualified) return deny("preflight_unqualified")
    if (now >= policy.deadlineAt || exposure.cancelRequested) return deny("admission_closed")
    if (policy.maximumExposureMicrodollars === null || !policy.boundEvidence?.trim()) return deny("provider_exposure_unbounded")
    const bound = natural(policy.maximumExposureMicrodollars)
    if (bound === 0) return deny("provider_exposure_unbounded")
    if (exposure.outstandingMicrodollars === null) return deny("outstanding_exposure_unknown")
    const outstanding = natural(exposure.outstandingMicrodollars)
    if (exposure.activeEvaluations >= MANAGED_EVALUATION_CONTAINMENT.maxConcurrentEvaluations) return deny("concurrency_exhausted")
    if (exposure.unresolvedOperations >= MANAGED_EVALUATION_CONTAINMENT.maxUnresolvedOperations) return deny("reconciliation_backlog")
    if (exposure.admittedAttempts >= MANAGED_EVALUATION_CONTAINMENT.maxAdmittedAttempts) return deny("attempts_exhausted")
    if (natural(bound + outstanding) > policy.authorizedMicrodollars) return deny("budget_exhausted")
    return { allowed: true, reserveMicrodollars: bound }
  } catch {
    return deny("invalid_accounting_input")
  }
}

/** Separate, default-off preflight. Only the locked SQL reservation consumes it.
 * The runner must verify providerProjectId against its actual credential scope.
 */
export function evaluateManagedExceptionAdmission(input: {
  authorization: ManagedEvaluationException | null
  binding: ManagedExceptionBinding
  authorizationConsumed: boolean
  exposure: ManagedExposureSnapshot
  now: number
}): ManagedExceptionDecision {
  const deny = (reason: string): ManagedExceptionDecision => ({ allowed: false, reason })
  try {
    const { authorization: authz, binding, exposure, now } = input
    if (!authz || authz.mode !== "synthetic_one_test_exception" || authz.unknownExpenseAccepted !== true)
      return deny("exception_not_authorized")
    identity(authz.id); identity(authz.approvalReference)
    for (const key of ["evaluationId", "organizationId", "actorId", "providerProjectId", "configurationHash"] as const) {
      identity(authz[key]); identity(binding[key])
      if (authz[key] !== binding[key]) return deny("exception_identity_conflict")
    }
    for (const key of ["conversationId", "configurationVersion", "accessRevision"] as const) {
      identity(authz.scope[key]); identity(binding.scope[key])
      if (authz.scope[key] !== binding.scope[key]) return deny("exception_identity_conflict")
    }
    if (authz.model !== MANAGED_EVALUATION_CONTAINMENT.model || authz.maximumExposureMicrodollars !== null
      || authz.boundEvidence !== null || authz.sessionSpendThresholdCents !== 100)
      return deny("exception_configuration_conflict")
    const tariffFields = ["version", "model", "inputMicrodollarsPerMillion", "cachedMicrodollarsPerMillion",
      "outputMicrodollarsPerMillion", "microdollarsPerCredit"] as const
    for (const tariff of [authz.tariff, binding.tariff]) {
      identity(tariff.version)
      if (tariff.model !== authz.model || Object.keys(tariff).length !== tariffFields.length
        || tariffFields.some(key => tariff[key] !== authz.tariff[key])) return deny("exception_tariff_conflict")
      priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, tariff)
    }
    if (authz.accountQualified !== true || authz.processingQualified !== true) return deny("preflight_unqualified")
    natural(now); natural(authz.deadlineAt)
    if (now >= authz.deadlineAt || authz.deadlineAt - now > MANAGED_EVALUATION_CONTAINMENT.evaluationDeadlineMs
      || exposure.cancelRequested) return deny("admission_closed")
    if (input.authorizationConsumed !== false) return deny("exception_consumed")
    for (const n of [exposure.activeEvaluations, exposure.unresolvedOperations, exposure.admittedAttempts]) natural(n)
    if (authz.diagnostic !== undefined) {
      const diagnostic = authz.diagnostic, prior = exposure.retainedRun
      const keys = ["purpose", "retainedRunId", "retainedAuthorizationId", "retainedConfigurationHash", "acceptedConcurrentUnknownExposure"] as const
      if (!diagnostic || diagnostic.purpose !== "create_only" || diagnostic.acceptedConcurrentUnknownExposure !== true
        || Object.keys(diagnostic).length !== keys.length || !binding.diagnostic
        || keys.some(key => binding.diagnostic?.[key] !== diagnostic[key])) return deny("diagnostic_not_authorized")
      for (const key of ["retainedRunId", "retainedAuthorizationId", "retainedConfigurationHash"] as const) identity(diagnostic[key])
      if (!prior || prior.runId !== diagnostic.retainedRunId || prior.authorizationId !== diagnostic.retainedAuthorizationId
        || prior.configurationHash !== diagnostic.retainedConfigurationHash || prior.runId === authz.evaluationId || prior.authorizationId === authz.id
        || prior.organizationId !== authz.organizationId || prior.actorId !== authz.actorId
        || prior.providerProjectId !== authz.providerProjectId || prior.model !== authz.model
        || prior.status !== "reconciling" || prior.providerCostState !== "unconfirmed" || prior.maximumExposureMicrodollars !== null
        || prior.settled !== false || prior.memberChargeCredits !== 0 || prior.providerSessionId !== null
        || prior.diagnostic !== false || prior.diagnosticAlreadyReserved !== false)
        return deny("diagnostic_predecessor_conflict")
      if (exposure.outstandingMicrodollars !== null || exposure.activeEvaluations !== 1
        || exposure.unresolvedOperations !== 1 || exposure.admittedAttempts !== 1) return deny("diagnostic_requires_named_predecessor_only")
      return { allowed: true, authorizationId: authz.id, maximumExposureMicrodollars: null }
    }
    if (binding.diagnostic !== undefined) return deny("diagnostic_not_authorized")
    if (exposure.outstandingMicrodollars === null) return deny("outstanding_exposure_unknown")
    natural(exposure.outstandingMicrodollars)
    if (exposure.activeEvaluations !== 0 || exposure.unresolvedOperations !== 0 || exposure.admittedAttempts !== 0)
      return deny("exception_requires_clear_ledger")
    return { allowed: true, authorizationId: authz.id, maximumExposureMicrodollars: null }
  } catch {
    return deny("invalid_accounting_input")
  }
}

/** Preflight only. SQL independently consumes the new approval under its lock.
 * No amount, timeout or successful HTTP response releases the retained pair. */
export function evaluateDocumentedCreateAdmission(input: {
  authorization: ManagedDocumentedCreateAuthorization | null
  binding: ManagedDocumentedCreateBinding
  authorizationConsumed: boolean
  exposure: ManagedDocumentedCreateExposure
  now: number
}): ManagedExceptionDecision {
  const deny = (reason: string): ManagedExceptionDecision => ({ allowed: false, reason })
  try {
    const { authorization: authz, binding, exposure, now } = input
    if (!authz || authz.mode !== "synthetic_documented_create_once" || authz.unknownExpenseAccepted !== true
      || authz.absentSessionThresholdAccepted !== true || authz.sessionSpendThresholdCents !== null
      || "diagnostic" in authz || "diagnostic" in binding) return deny("documented_create_not_authorized")
    const pair = authz.retainedPair
    if (!pair || pair.acceptedAggregateUnknownExposure !== true || Object.keys(pair).length !== 3
      || !binding.retainedPair || Object.keys(binding.retainedPair).length !== 3
      || binding.retainedPair.acceptedAggregateUnknownExposure !== true) return deny("documented_create_pair_conflict")
    for (const role of ["original", "diagnostic"] as const) {
      const ref = pair[role], actual = exposure[role], bound = binding.retainedPair[role]
      if (!ref || !bound || Object.keys(ref).length !== 3 || Object.keys(bound).length !== 3 || !actual)
        return deny("documented_create_pair_conflict")
      for (const key of ["runId", "authorizationId", "configurationHash"] as const) {
        identity(ref[key])
        if (ref[key] !== bound[key] || ref[key] !== actual[key]) return deny("documented_create_pair_conflict")
      }
      if (actual.runId === authz.evaluationId || actual.authorizationId === authz.id
        || actual.mode !== "synthetic_one_test_exception" || actual.organizationId !== authz.organizationId
        || actual.actorId !== authz.actorId || actual.providerProjectId !== authz.providerProjectId || actual.model !== authz.model
        || actual.status !== "reconciling" || actual.providerCostState !== "unconfirmed" || actual.maximumExposureMicrodollars !== null
        || actual.settled !== false || actual.memberChargeCredits !== 0 || actual.providerSessionId !== null
        || actual.admittedStarts !== 1 || actual.functionCalls !== 0) return deny("documented_create_predecessor_conflict")
      natural(actual.observedHighWaterMicrodollars)
    }
    if (pair.original.runId === pair.diagnostic.runId || pair.original.authorizationId === pair.diagnostic.authorizationId
      || exposure.original.diagnostic !== undefined) return deny("documented_create_pair_conflict")
    const diagnostic = exposure.diagnostic.diagnostic
    if (!diagnostic || Object.keys(diagnostic).length !== 5 || diagnostic.purpose !== "create_only"
      || diagnostic.acceptedConcurrentUnknownExposure !== true || diagnostic.retainedRunId !== pair.original.runId
      || diagnostic.retainedAuthorizationId !== pair.original.authorizationId
      || diagnostic.retainedConfigurationHash !== pair.original.configurationHash) return deny("documented_create_pair_conflict")
    if (exposure.documentedCreateAlreadyReserved !== false || exposure.outstandingMicrodollars !== null
      || exposure.activeEvaluations !== 2 || exposure.unresolvedOperations !== 2 || exposure.admittedAttempts !== 2)
      return deny("documented_create_requires_exact_unconsumed_pair")
    identity(authz.id); identity(authz.approvalReference)
    for (const key of ["evaluationId", "organizationId", "actorId", "providerProjectId", "configurationHash"] as const) {
      identity(authz[key]); identity(binding[key])
      if (authz[key] !== binding[key]) return deny("exception_identity_conflict")
    }
    for (const key of ["conversationId", "configurationVersion", "accessRevision"] as const) {
      identity(authz.scope[key]); identity(binding.scope[key])
      if (authz.scope[key] !== binding.scope[key]) return deny("exception_identity_conflict")
    }
    if (authz.model !== MANAGED_EVALUATION_CONTAINMENT.model || authz.maximumExposureMicrodollars !== null
      || authz.boundEvidence !== null) return deny("exception_configuration_conflict")
    const tariffFields = ["version", "model", "inputMicrodollarsPerMillion", "cachedMicrodollarsPerMillion",
      "outputMicrodollarsPerMillion", "microdollarsPerCredit"] as const
    for (const tariff of [authz.tariff, binding.tariff]) {
      identity(tariff.version)
      if (tariff.model !== authz.model || Object.keys(tariff).length !== tariffFields.length
        || tariffFields.some(key => tariff[key] !== authz.tariff[key])) return deny("exception_tariff_conflict")
      priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, tariff)
    }
    if (authz.accountQualified !== true || authz.processingQualified !== true) return deny("preflight_unqualified")
    natural(now); natural(authz.deadlineAt)
    if (now >= authz.deadlineAt || authz.deadlineAt - now > MANAGED_EVALUATION_CONTAINMENT.evaluationDeadlineMs
      || exposure.cancelRequested) return deny("admission_closed")
    if (input.authorizationConsumed !== false) return deny("exception_consumed")
    return { allowed: true, authorizationId: authz.id, maximumExposureMicrodollars: null }
  } catch {
    return deny("invalid_accounting_input")
  }
}

/** Fixed full M1a preflight; SQL consumes it under the existing admission lock. */
export function evaluateDocumentedQualificationAdmission(input: {
  authorization: ManagedDocumentedQualificationAuthorization | null
  binding: ManagedDocumentedQualificationBinding
  authorizationConsumed: boolean
  exposure: ManagedDocumentedQualificationExposure
  now: number
}): ManagedExceptionDecision {
  const deny = (reason: string): ManagedExceptionDecision => ({ allowed: false, reason })
  try {
    const { authorization: authz, binding, exposure, now } = input
    if (!authz || authz.mode !== "synthetic_documented_qualification_once" || authz.unknownExpenseAccepted !== true
      || authz.absentSessionThresholdAccepted !== true || authz.sessionSpendThresholdCents !== null
      || "diagnostic" in authz || "diagnostic" in binding || "retainedPair" in authz || "retainedPair" in binding) return deny("documented_qualification_not_authorized")
    for (const limits of [authz.limits, binding.limits]) {
      if (!limits || Object.keys(limits).length !== Object.keys(MANAGED_DOCUMENTED_QUALIFICATION_LIMITS).length
        || Object.entries(MANAGED_DOCUMENTED_QUALIFICATION_LIMITS).some(([key, value]) => limits[key as keyof typeof limits] !== value))
        return deny("qualification_limits_conflict")
    }
    const pair = authz.retainedRuns
    if (!pair || pair.acceptedAggregateUnknownExposure !== true || Object.keys(pair).length !== 5
      || pair.acceptedPotentialConcurrentExpense !== true
      || !binding.retainedRuns || Object.keys(binding.retainedRuns).length !== 5
      || binding.retainedRuns.acceptedPotentialConcurrentExpense !== true
      || binding.retainedRuns.acceptedAggregateUnknownExposure !== true) return deny("documented_qualification_pair_conflict")
    for (const role of ["original", "diagnostic", "documentedCreate"] as const) {
      const ref = pair[role], actual = exposure[role], bound = binding.retainedRuns[role]
      if (!ref || !bound || Object.keys(ref).length !== (role === "documentedCreate" ? 4 : 3) || Object.keys(bound).length !== (role === "documentedCreate" ? 4 : 3) || !actual)
        return deny("documented_qualification_pair_conflict")
      for (const key of ["runId", "authorizationId", "configurationHash"] as const) {
        identity(ref[key])
        if (ref[key] !== bound[key] || ref[key] !== actual[key]) return deny("documented_qualification_pair_conflict")
      }
      if (actual.runId === authz.evaluationId || actual.authorizationId === authz.id
        || actual.mode !== (role === "documentedCreate" ? "synthetic_documented_create_once" : "synthetic_one_test_exception") || actual.organizationId !== authz.organizationId
        || actual.actorId !== authz.actorId || actual.providerProjectId !== authz.providerProjectId || actual.model !== authz.model
        || actual.status !== "reconciling" || actual.providerCostState !== "unconfirmed" || actual.maximumExposureMicrodollars !== null
        || actual.settled !== false || actual.memberChargeCredits !== 0 || (role !== "documentedCreate" && actual.providerSessionId !== null)
        || actual.admittedStarts !== 1 || actual.functionCalls !== 0) return deny("documented_qualification_predecessor_conflict")
      natural(actual.observedHighWaterMicrodollars)
    }
    if (new Set([pair.original.runId, pair.diagnostic.runId, pair.documentedCreate.runId]).size !== 3
      || new Set([pair.original.authorizationId, pair.diagnostic.authorizationId, pair.documentedCreate.authorizationId]).size !== 3
      || exposure.original.diagnostic !== undefined) return deny("documented_qualification_pair_conflict")
    const diagnostic = exposure.diagnostic.diagnostic
    if (!diagnostic || Object.keys(diagnostic).length !== 5 || diagnostic.purpose !== "create_only"
      || diagnostic.acceptedConcurrentUnknownExposure !== true || diagnostic.retainedRunId !== pair.original.runId
      || diagnostic.retainedAuthorizationId !== pair.original.authorizationId
      || diagnostic.retainedConfigurationHash !== pair.original.configurationHash) return deny("documented_qualification_pair_conflict")
    identity(pair.documentedCreate.providerSessionId)
    if (pair.documentedCreate.providerSessionId !== binding.retainedRuns.documentedCreate.providerSessionId
      || pair.documentedCreate.providerSessionId !== exposure.documentedCreate.providerSessionId
      || exposure.documentedCreate.cancelRequested !== true) return deny("documented_qualification_predecessor_conflict")
    const priorPair = exposure.documentedCreate.retainedPair
    if (!priorPair || Object.keys(priorPair).length !== 3 || priorPair.acceptedAggregateUnknownExposure !== true)
      return deny("documented_qualification_pair_conflict")
    for (const role of ["original", "diagnostic"] as const) {
      if (!priorPair[role] || Object.keys(priorPair[role]).length !== 3
        || (["runId", "authorizationId", "configurationHash"] as const).some(key => priorPair[role][key] !== pair[role][key]))
        return deny("documented_qualification_pair_conflict")
    }
    if (exposure.qualificationAlreadyReserved !== false || exposure.outstandingMicrodollars !== null
      || exposure.activeEvaluations !== 3 || exposure.unresolvedOperations !== 3 || exposure.admittedAttempts !== 3)
      return deny("documented_qualification_requires_exact_unconsumed_triple")
    identity(authz.id); identity(authz.approvalReference)
    for (const key of ["evaluationId", "organizationId", "actorId", "providerProjectId", "configurationHash"] as const) {
      identity(authz[key]); identity(binding[key])
      if (authz[key] !== binding[key]) return deny("exception_identity_conflict")
    }
    for (const key of ["conversationId", "configurationVersion", "accessRevision"] as const) {
      identity(authz.scope[key]); identity(binding.scope[key])
      if (authz.scope[key] !== binding.scope[key]) return deny("exception_identity_conflict")
    }
    if (authz.model !== MANAGED_EVALUATION_CONTAINMENT.model || authz.maximumExposureMicrodollars !== null
      || authz.boundEvidence !== null) return deny("exception_configuration_conflict")
    const tariffFields = ["version", "model", "inputMicrodollarsPerMillion", "cachedMicrodollarsPerMillion",
      "outputMicrodollarsPerMillion", "microdollarsPerCredit"] as const
    for (const tariff of [authz.tariff, binding.tariff]) {
      identity(tariff.version)
      if (tariff.model !== authz.model || Object.keys(tariff).length !== tariffFields.length
        || tariffFields.some(key => tariff[key] !== authz.tariff[key])) return deny("exception_tariff_conflict")
      priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, tariff)
    }
    if (authz.accountQualified !== true || authz.processingQualified !== true) return deny("preflight_unqualified")
    natural(now); natural(authz.deadlineAt)
    if (now >= authz.deadlineAt || authz.deadlineAt - now > MANAGED_EVALUATION_CONTAINMENT.evaluationDeadlineMs
      || exposure.cancelRequested) return deny("admission_closed")
    if (input.authorizationConsumed !== false) return deny("exception_consumed")
    return { allowed: true, authorizationId: authz.id, maximumExposureMicrodollars: null }
  } catch {
    return deny("invalid_accounting_input")
  }
}

/** New one-turn cancellation proof; prior evaluations remain immutable. */
export function evaluateCancellationRequalificationAdmission(input: {
  authorization: ManagedCancellationRequalificationAuthorization | null
  binding: ManagedCancellationRequalificationBinding
  authorizationConsumed: boolean
  exposure: ManagedCancellationRequalificationExposure
  now: number
}): ManagedExceptionDecision {
  const deny = (reason: string): ManagedExceptionDecision => ({ allowed: false, reason })
  try {
    const { authorization: authz, binding, exposure, now } = input
    if (!authz || authz.mode !== "synthetic_cancellation_requalification_once" || authz.unknownExpenseAccepted !== true
      || authz.absentSessionThresholdAccepted !== true || authz.sessionSpendThresholdCents !== null
      || "diagnostic" in authz || "diagnostic" in binding || "retainedPair" in authz || "retainedPair" in binding) return deny("cancellation_requalification_not_authorized")
    for (const limits of [authz.limits, binding.limits]) {
      if (!limits || Object.keys(limits).length !== Object.keys(MANAGED_CANCELLATION_REQUALIFICATION_LIMITS).length
        || Object.entries(MANAGED_CANCELLATION_REQUALIFICATION_LIMITS).some(([key, value]) => limits[key as keyof typeof limits] !== value))
        return deny("cancellation_limits_conflict")
    }
    const pair = authz.retainedRuns
    if (!pair || pair.acceptedAggregateUnknownExposure !== true || Object.keys(pair).length !== 6
      || pair.acceptedPotentialConcurrentExpense !== true
      || !binding.retainedRuns || Object.keys(binding.retainedRuns).length !== 6
      || binding.retainedRuns.acceptedPotentialConcurrentExpense !== true
      || binding.retainedRuns.acceptedAggregateUnknownExposure !== true) return deny("cancellation_requalification_pair_conflict")
    for (const role of ["original", "diagnostic", "documentedCreate", "fullQualification"] as const) {
      const ref = pair[role], actual = exposure[role], bound = binding.retainedRuns[role]
      if (!ref || !bound || Object.keys(ref).length !== (["documentedCreate", "fullQualification"].includes(role) ? 5 : 4) || Object.keys(bound).length !== (["documentedCreate", "fullQualification"].includes(role) ? 5 : 4) || !actual)
        return deny("cancellation_requalification_pair_conflict")
      for (const key of ["runId", "authorizationId", "configurationHash"] as const) {
        identity(ref[key])
        if (ref[key] !== bound[key] || ref[key] !== actual[key]) return deny("cancellation_requalification_pair_conflict")
      }
      if (actual.runId === authz.evaluationId || actual.authorizationId === authz.id
        || actual.mode !== (role === "fullQualification" ? "synthetic_documented_qualification_once" : role === "documentedCreate" ? "synthetic_documented_create_once" : "synthetic_one_test_exception") || actual.organizationId !== authz.organizationId
        || actual.actorId !== authz.actorId || actual.providerProjectId !== authz.providerProjectId || actual.model !== authz.model
        || actual.status !== "reconciling" || actual.providerCostState !== "unconfirmed" || actual.maximumExposureMicrodollars !== null
        || actual.settled !== false || actual.memberChargeCredits !== 0 || (!["documentedCreate", "fullQualification"].includes(role) && actual.providerSessionId !== null)
        || actual.admittedStarts !== 1 || actual.functionCalls !== (role === "fullQualification" ? 1 : 0)) return deny("cancellation_requalification_predecessor_conflict")
      if (!/^[a-f0-9]{64}$/.test(ref.wholeRowSha256) || actual.wholeRowSha256 !== ref.wholeRowSha256
        || bound.wholeRowSha256 !== ref.wholeRowSha256) return deny("cancellation_predecessor_snapshot_conflict")
      natural(actual.observedHighWaterMicrodollars)
    }
    if (new Set([pair.original.runId, pair.diagnostic.runId, pair.documentedCreate.runId, pair.fullQualification.runId]).size !== 4
      || new Set([pair.original.authorizationId, pair.diagnostic.authorizationId, pair.documentedCreate.authorizationId, pair.fullQualification.authorizationId]).size !== 4
      || exposure.original.diagnostic !== undefined) return deny("cancellation_requalification_pair_conflict")
    const diagnostic = exposure.diagnostic.diagnostic
    if (!diagnostic || Object.keys(diagnostic).length !== 5 || diagnostic.purpose !== "create_only"
      || diagnostic.acceptedConcurrentUnknownExposure !== true || diagnostic.retainedRunId !== pair.original.runId
      || diagnostic.retainedAuthorizationId !== pair.original.authorizationId
      || diagnostic.retainedConfigurationHash !== pair.original.configurationHash) return deny("cancellation_requalification_pair_conflict")
    identity(pair.documentedCreate.providerSessionId)
    if (pair.documentedCreate.providerSessionId !== binding.retainedRuns.documentedCreate.providerSessionId
      || pair.documentedCreate.providerSessionId !== exposure.documentedCreate.providerSessionId
      || exposure.documentedCreate.cancelRequested !== true) return deny("cancellation_requalification_predecessor_conflict")
    const priorPair = exposure.documentedCreate.retainedPair
    if (!priorPair || Object.keys(priorPair).length !== 3 || priorPair.acceptedAggregateUnknownExposure !== true)
      return deny("cancellation_requalification_pair_conflict")
    for (const role of ["original", "diagnostic"] as const) {
      if (!priorPair[role] || Object.keys(priorPair[role]).length !== 3
        || (["runId", "authorizationId", "configurationHash"] as const).some(key => priorPair[role][key] !== pair[role][key]))
        return deny("cancellation_requalification_pair_conflict")
    }
    const full = exposure.fullQualification
    identity(pair.fullQualification.providerSessionId)
    if (full.providerSessionId !== pair.fullQualification.providerSessionId
      || binding.retainedRuns.fullQualification.providerSessionId !== pair.fullQualification.providerSessionId
      || full.cancelRequested !== true || full.admittedContinues !== 2 || !full.retainedRuns
      || Object.keys(full.retainedRuns).length !== 5 || full.retainedRuns.acceptedAggregateUnknownExposure !== true
      || full.retainedRuns.acceptedPotentialConcurrentExpense !== true) return deny("cancellation_full_predecessor_conflict")
    for (const role of ["original", "diagnostic", "documentedCreate"] as const) {
      const prior = full.retainedRuns[role]
      if (!prior || Object.keys(prior).length !== (role === "documentedCreate" ? 4 : 3)
        || (["runId", "authorizationId", "configurationHash"] as const).some(key => prior[key] !== pair[role][key]))
        return deny("cancellation_full_predecessor_conflict")
    }
    if (full.retainedRuns.documentedCreate.providerSessionId !== pair.documentedCreate.providerSessionId)
      return deny("cancellation_full_predecessor_conflict")
    if (exposure.requalificationAlreadyReserved !== false || exposure.outstandingMicrodollars !== null
      || exposure.activeEvaluations !== 4 || exposure.unresolvedOperations !== 4 || exposure.admittedAttempts !== 6)
      return deny("cancellation_requalification_requires_exact_unconsumed_four")
    if (authz.configurationHash !== "6c85bc1a588f5c71c431c4f9e2a21b271138ac8c927d2a3d6df94b04a8d39f93"
      || authz.scope.configurationVersion !== "m1a-cancellation-requalification-v1") return deny("cancellation_configuration_conflict")
    identity(authz.id); identity(authz.approvalReference)
    for (const key of ["evaluationId", "organizationId", "actorId", "providerProjectId", "configurationHash"] as const) {
      identity(authz[key]); identity(binding[key])
      if (authz[key] !== binding[key]) return deny("exception_identity_conflict")
    }
    for (const key of ["conversationId", "configurationVersion", "accessRevision"] as const) {
      identity(authz.scope[key]); identity(binding.scope[key])
      if (authz.scope[key] !== binding.scope[key]) return deny("exception_identity_conflict")
    }
    if (authz.model !== MANAGED_EVALUATION_CONTAINMENT.model || authz.maximumExposureMicrodollars !== null
      || authz.boundEvidence !== null) return deny("exception_configuration_conflict")
    const tariffFields = ["version", "model", "inputMicrodollarsPerMillion", "cachedMicrodollarsPerMillion",
      "outputMicrodollarsPerMillion", "microdollarsPerCredit"] as const
    for (const tariff of [authz.tariff, binding.tariff]) {
      identity(tariff.version)
      if (tariff.model !== authz.model || Object.keys(tariff).length !== tariffFields.length
        || tariffFields.some(key => tariff[key] !== authz.tariff[key])) return deny("exception_tariff_conflict")
      priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, tariff)
    }
    if (authz.accountQualified !== true || authz.processingQualified !== true) return deny("preflight_unqualified")
    natural(now); natural(authz.deadlineAt)
    if (now >= authz.deadlineAt || authz.deadlineAt - now > MANAGED_CANCELLATION_REQUALIFICATION_LIMITS.evaluationDeadlineMs
      || exposure.cancelRequested) return deny("admission_closed")
    if (input.authorizationConsumed !== false) return deny("exception_consumed")
    return { allowed: true, authorizationId: authz.id, maximumExposureMicrodollars: null }
  } catch {
    return deny("invalid_accounting_input")
  }
}

export function createManagedUsageProjection(input: {
  operationId: string; sessionId: string; model: string; tariff: AiRateCard
} & ({ reservedMicrodollars: number; exposureMode?: "proven_bound" }
  | { reservedMicrodollars: null; exposureMode: "synthetic_one_test_exception" | "synthetic_documented_qualification_once" | "synthetic_cancellation_requalification_once" })
): ManagedUsageProjection {
  identity(input.operationId); identity(input.sessionId); identity(input.model); identity(input.tariff.version)
  if (input.model !== input.tariff.model || (input.reservedMicrodollars === null
    ? !["synthetic_one_test_exception", "synthetic_documented_qualification_once", "synthetic_cancellation_requalification_once"].includes(input.exposureMode ?? "") : natural(input.reservedMicrodollars) === 0))
    throw new Error("Invalid managed reservation")
  // Validate the entire tariff, without inventing an observation of zero usage.
  priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, input.tariff)
  return {
    ...input, tariff: { ...input.tariff }, turns: [], estimatedMicrodollars: null,
    retainedExposureMicrodollars: input.reservedMicrodollars,
    observedHighWaterMicrodollars: 0,
    providerCostState: "unconfirmed", memberChargeCredits: 0,
  }
}

function estimateObservation(observation: ManagedUsageObservation, tariff: AiRateCard): number | null {
  const usage = observation.usage
  if (usage === null) return null
  for (const n of [usage.inputTokens, usage.cachedInputTokens, usage.outputTokens]) if (n !== null) natural(n)
  if (usage.inputTokens !== null && usage.cachedInputTokens !== null && usage.cachedInputTokens > usage.inputTokens)
    throw new Error("Invalid managed cached usage")
  if (usage.inputTokens === null || usage.cachedInputTokens === null || usage.outputTokens === null) return null
  return priceAiUsage({ input: usage.inputTokens, cachedInput: usage.cachedInputTokens, output: usage.outputTokens }, tariff).microdollars
}

/**
 * Deterministic projection for the durable transaction adapter. It does not
 * write a receipt, settle a run, release exposure or invoke inference. Provider
 * snapshots are estimates even when the turn is terminal and all fields exist.
 */
export function reconcileManagedUsage(previous: ManagedUsageProjection, observation: ManagedUsageObservation) {
  identity(observation.turnId)
  if (observation.operationId !== previous.operationId || observation.sessionId !== previous.sessionId
    || observation.provider !== "openai" || observation.model !== previous.model
    || observation.tariffVersion !== previous.tariff.version || observation.scope !== "root_turn")
    throw new Error("Managed usage identity conflict")
  if (!Number.isFinite(Date.parse(observation.retrievedAt)) || natural(observation.sequence) === 0)
    throw new Error("Invalid managed observation order")
  if (!["running", "succeeded", "failed", "canceled"].includes(observation.outcome))
    throw new Error("Invalid managed execution outcome")
  const estimatedMicrodollars = estimateObservation(observation, previous.tariff)
  const usage = observation.usage
  const observedExposure = usage === null ? 0 : priceAiUsage({
    input: usage.inputTokens ?? usage.cachedInputTokens ?? 0,
    cachedInput: usage.cachedInputTokens ?? 0, output: usage.outputTokens ?? 0,
  }, previous.tariff).microdollars
  // Construct only the allowed fields; raw provider content never enters usage.
  const snapshot = {
    operationId: observation.operationId, sessionId: observation.sessionId, turnId: observation.turnId,
    provider: observation.provider, model: observation.model, tariffVersion: observation.tariffVersion,
    sequence: observation.sequence, retrievedAt: observation.retrievedAt, scope: observation.scope,
    outcome: observation.outcome, usage: observation.usage === null ? null : {
      inputTokens: observation.usage.inputTokens, cachedInputTokens: observation.usage.cachedInputTokens,
      outputTokens: observation.usage.outputTokens,
    }, estimatedMicrodollars, retainedExposureMicrodollars: observedExposure,
  }
  const existing = previous.turns.find(turn => turn.turnId === observation.turnId)
  if (existing && observation.sequence <= existing.sequence) {
    if (observation.sequence === existing.sequence && JSON.stringify({ ...snapshot, retainedExposureMicrodollars: 0 }) !== JSON.stringify({ ...existing, retainedExposureMicrodollars: 0 }))
      throw new Error("Managed observation identity conflict")
    if (observedExposure <= existing.retainedExposureMicrodollars)
      return { projection: previous, changed: false, estimateDeltaMicrodollars: 0 }
    const turns = previous.turns.map(turn => turn.turnId === existing.turnId ? { ...turn, retainedExposureMicrodollars: observedExposure } : turn)
    const observedHighWaterMicrodollars = Math.max(previous.observedHighWaterMicrodollars,
      turns.reduce((sum, turn) => natural(sum + turn.retainedExposureMicrodollars), 0))
    return { projection: { ...previous, turns, observedHighWaterMicrodollars,
      retainedExposureMicrodollars: previous.retainedExposureMicrodollars === null ? null
        : Math.max(previous.retainedExposureMicrodollars, observedHighWaterMicrodollars) }, changed: true, estimateDeltaMicrodollars: 0 }
  }
  if (!existing && previous.turns.length >= MANAGED_EVALUATION_CONTAINMENT.maxAdmittedAttempts)
    throw new Error("Managed turn limit exceeded")
  if (existing && existing.outcome !== "running" && observation.outcome !== existing.outcome)
    throw new Error("Managed terminal outcome conflict")
  const turns = [...previous.turns.filter(turn => turn.turnId !== observation.turnId), snapshot]
    .sort((a, b) => a.turnId.localeCompare(b.turnId))
  snapshot.retainedExposureMicrodollars = Math.max(observedExposure, existing?.retainedExposureMicrodollars ?? 0)
  const knownSubtotal = turns.reduce((sum, turn) => natural(sum + (turn.estimatedMicrodollars ?? 0)), 0)
  const allKnown = turns.every(turn => turn.estimatedMicrodollars !== null)
  const observedHighWaterMicrodollars = Math.max(previous.observedHighWaterMicrodollars,
    turns.reduce((sum, turn) => natural(sum + turn.retainedExposureMicrodollars), 0))
  const projection: ManagedUsageProjection = {
    ...previous, turns, estimatedMicrodollars: allKnown ? knownSubtotal : null,
    observedHighWaterMicrodollars,
    retainedExposureMicrodollars: previous.reservedMicrodollars === null || previous.retainedExposureMicrodollars === null ? null
      : Math.max(previous.reservedMicrodollars, previous.retainedExposureMicrodollars, observedHighWaterMicrodollars),
    providerCostState: "unconfirmed", memberChargeCredits: 0,
  }
  return {
    projection, changed: true,
    // A delta is meaningful only when both complete estimates exist. Null is
    // never zero; persistence stores the replacement, not an additive charge.
    estimateDeltaMicrodollars: previous.estimatedMicrodollars === null || projection.estimatedMicrodollars === null
      ? null : projection.estimatedMicrodollars - previous.estimatedMicrodollars,
  }
}

export function managedUsageRetrievalDue(input: { startedAt: number; now: number; attempts: number }) {
  natural(input.startedAt); natural(input.now); natural(input.attempts)
  const elapsed = input.now - input.startedAt
  const delays = MANAGED_EVALUATION_CONTAINMENT.retrievalDelaysMs
  if (elapsed < 0) throw new Error("Invalid managed retrieval clock")
  if (elapsed >= MANAGED_EVALUATION_CONTAINMENT.observationWindowMs || input.attempts >= delays.length)
    return { action: "accounting_review" as const, retainExposure: true }
  return { action: elapsed >= delays[input.attempts] ? "retrieve_existing" as const : "wait" as const, retainExposure: true }
}
