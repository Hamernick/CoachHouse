import "server-only"
import { priceAiUsage } from "../lib"
import type { AiRateCard } from "../types"
import type {
  ManagedAdmissionDecision, ManagedEvaluationPolicy, ManagedExposureSnapshot,
  ManagedUsageObservation, ManagedUsageProjection,
} from "../managed-types"

/** Proposed containment, NOT authorization or a proven maximum provider cost. */
export const MANAGED_EVALUATION_CONTAINMENT = Object.freeze({
  model: "gpt-6-astra",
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

export function createManagedUsageProjection(input: {
  operationId: string; sessionId: string; model: string; tariff: AiRateCard; reservedMicrodollars: number
}): ManagedUsageProjection {
  identity(input.operationId); identity(input.sessionId); identity(input.model); identity(input.tariff.version)
  if (input.model !== input.tariff.model || natural(input.reservedMicrodollars) === 0)
    throw new Error("Invalid managed reservation")
  // Validate the entire tariff, without inventing an observation of zero usage.
  priceAiUsage({ input: 0, cachedInput: 0, output: 0 }, input.tariff)
  return {
    ...input, tariff: { ...input.tariff }, turns: [], estimatedMicrodollars: null,
    retainedExposureMicrodollars: input.reservedMicrodollars,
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
    return { projection: { ...previous, turns, retainedExposureMicrodollars: Math.max(previous.retainedExposureMicrodollars,
      turns.reduce((sum, turn) => natural(sum + turn.retainedExposureMicrodollars), 0)) }, changed: true, estimateDeltaMicrodollars: 0 }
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
  const projection: ManagedUsageProjection = {
    ...previous, turns, estimatedMicrodollars: allKnown ? knownSubtotal : null,
    retainedExposureMicrodollars: Math.max(previous.reservedMicrodollars, previous.retainedExposureMicrodollars,
      turns.reduce((sum, turn) => natural(sum + turn.retainedExposureMicrodollars), 0)),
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
