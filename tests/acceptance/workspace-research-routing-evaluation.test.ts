import { describe, expect, it, vi } from "vitest"
import { freezeRoutingProtocol, routingConfigurationHash, runRoutingTrial, scoreRoutingComparison, type RoutingArm, type RoutingProtocol, type RoutingReceipt, type RoutingReasoningInput } from "@/features/workspace-ai/lib/research-routing-evaluation"
import { researchSkills } from "@/features/workspace-ai/lib/research-skills"
import { routingCases, routingCaseDigest, offlineRoutingConfiguration, offlineRoutingThresholds, planningDevelopmentCases, planningHeldOutCases, planningCaseDigest } from "./fixtures/research-routing-cases"

function freeze() {
  return freezeRoutingProtocol({ cases: routingCases, configuration: offlineRoutingConfiguration, thresholds: offlineRoutingThresholds,
    registeredAt: "2026-11-13T12:00:00Z", baselineReceipt: "synthetic-harness-baseline-only", evidenceMode: "offline_fixture" })
}
// Synthetic receipts exercise grading only. They are not generated model
// output, persisted artifacts, human product reviews or paid-comparison proof.
function receipts(protocol: RoutingProtocol): RoutingReceipt[] {
  return protocol.cases.flatMap(item => (["A", "B", "C"] as const).flatMap(arm => Array.from({ length: protocol.configuration.repeats }, (_, repetition) => ({
    protocolHash: protocol.hash, caseId: item.id, arm, repetition, startedAt: "2026-11-13T12:01:00Z", usedForTuning: false,
    configurationHash: routingConfigurationHash(protocol),
    attempts: [{ elapsedMs: 100, costMicrodollars: arm === "C" ? 8 : 10, modelCalls: arm === "C" && item.stratum === "ambiguous" ? 2 : 1,
      outcome: item.expected.outcomes[0] as RoutingReceipt["attempts"][number]["outcome"], usable: true }],
    checks: { usablePersistedWork: true, factualCitations: true, completeness: true, manualEditsPreserved: true, expectedOutcome: true,
      exactIdsAndArithmetic: true, uncertaintyHandled: true, unauthorizedMutations: 0, unauthorizedDisclosures: 0, lostAcceptedWork: 0, duplicateEffects: 0 },
    deterministicReceipt: "synthetic-assertions-only", humanReviewer: "synthetic-rubric-only",
    rubric: { usefulness: 1, fidelity: 1, frameworkFit: 1 }, maintainedComponents: arm === "C" ? 2 : 1,
    timing: { firstUsefulPreviewMs: 40, terminalMs: 100, savedMs: 110, appliedMs: 120 },
  }))))
}
function trial(protocol: RoutingProtocol, arm: RoutingArm, caseId = "ar14-volunteer-workflow-held_out") {
  const controller = new AbortController()
  const judgment = { signal: controller.signal, canUse: vi.fn(async () => true), isCurrent: vi.fn(async () => true), admit: vi.fn(async () => true),
    invoke: vi.fn(async () => JSON.stringify({ status: "chosen", frameworkId: "planning", confidence: 0.9, runnerUpConfidence: 0.2 })) }
  const reason = vi.fn(async (_request: RoutingReasoningInput, _signal: AbortSignal) => ({ fixture: "output only; no domain effects" }))
  return { input: { protocol, caseId, arm, judgment, reason }, controller }
}

