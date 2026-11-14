import { describe, expect, it } from "vitest"
import { createManagedUsageProjection, reconcileManagedUsage } from "@/features/ai-credits/server/managed-accounting"
import type { ManagedUsageObservation } from "@/features/ai-credits/managed-types"

const tariff = { model: "fixture", version: "fixture-v1", inputMicrodollarsPerMillion: 1_000_000,
  cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 2_000_000, microdollarsPerCredit: 10 }
const initial = () => createManagedUsageProjection({ operationId: "op", sessionId: "session", model: "fixture", tariff, reservedMicrodollars: 100 })
const observation = (patch: Partial<ManagedUsageObservation> = {}): ManagedUsageObservation => ({
  operationId: "op", sessionId: "session", turnId: "turn1", provider: "openai", model: "fixture",
  tariffVersion: "fixture-v1", sequence: 1, retrievedAt: "2026-11-14T12:00:00Z", scope: "root_turn",
  outcome: "running", usage: null, ...patch,
})

describe("managed usage snapshots", () => {
  it("requires explicit exception mode for an unknown reservation", () => {
    expect(() => createManagedUsageProjection({ operationId: "op", sessionId: "session", model: "fixture", tariff,
      reservedMicrodollars: null } as Parameters<typeof createManagedUsageProjection>[0])).toThrow("Invalid managed reservation")
  })
  it.each(["failed", "canceled", "succeeded"] as const)("retains unknown maximum through %s, partial/revised/stale observations and duplicates", outcome => {
    let state = createManagedUsageProjection({ operationId: "op", sessionId: "session", model: "fixture", tariff,
      reservedMicrodollars: null, exposureMode: "synthetic_one_test_exception" })
    expect(state).toMatchObject({ retainedExposureMicrodollars: null, estimatedMicrodollars: null, observedHighWaterMicrodollars: 0 })
    state = reconcileManagedUsage(state, observation()).projection
    state = reconcileManagedUsage(state, observation({ sequence: 2, usage: { inputTokens: 10, cachedInputTokens: null, outputTokens: 5 } })).projection
    expect(state).toMatchObject({ retainedExposureMicrodollars: null, estimatedMicrodollars: null, observedHighWaterMicrodollars: 20 })
    const current = observation({ sequence: 4, outcome, usage: { inputTokens: 10, cachedInputTokens: 5, outputTokens: 5 } })
    state = reconcileManagedUsage(state, current).projection
    state = reconcileManagedUsage(state, observation({ sequence: 3, usage: { inputTokens: 200, cachedInputTokens: null, outputTokens: 50 } })).projection
    expect(state).toMatchObject({ retainedExposureMicrodollars: null, reservedMicrodollars: null, estimatedMicrodollars: 15,
      observedHighWaterMicrodollars: 300, memberChargeCredits: 0, providerCostState: "unconfirmed" })
    expect(reconcileManagedUsage(state, current).changed).toBe(false)
    state = reconcileManagedUsage(state, { ...current, sequence: 5, usage: null }).projection
    expect(state).toMatchObject({ retainedExposureMicrodollars: null, estimatedMicrodollars: null, observedHighWaterMicrodollars: 300 })
    expect(state.turns).toHaveLength(1)
  })
  it("replaces null → partial → full → revised without charging or releasing exposure", () => {
    let state = initial()
    state = reconcileManagedUsage(state, observation()).projection
    expect(state.estimatedMicrodollars).toBeNull()
    state = reconcileManagedUsage(state, observation({ sequence: 2, usage: { inputTokens: 10, cachedInputTokens: null, outputTokens: 5 } })).projection
    expect(state.estimatedMicrodollars).toBeNull()
    const full = observation({ sequence: 3, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 }, outcome: "succeeded" })
    state = reconcileManagedUsage(state, full).projection
    expect(state.estimatedMicrodollars).toBe(20)
    const revised = reconcileManagedUsage(state, { ...full, sequence: 4, usage: { inputTokens: 10, cachedInputTokens: 5, outputTokens: 5 } })
    expect(revised.estimateDeltaMicrodollars).toBe(-5)
    expect(revised.projection).toMatchObject({ estimatedMicrodollars: 15, retainedExposureMicrodollars: 100, providerCostState: "unconfirmed", memberChargeCredits: 0 })
    expect(revised.projection.turns).toHaveLength(1)
  })
  it("makes a duplicate and stale observation no-ops; conflicts never overwrite", () => {
    const event = observation({ sequence: 2 })
    const state = reconcileManagedUsage(initial(), event).projection
    expect(reconcileManagedUsage(state, event)).toEqual({ projection: state, changed: false, estimateDeltaMicrodollars: 0 })
    expect(reconcileManagedUsage(state, observation()).changed).toBe(false)
    expect(() => reconcileManagedUsage(state, { ...event, outcome: "failed" })).toThrow("identity conflict")
  })
  it("keeps high-water exposure after an overrun is revised downward or becomes unknown", () => {
    const event = observation({ usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 100 } })
    const state = reconcileManagedUsage(initial(), event).projection
    expect(state.retainedExposureMicrodollars).toBe(300)
    const revised = reconcileManagedUsage(state, { ...event, sequence: 2, usage: null })
    expect(revised.projection.estimatedMicrodollars).toBeNull()
    expect(revised.estimateDeltaMicrodollars).toBeNull()
    expect(revised.projection.retainedExposureMicrodollars).toBe(300)
  })
  it("retains exposure revealed by a partial or older retrieval without replacing the current estimate", () => {
    const current = observation({ sequence: 3, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 } })
    let state = reconcileManagedUsage(initial(), current).projection
    state = reconcileManagedUsage(state, observation({ sequence: 2, usage: { inputTokens: 200, cachedInputTokens: null, outputTokens: 50 } })).projection
    expect(state.estimatedMicrodollars).toBe(20)
    expect(state.retainedExposureMicrodollars).toBe(300)
    state = reconcileManagedUsage(state, { ...current, sequence: 4, usage: null }).projection
    expect(state.retainedExposureMicrodollars).toBe(300)
  })
  it.each(["failed", "canceled", "succeeded"] as const)("separates %s outcome, expense and member charge", outcome => {
    const event = observation({ outcome, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 } })
    const state = reconcileManagedUsage(initial(), event).projection
    expect(state).toMatchObject({ estimatedMicrodollars: 20, memberChargeCredits: 0, providerCostState: "unconfirmed" })
    expect(() => reconcileManagedUsage(state, { ...event, sequence: 2, outcome: "running" })).toThrow("terminal outcome")
  })
  it("retrieves a lost completion into the same turn without needing an inference retry", () => {
    const state = reconcileManagedUsage(initial(), observation()).projection
    const recovered = reconcileManagedUsage(state, observation({ sequence: 2, outcome: "succeeded" })).projection
    expect(recovered.turns).toHaveLength(1)
    expect(recovered.estimatedMicrodollars).toBeNull()
    expect(recovered.retainedExposureMicrodollars).toBe(100)
  })
  it("sums distinct turns once while keeping a partial total unknown", () => {
    const event = observation({ usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 } })
    let state = reconcileManagedUsage(initial(), event).projection
    state = reconcileManagedUsage(state, { ...event, turnId: "turn2" }).projection
    expect(state.estimatedMicrodollars).toBe(40)
    state = reconcileManagedUsage(state, observation({ turnId: "turn3" })).projection
    expect(state.estimatedMicrodollars).toBeNull()
    expect(() => reconcileManagedUsage(state, observation({ turnId: "turn4" }))).toThrow("turn limit")
  })
  it.each([
    { operationId: "different" }, { sessionId: "different" }, { model: "different" },
    { tariffVersion: "different" }, { scope: "session_total" }, { scope: "subagent_turn" },
    { provider: "other" }, { sequence: 0 }, { sequence: NaN }, { retrievedAt: "not-a-time" },
  ])("rejects incorrect attribution or ordering %j", patch => {
    expect(() => reconcileManagedUsage(initial(), observation(patch as Partial<ManagedUsageObservation>))).toThrow()
  })
  it.each([
    { inputTokens: -1, cachedInputTokens: 0, outputTokens: 0 },
    { inputTokens: 1, cachedInputTokens: 2, outputTokens: 0 },
    { inputTokens: 1, cachedInputTokens: 0, outputTokens: Infinity },
    { inputTokens: 1, cachedInputTokens: undefined, outputTokens: 0 },
  ])("rejects malformed usage instead of interpreting it as free", usage => {
    expect(() => reconcileManagedUsage(initial(), observation({ usage: usage as ManagedUsageObservation["usage"] }))).toThrow()
  })
  it("copies only accounting fields and never stores raw prompts", () => {
    const input = { ...observation(), prompt: "private", usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5, text: "private" } }
    const state = reconcileManagedUsage(initial(), input).projection
    expect(JSON.stringify(state)).not.toContain("private")
    input.usage.inputTokens = 1000
    expect(state.turns[0].usage?.inputTokens).toBe(10)
  })
})
