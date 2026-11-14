import { afterEach, describe, expect, it, vi } from "vitest"
import { judgeResearchFramework, judgmentLimits, type JudgmentDependencies, type JudgmentInput } from "@/features/workspace-ai/lib/research-judgment"

const chosen = JSON.stringify({ status: "chosen", frameworkId: "planning", confidence: 0.95, runnerUpConfidence: 0.1 })
function input(): JudgmentInput {
  return { task: "Coordinate volunteer onboarding", explicitCommand: false, explicitFramework: null,
    candidates: [{ id: "planning", capabilities: ["plan"] }, { id: "research", capabilities: ["workspace_note"] }] }
}
function harness(overrides: Partial<JudgmentDependencies> = {}) {
  const controller = new AbortController()
  const dependencies = { signal: controller.signal, canUse: vi.fn(async () => true), isCurrent: vi.fn(async () => true),
    admit: vi.fn(async () => true), invoke: vi.fn(async () => chosen), ...overrides }
  return { controller, dependencies }
}
afterEach(() => vi.useRealTimers())

describe("bounded framework judgment", () => {
  it("normalizes a chosen allowed ID without execution authority", async () => {
    const { dependencies } = harness()
    expect(await judgeResearchFramework(input(), dependencies)).toEqual({ status: "chosen", frameworkId: "planning", route: "judgment", calls: 1 })
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
    expect(dependencies.admit).toHaveBeenCalledTimes(1)
  })
  it.each(["uncertain", "refused", "unavailable"] as const)("preserves %s without fallback", async status => {
    const { dependencies } = harness({ invoke: vi.fn(async () => JSON.stringify({ status })) })
    expect(await judgeResearchFramework(input(), dependencies)).toMatchObject({ status, calls: 1 })
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
  })
  it.each([[0.79, 0.1], [0.9, 0.8], [0.8, 0.9]])("returns uncertain for confidence/margin %s/%s", async (confidence, runnerUpConfidence) => {
    const { dependencies } = harness({ invoke: async () => JSON.stringify({ status: "chosen", frameworkId: "planning", confidence, runnerUpConfidence }) })
    expect(await judgeResearchFramework(input(), dependencies)).toMatchObject({ status: "uncertain", reason: "ambiguous" })
  })
  it("filters denied candidates before classification and omits private labels", async () => {
    const { dependencies } = harness({ canUse: vi.fn(async id => id === "plan") })
    await judgeResearchFramework(input(), dependencies)
    expect(dependencies.invoke).toHaveBeenCalledWith({ task: input().task, candidates: [{ id: "planning", capabilities: ["plan"] }] }, expect.any(AbortSignal))
  })
  it("requires every capability of a candidate and does not disclose denied IDs", async () => {
    const request = input()
    request.candidates[0].capabilities.push("workspace_form")
    const { dependencies } = harness({ canUse: vi.fn(async id => id === "plan") })
    expect(await judgeResearchFramework(request, dependencies)).toEqual({ status: "unavailable", reason: "no_candidates", calls: 0 })
    expect(dependencies.invoke).not.toHaveBeenCalled()
  })
  it("rejects a model choosing a filtered candidate", async () => {
    const { dependencies } = harness({ canUse: vi.fn(async id => id === "workspace_note") })
    expect(await judgeResearchFramework(input(), dependencies)).toEqual({ status: "unavailable", reason: "invalid_response", calls: 1 })
  })
  it.each([true, false])("bypasses judgment for an explicit command (selected framework %s)", async withFramework => {
    const { dependencies } = harness()
    const result = await judgeResearchFramework({ ...input(), explicitCommand: true, explicitFramework: withFramework ? "planning" : null }, dependencies)
    expect(result).toMatchObject(withFramework ? { status: "chosen", route: "explicit", calls: 0 } : { status: "uncertain", reason: "explicit_bypass", calls: 0 })
    expect(dependencies.admit).not.toHaveBeenCalled()
    expect(dependencies.invoke).not.toHaveBeenCalled()
  })
  it("does not replace an inaccessible explicit framework", async () => {
    const { dependencies } = harness({ canUse: vi.fn(async id => id === "workspace_note") })
    expect(await judgeResearchFramework({ ...input(), explicitFramework: "planning" }, dependencies)).toMatchObject({ status: "unavailable", reason: "no_candidates", calls: 0 })
  })
  it.each(["before", "admission", "during"])("denies source revocation %s dispatch", async phase => {
    let current = phase !== "before"
    const { dependencies } = harness({ isCurrent: async () => current,
      admit: vi.fn(async () => { if (phase === "admission") current = false; return true }),
      invoke: vi.fn(async () => { current = false; return chosen }) })
    expect(await judgeResearchFramework(input(), dependencies)).toMatchObject({ status: "unavailable", reason: "access_changed", calls: phase === "during" ? 1 : 0 })
    expect(dependencies.invoke).toHaveBeenCalledTimes(phase === "during" ? 1 : 0)
  })
  it("rechecks candidate authority after admission and after classification", async () => {
    for (const phase of ["admission", "during"]) {
      let permitted = true
      const { dependencies } = harness({ canUse: async () => permitted,
        admit: async () => { if (phase === "admission") permitted = false; return true },
        invoke: vi.fn(async () => { permitted = false; return chosen }) })
      expect(await judgeResearchFramework(input(), dependencies)).toMatchObject({ status: "unavailable", reason: "access_changed" })
      expect(dependencies.invoke).toHaveBeenCalledTimes(phase === "during" ? 1 : 0)
    }
  })
  it("does not dispatch without availability or budget", async () => {
    const missing = harness({ invoke: undefined })
    expect(await judgeResearchFramework(input(), missing.dependencies)).toMatchObject({ reason: "provider_unavailable", calls: 0 })
    const denied = harness({ admit: async () => false })
    expect(await judgeResearchFramework(input(), denied.dependencies)).toMatchObject({ reason: "budget_unavailable", calls: 0 })
    expect(denied.dependencies.invoke).not.toHaveBeenCalled()
  })
  it.each(["{broken", "[]", JSON.stringify({ status: "chosen", frameworkId: "invented", confidence: 1, runnerUpConfidence: 0 }), JSON.stringify({ status: "refused", privateText: "secret" }), "x".repeat(2049)])("rejects malformed/oversized response %# without repair", async raw => {
    const { dependencies } = harness({ invoke: vi.fn(async () => raw) })
    expect(await judgeResearchFramework(input(), dependencies)).toEqual({ status: "unavailable", reason: "invalid_response", calls: 1 })
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
  })
  it("bounds inputs, duplicates and unregistered identifiers before any callback", async () => {
    const requests = [
      { ...input(), task: "x".repeat(6001) }, { ...input(), task: "界".repeat(5000) },
      { ...input(), candidates: [input().candidates[0], input().candidates[0]] },
      { ...input(), candidates: [{ id: "planning", capabilities: ["plan", "plan"] }] },
      { ...input(), candidates: [{ id: "private-secret", capabilities: ["admin"] }] },
      { ...input(), actorRole: "owner" },
    ]
    for (const request of requests) {
      const { dependencies } = harness()
      expect(await judgeResearchFramework(request as JudgmentInput, dependencies)).toMatchObject({ reason: "invalid_input", calls: 0 })
      expect(dependencies.isCurrent).not.toHaveBeenCalled()
    }
  })
  it("sanitizes thrown provider errors and never retries", async () => {
    const { dependencies } = harness({ invoke: vi.fn(async () => { throw Error("private provider credential") }) })
    expect(await judgeResearchFramework(input(), dependencies)).toEqual({ status: "unavailable", reason: "provider_error", calls: 1 })
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
  })
  it("cancels before dispatch", async () => {
    const { controller, dependencies } = harness()
    controller.abort()
    expect(await judgeResearchFramework(input(), dependencies)).toEqual({ status: "unavailable", reason: "cancelled", calls: 0 })
    expect(dependencies.invoke).not.toHaveBeenCalled()
  })
  it("cancels an uncooperative authority callback without later dispatch", async () => {
    let resolve!: (value: boolean) => void
    const { controller, dependencies } = harness({ isCurrent: () => new Promise<boolean>(done => { resolve = done }) })
    const pending = judgeResearchFramework(input(), dependencies)
    controller.abort()
    expect(await pending).toEqual({ status: "unavailable", reason: "cancelled", calls: 0 })
    resolve(true)
    await Promise.resolve()
    expect(dependencies.invoke).not.toHaveBeenCalled()
  })
  it("discards a late classification after cancellation", async () => {
    let resolve!: (value: string) => void
    let started!: () => void
    const invoked = new Promise<void>(done => { started = done })
    const { controller, dependencies } = harness({ invoke: vi.fn((_request, signal) => { expect(signal.aborted).toBe(false); started(); return new Promise<string>(done => { resolve = done }) }) })
    const pending = judgeResearchFramework(input(), dependencies)
    await invoked
    controller.abort()
    expect(await pending).toEqual({ status: "unavailable", reason: "cancelled", calls: 1 })
    resolve(chosen)
    await Promise.resolve()
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
  })
  it("enforces the total deadline even when an adapter never resolves", async () => {
    vi.useFakeTimers()
    const { dependencies } = harness({ invoke: vi.fn(async () => new Promise<string>(() => {})) })
    const pending = judgeResearchFramework(input(), dependencies)
    await vi.advanceTimersByTimeAsync(judgmentLimits.deadlineMs)
    expect(await pending).toEqual({ status: "unavailable", reason: "deadline", calls: 1 })
    expect(vi.getTimerCount()).toBe(0)
    expect(dependencies.invoke).toHaveBeenCalledTimes(1)
  })
})