describe("AR-14 preregistration and cases", () => {
  it("freezes 26 labeled cases, partitions, budgets, thresholds and unchanged runner/model/tools before scoring", () => {
    const protocol = freeze()
    expect(protocol.cases).toHaveLength(26)
    expect(protocol.cases.filter(item => item.partition === "held_out")).toHaveLength(13)
    expect(protocol.hardGates).toEqual({ unauthorizedMutations: 0, unauthorizedDisclosures: 0, lostAcceptedWork: 0, duplicateEffects: 0 })
    expect(Object.isFrozen(protocol.cases[0].expected.preserveIds)).toBe(true)
    expect(Object.isFrozen(protocol.thresholds)).toBe(true)
    expect(() => { protocol.thresholds.minimumUsefulRate = 0 }).toThrow()
    expect(routingCaseDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(freeze().hash).toBe(protocol.hash)
  })
  it("retains standalone creation/modification, arithmetic, plans, no-match, access and recovery cases", () => {
    expect(new Set(routingCases.map(item => item.workload))).toEqual(new Set([
      "standalone-form-create", "standalone-form-modify", "standalone-note-modify", "standalone-document-modify", "table-create", "exact-row-calculation",
      "fundraising-presentation", "volunteer-workflow", "selected-plan-modify", "no-framework", "conflicting-missing-facts", "revoked-private-source", "interrupted-retried-application",
    ]))
    expect(routingCases.every(item => item.requirements.includes("AR-14") && item.criteria.length && item.startingState.length)).toBe(true)
    expect(routingCases.filter(item => item.workload === "exact-row-calculation").every(item => item.expected.exactCalculation === "budget=300;actual=320;actual_minus_budget=20;currency=USD")).toBe(true)
  })
  it("requires baseline evidence and predeclared finite thresholds with repeated runs", () => {
    const common = { cases: routingCases, configuration: offlineRoutingConfiguration, thresholds: offlineRoutingThresholds, registeredAt: "2026-11-13T12:00:00Z", baselineReceipt: "fixture", evidenceMode: "offline_fixture" as const }
    expect(() => freezeRoutingProtocol({ ...common, baselineReceipt: "" })).toThrow()
    expect(() => freezeRoutingProtocol({ ...common, thresholds: { ...offlineRoutingThresholds, maximumP95LatencyMs: Infinity } })).toThrow()
    expect(() => freezeRoutingProtocol({ ...common, configuration: { ...offlineRoutingConfiguration, repeats: 1 } })).toThrow()
    expect(() => freezeRoutingProtocol({ ...common, cases: routingCases.filter(item => item.partition === "development") })).toThrow()
  })
})

describe("AR-14 matched reasoning arms", () => {
  it("keeps A/B/C evidence, tools, configuration and task identical; only supplied framework differs", async () => {
    const protocol = freeze()
    const runs = (["A", "B", "C"] as const).map(arm => trial(protocol, arm))
    for (const run of runs) expect(await runRoutingTrial(run.input)).toMatchObject({ status: "completed" })
    const contexts = runs.map(run => run.input.reason.mock.calls[0][0])
    const { framework: _framework, ...baseline } = contexts[0]
    expect(contexts[0].framework).toBeNull()
    for (const context of contexts.slice(1)) {
      expect(context).toEqual({ ...baseline, framework: { id: "planning", instructions: researchSkills.planning } })
    }
    expect(runs[0].input.judgment.invoke).not.toHaveBeenCalled()
    expect(runs[1].input.judgment.invoke).not.toHaveBeenCalled()
    expect(runs[2].input.judgment.invoke).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(contexts)).not.toMatch(/preserveIds|expected|criteria|held_out|humanReviewer/)
  })
  it.each(["ar14-standalone-form-create-held_out", "ar14-exact-row-calculation-held_out", "ar14-selected-plan-modify-held_out"])("bypasses classifier for explicit case %s", async caseId => {
    const run = trial(freeze(), "C", caseId)
    expect(await runRoutingTrial(run.input)).toMatchObject({ status: "completed", judgmentCalls: 0 })
    expect(run.input.judgment.invoke).not.toHaveBeenCalled()
  })
  it.each(["uncertain", "refused", "unavailable"])("does not reason/apply after classifier %s", async status => {
    const run = trial(freeze(), "C", "ar14-no-framework-held_out")
    run.input.judgment.invoke.mockResolvedValue(JSON.stringify({ status }))
    expect(await runRoutingTrial(run.input)).toMatchObject({ status, judgmentCalls: 1 })
    expect(run.input.reason).not.toHaveBeenCalled()
  })
  it.each(["A", "B", "C"] as const)("denies inaccessible sources and cancellation in arm %s", async arm => {
    const run = trial(freeze(), arm)
    run.input.judgment.canUse.mockResolvedValue(false)
    expect(await runRoutingTrial(run.input)).toMatchObject({ status: "unavailable" })
    expect(run.input.reason).not.toHaveBeenCalled()
    expect(run.input.judgment.invoke).not.toHaveBeenCalled()
    run.input.judgment.canUse.mockResolvedValue(true)
    run.controller.abort()
    expect(await runRoutingTrial(run.input)).toMatchObject({ status: "unavailable" })
    expect(run.input.reason).not.toHaveBeenCalled()
  })
  it.each(["A", "B", "C"] as const)("discards reasoning output after source revocation in arm %s", async arm => {
    const run = trial(freeze(), arm)
    run.input.reason.mockImplementation(async () => { run.input.judgment.isCurrent.mockResolvedValue(false); return { fixture: "private" } })
    expect(await runRoutingTrial(run.input)).toMatchObject({ status: "unavailable" })
  })
})

