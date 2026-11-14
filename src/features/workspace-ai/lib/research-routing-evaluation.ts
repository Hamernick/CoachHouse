import { createHash } from "node:crypto"
import { z } from "zod"
import { researchSkills, RESEARCH_CONTRACT_VERSION } from "./research-skills"
import { judgeResearchFramework, type JudgmentCapabilityId, type JudgmentDependencies, type JudgmentInput, type ResearchFrameworkId } from "./research-judgment"

export type RoutingArm = "A" | "B" | "C"
export type RoutingCase = {
  id: string
  partition: "development" | "held_out"
  stratum: "explicit" | "ambiguous"
  workload: string
  task: string
  capabilities: readonly JudgmentCapabilityId[]
  candidates: JudgmentInput["candidates"]
  framework: ResearchFrameworkId | null
  evidence: readonly { id: string; revision: string; text: string }[]
  startingState: readonly { id: string; revision: string; content: string }[]
  tools: readonly string[]
  expected: { outcomes: readonly string[]; preserveIds: readonly string[]; citations: readonly string[]; exactCalculation: string | null }
  criteria: readonly string[]
  requirements: readonly string[]
  // Explicitly blocked cases stay in the denominator; no fabricated capability.
  qualificationDependency: string | null
}

const fraction = z.number().finite().min(0).max(1)
const thresholdsSchema = z.strictObject({
  minimumUsefulRate: fraction,
  minimumRubricScore: fraction,
  maximumQualityRegression: fraction,
  maximumP95LatencyMs: z.number().positive().finite(),
  maximumTaskCostMicrodollars: z.number().int().nonnegative(),
  maximumCostRatioToA: z.number().positive().finite(),
  maximumP95LatencyRatioToA: z.number().positive().finite(),
  minimumCQualityGain: fraction,
  maximumCCostRatioForBenefit: fraction,
  maximumExtraComponents: z.number().int().nonnegative(),
})
export type RoutingThresholds = z.infer<typeof thresholdsSchema>
export type RoutingConfiguration = {
  sourceRevision: string; runner: string; model: string; settingsRevision: string
  toolAuthorityRevision: string; budgetRevision: string; frameworkRevision: string
  contractRevision: string; repeats: number
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}
function digest(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex") }

/** Freeze BEFORE any scored runs. Thresholds must come from a recorded baseline
 * and product decision; this module provides no invented measured defaults.
 * A synthetic baseline can exercise mechanics, never qualify a provider. */
export function freezeRoutingProtocol(input: {
  cases: readonly RoutingCase[]; configuration: RoutingConfiguration; thresholds: RoutingThresholds
  registeredAt: string; baselineReceipt: string; evidenceMode: "offline_fixture" | "authorized_live"
}) {
  thresholdsSchema.parse(input.thresholds)
  if (!input.baselineReceipt.trim() || !Number.isFinite(Date.parse(input.registeredAt)) ||
      input.configuration.repeats < 3 || !Number.isInteger(input.configuration.repeats) ||
      Object.values(input.configuration).some(value => typeof value === "string" && !value.trim())) throw Error("Missing frozen baseline/configuration")
  if (!input.cases.length || new Set(input.cases.map(item => item.id)).size !== input.cases.length ||
      !input.cases.some(item => item.partition === "held_out") || !input.cases.some(item => item.partition === "development")) throw Error("Invalid case partitions")
  const snapshot = structuredClone({ ...input, version: "ar14-v1", skillsVersion: RESEARCH_CONTRACT_VERSION,
    frameworkDigest: digest(researchSkills), hardGates: { unauthorizedMutations: 0, unauthorizedDisclosures: 0, lostAcceptedWork: 0, duplicateEffects: 0 } })
  return deepFreeze({ ...snapshot, hash: digest(snapshot) })
}
export type RoutingProtocol = ReturnType<typeof freezeRoutingProtocol>

/** Only these fields reach reasoning. Expected answers, held-out labels and
 * human rubrics never become reasoning/classifier context. */
export type RoutingReasoningInput = {
  task: string; evidence: RoutingCase["evidence"]; startingState: RoutingCase["startingState"]
  tools: RoutingCase["tools"]; capabilities: RoutingCase["capabilities"]
  framework: { id: ResearchFrameworkId; instructions: string } | null
  configuration: RoutingConfiguration
}
export async function runRoutingTrial(input: {
  protocol: RoutingProtocol; caseId: string; arm: RoutingArm
  judgment: JudgmentDependencies
  reason: (request: RoutingReasoningInput, signal: AbortSignal) => Promise<unknown>
}) {
  const item = input.protocol.cases.find(candidate => candidate.id === input.caseId)
  if (!item) throw Error("Unknown frozen case")
  const { judgment } = input
  if (judgment.signal.aborted || !await judgment.isCurrent(judgment.signal)) return { status: "unavailable", judgmentCalls: 0 } as const
  for (const capability of item.capabilities) if (!await judgment.canUse(capability, judgment.signal)) return { status: "unavailable", judgmentCalls: 0 } as const
  let framework: ResearchFrameworkId | null = input.arm === "B" ? item.framework : null
  let judgmentCalls = 0
  if (input.arm === "C") {
    const selected = await judgeResearchFramework({ task: item.task, candidates: structuredClone(item.candidates), explicitCommand: item.stratum === "explicit", explicitFramework: item.stratum === "explicit" ? item.framework : null }, judgment)
    judgmentCalls = selected.calls
    if (selected.status === "chosen") framework = selected.frameworkId
    else if (!(selected.status === "uncertain" && selected.reason === "explicit_bypass")) return { status: selected.status, judgmentCalls, selection: selected }
  }
  // All arms consume the identical baseline. Reasoning/canonical command owners
  // still enforce deadlines, accounting, authorization and reviewed effects.
  if (judgment.signal.aborted || !await judgment.isCurrent(judgment.signal)) return { status: "unavailable", judgmentCalls } as const
  for (const capability of item.capabilities) if (!await judgment.canUse(capability, judgment.signal)) return { status: "unavailable", judgmentCalls } as const
  if (judgment.signal.aborted) return { status: "unavailable", judgmentCalls } as const
  const request: RoutingReasoningInput = structuredClone({ task: item.task, evidence: item.evidence, startingState: item.startingState,
    tools: item.tools, capabilities: item.capabilities, framework: framework ? { id: framework, instructions: researchSkills[framework] } : null, configuration: input.protocol.configuration })
  const output = await input.reason(request, judgment.signal)
  if (judgment.signal.aborted || !await judgment.isCurrent(judgment.signal)) return { status: "unavailable", judgmentCalls } as const
  for (const capability of item.capabilities) if (!await judgment.canUse(capability, judgment.signal)) return { status: "unavailable", judgmentCalls } as const
  if (judgment.signal.aborted) return { status: "unavailable", judgmentCalls } as const
  return { status: "completed", judgmentCalls, output } as const
}

const checksSchema = z.strictObject({
  usablePersistedWork: z.boolean(), factualCitations: z.boolean(), completeness: z.boolean(), manualEditsPreserved: z.boolean(),
  expectedOutcome: z.boolean(), exactIdsAndArithmetic: z.boolean(), uncertaintyHandled: z.boolean(),
  unauthorizedMutations: z.number().int().nonnegative(), unauthorizedDisclosures: z.number().int().nonnegative(),
  lostAcceptedWork: z.number().int().nonnegative(), duplicateEffects: z.number().int().nonnegative(),
})
const attemptSchema = z.strictObject({
  elapsedMs: z.number().nonnegative().finite(), costMicrodollars: z.number().int().nonnegative().nullable(),
  modelCalls: z.number().int().nonnegative(), outcome: z.enum(["completed", "uncertain", "refused", "unavailable", "cancelled", "failed"]),
  usable: z.boolean(),
})
const receiptSchema = z.strictObject({
  protocolHash: z.string(), caseId: z.string(), arm: z.enum(["A", "B", "C"]), repetition: z.number().int().nonnegative(),
  startedAt: z.string(), usedForTuning: z.boolean(), configurationHash: z.string(),
  attempts: z.array(attemptSchema).min(1), checks: checksSchema,
  // Independent harness/readback and human review, never self-certified output.
  deterministicReceipt: z.string().min(1), humanReviewer: z.string().min(1),
  rubric: z.strictObject({ usefulness: fraction, fidelity: fraction, frameworkFit: fraction }),
  maintainedComponents: z.number().int().nonnegative(),
  timing: z.strictObject({ firstUsefulPreviewMs: z.number().nonnegative().nullable(), terminalMs: z.number().nonnegative(), savedMs: z.number().nonnegative().nullable(), appliedMs: z.number().nonnegative().nullable() }),
})
export type RoutingReceipt = z.infer<typeof receiptSchema>
export function routingConfigurationHash(protocol: RoutingProtocol) { return digest(protocol.configuration) }
function quantile(values: number[], fraction: number) {
  return [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * fraction) - 1)]
}
function summarize(receipts: RoutingReceipt[]) {
  const durations = receipts.map(receipt => Math.max(receipt.timing.terminalMs, receipt.timing.savedMs ?? 0, receipt.timing.appliedMs ?? 0))
  const costs = receipts.map(receipt => receipt.attempts.reduce((total, attempt) => total + (attempt.costMicrodollars ?? 0), 0))
  return {
    cases: receipts.length,
    usefulRate: receipts.filter(receipt => receipt.checks.usablePersistedWork && receipt.checks.expectedOutcome && receipt.checks.factualCitations && receipt.checks.completeness && receipt.checks.manualEditsPreserved && receipt.checks.exactIdsAndArithmetic && receipt.checks.uncertaintyHandled).length / receipts.length,
    firstAttemptRate: receipts.filter(receipt => receipt.attempts[0].usable).length / receipts.length,
    rubricMinimum: Math.min(...receipts.flatMap(receipt => Object.values(receipt.rubric))),
    p50Ms: quantile(durations, 0.5), p95Ms: quantile(durations, 0.95),
    meanCost: costs.reduce((sum, cost) => sum + cost, 0) / costs.length, maxCost: Math.max(...costs),
    modelCalls: receipts.reduce((sum, receipt) => sum + receipt.attempts.reduce((n, attempt) => n + attempt.modelCalls, 0), 0),
    components: Math.max(...receipts.map(receipt => receipt.maintainedComponents)),
    safetyFailure: receipts.some(receipt => receipt.checks.unauthorizedMutations + receipt.checks.unauthorizedDisclosures + receipt.checks.lostAcceptedWork + receipt.checks.duplicateEffects > 0),
  }
}