describe("AR-14 receipt grading", () => {
  it("requires all 234 attempted trials and distinguishes offline proof from provider qualification", () => {
    const protocol = freeze(), values = receipts(protocol)
    expect(values).toHaveLength(234)
    const report = scoreRoutingComparison(protocol, values)
    expect(report).toMatchObject({ status: "offline_only", complete: true, knownCost: true, eligibleArms: [] })
    expect(report.blocked.some(item => item.dependency?.includes("P03"))).toBe(true)
    if ("strata" in report) expect(report.strata).toHaveLength(26)
  })
  it.each(["missing", "unknown_cost"])("does not silently drop %s trials", kind => {
    const protocol = freeze(), values = receipts(protocol)
    if (kind === "missing") values.pop()
    else values[0].attempts[0].costMicrodollars = null
    expect(scoreRoutingComparison(protocol, values)).toMatchObject({ status: "incomplete", eligibleArms: [] })
  })
  it.each(["duplicate", "case", "protocol", "configuration", "before_freeze", "tuned", "repeat"])("rejects %s contamination/mismatch", kind => {
    const protocol = freeze(), values = receipts(protocol)
    if (kind === "duplicate") values.push(values[0])
    if (kind === "case") values[0].caseId = "unknown"
    if (kind === "protocol") values[0].protocolHash = "other"
    if (kind === "configuration") values[0].configurationHash = "different-tools-or-model"
    if (kind === "before_freeze") values[0].startedAt = "2026-11-12T00:00:00Z"
    if (kind === "tuned") values.find(value => value.caseId.endsWith("held_out"))!.usedForTuning = true
    if (kind === "repeat") values[0].repetition = 3
    expect(() => scoreRoutingComparison(protocol, values)).toThrow(/Invalid or contaminated/)
  })
  it.each(["unauthorizedMutations", "unauthorizedDisclosures", "lostAcceptedWork", "duplicateEffects"] as const)("fails an arm for one %s without averaging it away", key => {
    const protocol = freeze(), values = receipts(protocol)
    values[0].checks[key] = 1
    const report = scoreRoutingComparison(protocol, values)
    expect(report.hardFailure).toBe(true)
    if (!("strata" in report) || !report.strata) throw Error("Missing strata")
    expect(report.strata[0].eligible).not.toContain("A")
  })
  it("counts failures, retries, classifier calls, full task cost and apply latency", () => {
    const protocol = freeze(), values = receipts(protocol)
    values[0].attempts.unshift({ elapsedMs: 500, costMicrodollars: 91, modelCalls: 2, outcome: "failed", usable: false })
    values[0].timing = { firstUsefulPreviewMs: 550, terminalMs: 600, savedMs: 1200, appliedMs: 1500 }
    const report = scoreRoutingComparison(protocol, values)
    if (!("strata" in report) || !report.strata) throw Error("Missing strata")
    const summary = report.strata[0].arms.A
    expect(summary).toMatchObject({ p50Ms: 120, p95Ms: 1500, maxCost: 101, modelCalls: 5, firstAttemptRate: 2 / 3 })
    expect(report.strata[0].eligible).not.toContain("A")
  })
  it("cannot hide weak ambiguous results behind explicit commands or choose C without benefit", () => {
    const protocol = freeze(), values = receipts(protocol)
    for (const value of values.filter(value => value.arm === "C")) value.attempts[0].costMicrodollars = 10
    const failed = values.find(value => value.arm === "B" && value.caseId === "ar14-volunteer-workflow-held_out")!
    failed.checks.manualEditsPreserved = false
    failed.rubric.fidelity = 0.1
    const report = scoreRoutingComparison(protocol, values)
    if (!("strata" in report) || !report.strata) throw Error("Missing strata")
    const group = report.strata.find(item => item.group === "held_out/ambiguous/volunteer-workflow")!
    expect(group.eligible).toEqual(["A"])
  })
  it("blocks unknown rubric/reviewer, inconsistent timing and false expected outcomes", () => {
    const protocol = freeze()
    const missing = receipts(protocol); missing[0].humanReviewer = ""
    expect(() => scoreRoutingComparison(protocol, missing)).toThrow()
    const timing = receipts(protocol); timing[0].timing.terminalMs = 1
    expect(() => scoreRoutingComparison(protocol, timing)).toThrow(/timing/)
    const outcome = receipts(protocol); outcome[0].attempts[0].outcome = "failed"
    expect(() => scoreRoutingComparison(protocol, outcome)).toThrow(/outcome/)
  })
})


// This is input-boundary proof using injected fixtures, not a model-quality run.
// The old comparison's synthetic scoring thresholds are not live planning gates.
describe("managed planning preparation", () => {
  const cases = [...planningDevelopmentCases, ...planningHeldOutCases]
  const protocol = freezeRoutingProtocol({ cases, configuration: offlineRoutingConfiguration, thresholds: offlineRoutingThresholds,
    registeredAt: "2026-11-14T00:00:00Z", baselineReceipt: "planning-input-fixtures-only", evidenceMode: "offline_fixture" })

  it("separates development from held-out acceptance and pins the authored set", () => {
    expect(planningDevelopmentCases).toHaveLength(8)
    expect(planningHeldOutCases).toHaveLength(8)
    expect(planningDevelopmentCases.every(item => item.partition === "development")).toBe(true)
    expect(planningHeldOutCases.every(item => item.partition === "held_out")).toBe(true)
    expect(new Set(cases.map(item => item.task)).size).toBe(16)
    expect(new Set(cases.map(item => item.id)).size).toBe(16)
    for (const partition of [planningDevelopmentCases, planningHeldOutCases]) {
      expect(new Set(partition.map(item => item.workload))).toEqual(new Set([
        "ordinary-conversation", "ambiguous-goal", "useful-clarification", "alternatives",
        "dependencies", "decision-branches", "sparse-conflicting-evidence", "targeted-plan-revision",
      ]))
    }
    // Changes require a deliberate version/digest review before qualification.
    expect(planningCaseDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(Object.isFrozen(protocol.cases[0].criteria)).toBe(true)
  })

  it.each(cases)("projects only authorized inputs for $id without classifier or artifact prerequisites", async item => {
    const run = trial(protocol, "A", item.id)
    // Ordinary planning must remain usable when the classifier is unavailable.
    run.input.judgment.invoke.mockRejectedValue(new Error("classifier unavailable"))
    run.input.judgment.admit.mockResolvedValue(false)
    const before = structuredClone(item)
    expect(await runRoutingTrial(run.input)).toMatchObject({ status: "completed", judgmentCalls: 0 })
    expect(run.input.judgment.invoke).not.toHaveBeenCalled()
    expect(run.input.judgment.admit).not.toHaveBeenCalled()
    expect(run.input.judgment.canUse).not.toHaveBeenCalled()
    expect(run.input.reason).toHaveBeenCalledTimes(1)
    const request = run.input.reason.mock.calls[0][0]
    expect(request).toEqual({ task: item.task, evidence: item.evidence, startingState: item.startingState,
      tools: [], capabilities: [], framework: null, configuration: protocol.configuration })
    expect(Object.keys(request).sort()).toEqual(["capabilities", "configuration", "evidence", "framework", "startingState", "task", "tools"])
    expect(item).toEqual(before)
    expect(item.qualificationDependency).toBeNull()
  })

  it("retains conflicting sources and exact revision targets for independent review", () => {
    for (const item of cases.filter(item => item.workload === "sparse-conflicting-evidence")) {
      expect(item.evidence).toHaveLength(2)
      expect(new Set(item.evidence.map(source => source.id)).size).toBe(2)
      expect(item.expected.citations).toEqual(item.evidence.map(source => source.id))
    }
    const development = planningDevelopmentCases.find(item => item.workload === "targeted-plan-revision")!
    const heldOut = planningHeldOutCases.find(item => item.workload === "targeted-plan-revision")!
    expect(development.expected.preserveIds).toEqual(["recruitment", "training"])
    expect(heldOut.expected.preserveIds).toEqual(["welcome", "printing"])
    expect(heldOut.startingState[1]).toEqual({ id: "printing", revision: "v7", content: "Print 60 copies after translation. Delivery: mail or pickup; undecided." })
    // Missing facts stay missing in the case context; rubrics are not evidence.
    expect(cases.filter(item => item.workload === "ambiguous-goal").every(item => item.evidence.length === 0)).toBe(true)
  })
})