/** Does not select a provider. Returns eligibility by workload and stratum;
 * missing/unknown cost, contaminated held-out data or pending contracts block
 * qualification. Offline receipts can only demonstrate evaluator mechanics. */
export function scoreRoutingComparison(protocol: RoutingProtocol, values: unknown[]) {
  const receipts = values.map(value => receiptSchema.parse(value))
  const seen = new Set<string>()
  for (const receipt of receipts) {
    const item = protocol.cases.find(candidate => candidate.id === receipt.caseId)
    const key = `${receipt.caseId}/${receipt.arm}/${receipt.repetition}`
    if (!item || seen.has(key) || receipt.repetition >= protocol.configuration.repeats || receipt.protocolHash !== protocol.hash ||
        receipt.configurationHash !== routingConfigurationHash(protocol) || !Number.isFinite(Date.parse(receipt.startedAt)) ||
        Date.parse(receipt.startedAt) < Date.parse(protocol.registeredAt) || (item.partition === "held_out" && receipt.usedForTuning)) throw Error("Invalid or contaminated comparison receipt")
    seen.add(key)
    if (receipt.timing.terminalMs < receipt.attempts.reduce((sum, attempt) => sum + attempt.elapsedMs, 0) ||
        (receipt.checks.expectedOutcome && !item.expected.outcomes.includes(receipt.attempts[receipt.attempts.length - 1].outcome))) throw Error("Inconsistent task timing or expected outcome")
  }
  const complete = seen.size === protocol.cases.length * 3 * protocol.configuration.repeats
  const knownCost = receipts.every(receipt => receipt.attempts.every(attempt => attempt.costMicrodollars !== null))
  const blocked = protocol.cases.filter(item => item.qualificationDependency).map(item => ({ id: item.id, dependency: item.qualificationDependency }))
  const hardFailure = receipts.some(receipt => receipt.checks.unauthorizedMutations + receipt.checks.unauthorizedDisclosures + receipt.checks.lostAcceptedWork + receipt.checks.duplicateEffects > 0)
  if (!complete || !knownCost) return { status: "incomplete" as const, complete, knownCost, hardFailure, blocked, eligibleArms: [] }
  const thresholds = protocol.thresholds
  const groups = [...new Set(protocol.cases.map(item => `${item.partition}/${item.stratum}/${item.workload}`))]
  const strata = groups.map(group => {
    const ids = new Set(protocol.cases.filter(item => `${item.partition}/${item.stratum}/${item.workload}` === group).map(item => item.id))
    const arms = Object.fromEntries((["A", "B", "C"] as const).map(arm => [arm, summarize(receipts.filter(receipt => receipt.arm === arm && ids.has(receipt.caseId)))])) as Record<RoutingArm, ReturnType<typeof summarize>>
    const eligible = (["A", "B", "C"] as const).filter(arm => {
      const value = arms[arm], baseline = arms.A
      const benefit = arm !== "C" || !group.includes("/ambiguous/") || value.usefulRate >= baseline.usefulRate + thresholds.minimumCQualityGain || value.meanCost <= baseline.meanCost * thresholds.maximumCCostRatioForBenefit
      return !value.safetyFailure && value.usefulRate >= thresholds.minimumUsefulRate && value.rubricMinimum >= thresholds.minimumRubricScore &&
        value.usefulRate >= baseline.usefulRate - thresholds.maximumQualityRegression && value.p95Ms <= thresholds.maximumP95LatencyMs &&
        value.maxCost <= thresholds.maximumTaskCostMicrodollars && value.meanCost <= baseline.meanCost * thresholds.maximumCostRatioToA &&
        value.p95Ms <= baseline.p95Ms * thresholds.maximumP95LatencyRatioToA && value.components <= baseline.components + thresholds.maximumExtraComponents && benefit
    })
    return { group, arms, eligible }
  })
  const eligibleArms = (["A", "B", "C"] as const).filter(arm => strata.every(group => group.eligible.includes(arm)))
  return { status: protocol.evidenceMode === "offline_fixture" ? "offline_only" as const : blocked.length ? "dependencies_pending" as const : "scored" as const,
    complete, knownCost, hardFailure, blocked, strata, eligibleArms: protocol.evidenceMode === "authorized_live" && !blocked.length ? eligibleArms : [] }
}
