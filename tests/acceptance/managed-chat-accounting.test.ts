import { describe, expect, it, vi, beforeEach } from "vitest"
import { reserveManagedChatTurn, claimManagedChatTurn, correlateManagedChatTurn, recordManagedChatResult,
  readManagedChatFinancialState, readManagedChatStagingPolicy, cancelManagedChatTurn } from "@/features/ai-credits/accounting"
import type { ManagedChatReserveInput, ManagedChatResultInput } from "@/features/ai-credits/types"

const rpc = vi.hoisted(() => vi.fn())
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc }) }))
const identity = { runId: "11111111-1111-4111-8111-111111111111", organizationId: "22222222-2222-4222-8222-222222222222",
  actorId: "33333333-3333-4333-8333-333333333333", conversationId: "11111111-1111-4111-8111-111111111111", parentRunId: null,
  draftRevision: 0, turn: 1, configurationHash: "a".repeat(64), accessRevision: "access-v1", inputHash: "b".repeat(64) }
const scope = { runId: identity.runId, organizationId: identity.organizationId, actorId: identity.actorId }
const reserve: ManagedChatReserveInput = { ...identity, conversation: { prompt: "A synthetic question", canvasId: null, targetRevision: 0 }, generationEnabled: true, maximumProviderExposureMicrodollars: 100,
  boundEvidence: "synthetic-finite-bound-for-test-only", maxCredits: 10, memberBillingEnabled: false,
  tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0,
    outputMicrodollarsPerMillion: 2, microdollarsPerCredit: 10 } }
const unknown = { state: "unknown", runId: identity.runId, reason: "accounting_unavailable" }
const existing = { state: "existing", runId: identity.runId, dispatch: false }
const result: ManagedChatResultInput = { ...identity, outcome: "succeeded", replyKind: "clarify", replyText: "What is your goal?",
  usage: null, observationSequence: 1, providerSessionId: "saved-session", rootTurnId: "root" }
beforeEach(() => rpc.mockReset())

describe("production managed chat admission stays strict and default OFF", () => {
  it.each([undefined, false])("denies disabled configuration %s before any RPC", async generationEnabled => {
    expect(await reserveManagedChatTurn({ ...reserve, generationEnabled })).toEqual({ state: "denied", runId: identity.runId, reason: "ai_disabled" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each([null, 0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("never substitutes an estimate for provider bound %s", async maximumProviderExposureMicrodollars => {
    expect(await reserveManagedChatTurn({ ...reserve, maximumProviderExposureMicrodollars })).toEqual({ state: "denied", runId: identity.runId, reason: "provider_exposure_unbounded" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it("requires bound evidence and cannot activate member billing", async () => {
    expect((await reserveManagedChatTurn({ ...reserve, boundEvidence: null })).state).toBe("denied")
    expect((await reserveManagedChatTurn({ ...reserve, memberBillingEnabled: true } as unknown as ManagedChatReserveInput)).state).toBe("denied")
    expect(rpc).not.toHaveBeenCalled()
  })
  it("passes verified conversation input atomically and rejects oversized prompts", async () => {
    expect(await reserveManagedChatTurn({ ...reserve, conversation: { ...reserve.conversation, prompt: "x".repeat(2001) } })).toEqual(unknown)
    expect(rpc).not.toHaveBeenCalled()
  })
  it("uses P01's single transaction and never dispatches a reservation or duplicate", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "reserved", runId: identity.runId, created: true, dispatch: false }, error: null })
    expect(await reserveManagedChatTurn(reserve)).toMatchObject({ state: "reserved", dispatch: false })
    expect(rpc).toHaveBeenCalledWith("manage_workspace_ai_conversation", expect.objectContaining({ p_action: "reserve", p_id: identity.runId,
      p_org_id: identity.organizationId, p_actor_id: identity.actorId, p_payload: expect.objectContaining({ draftRevision: 0, memberBillingEnabled: false }) }))
    rpc.mockResolvedValueOnce({ data: existing, error: null }); expect(await reserveManagedChatTurn(reserve)).toEqual(existing)
  })
  it.each([
    { code: "P0001", message: "AI provider exposure is unknown", reason: "provider_exposure_unknown" },
    { code: "P0001", message: "Managed chat provider exposure is unbounded", reason: "provider_exposure_unbounded" },
    { code: "P0001", message: "Not enough AI credits", reason: "credits_unavailable" },
  ])("maps only explicit rolled-back admission denial $reason", async ({ reason, ...error }) => {
    rpc.mockResolvedValueOnce({ data: null, error }); expect(await reserveManagedChatTurn(reserve)).toEqual({ state: "denied", runId: identity.runId, reason })
  })
  it.each([{ code: "42501", message: "Access denied" }, { code: "08006", message: "Connection lost" },
    { code: "P0001", message: "Unknown SQL failure" }])("preserves UUID after uncertain failure %j", async error => {
    rpc.mockResolvedValueOnce({ data: null, error }); expect(await reserveManagedChatTurn(reserve)).toEqual(unknown); expect(rpc).toHaveBeenCalledTimes(1)
  })
})
describe("managed chat claims, correlation and stop", () => {
  const claim = { ...identity, kind: "start" as const, providerSessionId: null }
  it("permits SDK dispatch only after an exact committed claim", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "claimed", runId: identity.runId, dispatch: true }, error: null })
    expect(await claimManagedChatTurn(claim)).toMatchObject({ state: "claimed", dispatch: true })
    rpc.mockResolvedValueOnce({ data: existing, error: null }); expect(await claimManagedChatTurn(claim)).toEqual(existing)
    rpc.mockRejectedValueOnce(new Error("Lost claim response")); expect(await claimManagedChatTurn(claim)).toEqual(unknown)
    expect(rpc).toHaveBeenCalledTimes(3)
  })
  it.each([{ state: "claimed", runId: identity.runId, dispatch: false }, { state: "existing", runId: identity.runId, dispatch: true },
    { state: "claimed", runId: identity.organizationId, dispatch: true }])("fails closed on malformed/conflicting claim %j", async data => {
    rpc.mockResolvedValueOnce({ data, error: null }); expect(await claimManagedChatTurn(claim)).toEqual(unknown)
  })
  it("requires exact session identity for continuation and excludes synthetic modes", async () => {
    expect(await claimManagedChatTurn({ ...claim, kind: "continue" })).toEqual(unknown)
    expect(await claimManagedChatTurn({ ...claim, mode: "synthetic_one_test_exception" } as typeof claim)).toEqual(unknown)
    expect(rpc).not.toHaveBeenCalled()
  })
  it("records uncertain transmission without guessing a session or rerunning", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "recorded", runId: identity.runId }, error: null })
    expect(await correlateManagedChatTurn({ ...identity, providerSessionId: null, rootTurnId: null, providerRequestId: null, transport: "unknown" })).toMatchObject({ state: "recorded" })
    expect(rpc.mock.calls[0][1].p_action).toBe("bind"); expect(rpc).toHaveBeenCalledTimes(1)
  })
  it("uses separate stop authority and never redispatches duplicate stop", async () => {
    const stop = { ...scope, operationId: "44444444-4444-4444-8444-444444444444" }
    rpc.mockResolvedValueOnce({ data: { state: "claimed", runId: identity.runId, dispatch: true, providerSessionId: "saved-session" }, error: null })
    expect(await cancelManagedChatTurn(stop)).toMatchObject({ state: "claimed", providerSessionId: "saved-session" })
    rpc.mockResolvedValueOnce({ data: existing, error: null }); expect(await cancelManagedChatTurn(stop)).toEqual(existing)
    expect(rpc.mock.calls[0][1].p_action).toBe("cancel")
  })
})
describe("member outcome remains separate from unresolved provider expense", () => {
  it.each([null, { inputTokens: 10, cachedInputTokens: null, outputTokens: null }, { inputTokens: 2, cachedInputTokens: 0, outputTokens: 1 }])(
    "passes nullable/revised usage verbatim with ordered receipts %j", async usage => {
      rpc.mockResolvedValueOnce({ data: { state: "recorded", runId: identity.runId, memberBilling: "disabled", providerCostState: "unconfirmed" }, error: null })
      expect(await recordManagedChatResult({ ...result, usage })).toMatchObject({ memberBilling: "disabled", providerCostState: "unconfirmed" })
      expect(rpc.mock.calls[0][1].p_payload).toMatchObject({ usage, replyText: result.replyText, replyKind: "clarify", observationSequence: 1 })
    })
  it.each(["failed", "canceled"] as const)("records %s with no billable reply", async outcome => {
    rpc.mockResolvedValueOnce({ data: { state: "recorded", runId: identity.runId, memberBilling: "zero", providerCostState: "unconfirmed" }, error: null })
    expect(await recordManagedChatResult({ ...result, outcome, replyKind: null, replyText: null })).toMatchObject({ memberBilling: "zero" })
  })
  it("rejects oversized replies without truncation or split publication", async () => {
    expect(await recordManagedChatResult({ ...result, replyText: "x".repeat(1501) })).toEqual(unknown)
    expect(await recordManagedChatResult({ ...result, outcome: "failed" })).toEqual(unknown)
    expect(rpc).not.toHaveBeenCalled()
  })
  it("does not accept a terminal result as provider reconciliation", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "recorded", runId: identity.runId, memberBilling: "disabled", providerCostState: "measured" }, error: null })
    expect(await recordManagedChatResult(result)).toEqual(unknown)
  })
  it("reads unknown expense without converting null into zero", async () => {
    const data = { state: "known", runId: identity.runId, memberBilling: "pending_usage", memberChargedCredits: null,
      providerCostState: "unconfirmed", maximumProviderExposureMicrodollars: null, observedHighWaterMicrodollars: 22387, estimatedMicrodollars: null }
    rpc.mockResolvedValueOnce({ data, error: null }); expect(await readManagedChatFinancialState(scope)).toEqual(data)
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_action: "usage", p_payload: { readOnly: true } })
  })
})


describe("reusable internal staging policy is authoritative, scoped and default OFF", () => {
  const binding = { policyId: "44444444-4444-4444-8444-444444444444", environment: "staging" as const, providerProjectId: "proj_staging_fixture" }
  const staged = { ...reserve, staging: binding, maxCredits: 0, maximumProviderExposureMicrodollars: null, boundEvidence: null,
    tariff: { ...reserve.tariff, model: "gpt-6.1-sol" } }
  const nativeContext = (): NonNullable<ManagedChatReserveInput["nativeContext"]> => ({
    profileHash: staged.configurationHash, sourceId: "document:synthetic", sourceVersion: "c".repeat(64),
    snapshotVersion: "d".repeat(64), disclosureHash: "e".repeat(64),
    dependencies: { version: 1, contextFingerprint: "f".repeat(64),
      records: [{ id: "document:synthetic", kind: "document", fingerprint: "1".repeat(64) }] },
    sources: [{ id: "document:synthetic", kind: "workspace", title: "Synthetic document", href: "/workspace/document/synthetic", revision: null,
      checkedAt: "2026-11-16T00:00:00.000Z", evidence: { version: 1, coverage: "complete", scope: "record",
        checkedAt: "2026-11-16T00:00:00.000Z", readAt: "2026-11-16T00:00:00.000Z", characters: 10,
        textCoverage: { availableCharacters: 10, totalCharacters: 10, ranges: [{ start: 0, end: 10 }], complete: true },
        location: { kind: "reader_text", start: 0, end: 10 } } }],
  })
  const readinessInput = { ...binding, organizationId: identity.organizationId, actorId: identity.actorId }
  const ready = () => ({ state: "ready", binding, expiresAt: new Date(Date.now() + 60_000).toISOString(), allowanceMicrodollars: 1_000_000,
    submissionsUsed: 2, remainingSubmissions: 18, activeNewTurns: 0, memberMaxCredits: 0, maximumProviderExposureMicrodollars: null,
    providerExpenseState: "unknown", dispatch: false })
  it("never enables staging through an absent generation flag or false finite quote", async () => {
    expect(await reserveManagedChatTurn({ ...staged, generationEnabled: false })).toMatchObject({ state: "denied", reason: "ai_disabled" })
    expect(await reserveManagedChatTurn({ ...staged, maximumProviderExposureMicrodollars: 100 })).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it("delegates the zero-member unknown-expense reservation to the same atomic production transaction", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "reserved", runId: identity.runId, created: true, dispatch: false }, error: null })
    expect(await reserveManagedChatTurn(staged)).toMatchObject({ state: "reserved", dispatch: false })
    expect(rpc.mock.calls[0][0]).toBe("manage_workspace_ai_conversation")
    expect(rpc.mock.calls[0][1].p_payload).toMatchObject({ staging: binding, maxCredits: 0, maximumProviderExposureMicrodollars: null, boundEvidence: null })
  })
  it.each([
    { staging: { ...binding, environment: "production" } }, { staging: { ...binding, providerProjectId: "unverified" } },
    { maxCredits: 1 }, { boundEvidence: "token estimate" }, { tariff: { ...reserve.tariff, model: "another-model" } },
  ])("rejects altered binding/model/member authorization %j", async patch => {
    expect(await reserveManagedChatTurn({ ...staged, ...patch } as typeof staged)).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each(["staging_disabled", "staging_not_authorized", "staging_expired", "staging_quota_exhausted", "staging_capacity_busy", "staging_allowance_unapproved", "staging_allowance_observed_exhausted"])(
    "preserves authoritative staging denial %s without fallback", async reason => {
      rpc.mockResolvedValueOnce({ data: { state: "denied", runId: identity.runId, reason }, error: null })
      expect(await reserveManagedChatTurn(staged)).toEqual({ state: "denied", runId: identity.runId, reason })
      expect(rpc).toHaveBeenCalledTimes(1)
    })
  it("reads quota readiness with no dispatch authority and explicitly unknown provider expense", async () => {
    const data = ready(); rpc.mockResolvedValueOnce({ data, error: null })
    expect(await readManagedChatStagingPolicy(readinessInput)).toEqual(data)
    expect(rpc).toHaveBeenCalledWith("read_workspace_ai_staging_managed_policy", { p_org_id: identity.organizationId, p_actor_id: identity.actorId,
      p_policy_id: binding.policyId, p_environment: "staging", p_provider_project_id: binding.providerProjectId })
  })
  it("accepts a standing localhost profile only for its workspace owner and without trial limits", async () => {
    const personal = { state: "ready", binding, personalProfileHash: "e".repeat(64), activeNewTurns: 0, memberMaxCredits: 0,
      maximumProviderExposureMicrodollars: null, providerExpenseState: "unknown", dispatch: false }
    const owner = { ...readinessInput, actorId: readinessInput.organizationId }
    rpc.mockResolvedValue({ data: personal, error: null })
    expect(await readManagedChatStagingPolicy(owner)).toEqual(personal)
    expect(await readManagedChatStagingPolicy(readinessInput)).toMatchObject({ state: "unknown" })
    for (const change of [{ remainingSubmissions: 20 }, { activeNewTurns: 1 }, { personalProfileHash: "invalid" }, { nativeContextProfileHash: "f".repeat(64) }]) {
      rpc.mockResolvedValueOnce({ data: { ...personal, ...change }, error: null })
      expect(await readManagedChatStagingPolicy(owner)).toMatchObject({ state: "unknown" })
    }
  })
  it.each([{ remainingSubmissions: 20 }, { activeNewTurns: 1 }, { maximumProviderExposureMicrodollars: 0 }, { dispatch: true },
    { expiresAt: "2000-01-01T00:00:00Z" }, { allowanceMicrodollars: null }, { binding: { ...binding, providerProjectId: "proj_other" } }])(
    "fails closed on inconsistent or stale readiness %j", async patch => {
      rpc.mockResolvedValueOnce({ data: { ...ready(), ...patch }, error: null })
      expect(await readManagedChatStagingPolicy(readinessInput)).toMatchObject({ state: "unknown", policyId: binding.policyId, dispatch: false })
    })
  it("forwards only an exact question profile outside the unchanged staging binding", async () => {
    const data = { state: "reserved", runId: identity.runId, created: true, dispatch: false }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await reserveManagedChatTurn({ ...staged, questionProfileHash: staged.configurationHash })).toEqual(data)
    expect(rpc.mock.calls[0][1].p_payload).toMatchObject({ questionProfileHash: staged.configurationHash, staging: binding })
    expect(rpc.mock.calls[0][1].p_payload.staging).not.toHaveProperty("questionProfileHash")
  })
  it("treats null question profile as plain metadata without enabling questions", async () => {
    const data = { state: "reserved", runId: identity.runId, created: true, dispatch: false }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await reserveManagedChatTurn({ ...staged, questionProfileHash: null })).toEqual(data)
    expect(rpc.mock.calls[0][1].p_payload.questionProfileHash).toBeNull()
  })
  it("rejects mismatched or unscoped question profile before any reservation", async () => {
    expect(await reserveManagedChatTurn({ ...staged, questionProfileHash: "d".repeat(64) })).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
    expect(await reserveManagedChatTurn({ ...reserve, questionProfileHash: reserve.configurationHash })).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each([undefined, null, "d".repeat(64)])("reads optional question profile metadata without granting dispatch %s", async questionProfileHash => {
    const data = { ...ready(), ...(questionProfileHash === undefined ? {} : { questionProfileHash }) }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await readManagedChatStagingPolicy(readinessInput)).toEqual(data)
    expect(data.dispatch).toBe(false)
  })
  it.each([undefined, null, "e".repeat(64)])("reads native profile readiness metadata without granting dispatch %s", async nativeContextProfileHash => {
    const data = { ...ready(), ...(nativeContextProfileHash === undefined ? {} : { nativeContextProfileHash }) }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await readManagedChatStagingPolicy(readinessInput)).toEqual(data)
    expect(data.dispatch).toBe(false)
  })
  it("never infers native profile readiness from question approval", async () => {
    const data = { ...ready(), questionProfileHash: "e".repeat(64) }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await readManagedChatStagingPolicy(readinessInput)).not.toHaveProperty("nativeContextProfileHash")
  })
  it("keeps native profile readiness unknown for a malformed hash", async () => {
    rpc.mockResolvedValueOnce({ data: { ...ready(), nativeContextProfileHash: "unapproved" }, error: null })
    expect(await readManagedChatStagingPolicy(readinessInput)).toMatchObject({ state: "unknown", reason: "accounting_unavailable", dispatch: false })
  })
  it("keeps an exhausted or missing policy closed without manufacturing allowance", async () => {
    const data = { state: "denied", policyId: binding.policyId, reason: "staging_allowance_unapproved", dispatch: false }
    rpc.mockResolvedValueOnce({ data, error: null }); expect(await readManagedChatStagingPolicy(readinessInput)).toEqual(data)
    rpc.mockRejectedValueOnce(new Error("Unavailable")); expect(await readManagedChatStagingPolicy(readinessInput)).toMatchObject({ state: "unknown", dispatch: false })
  })
  it.each(["complete", "excerpt"] as const)("forwards one native context %s snapshot through the existing reservation", async coverage => {
    const context = nativeContext()
    if (coverage === "excerpt") {
      context.sources[0].evidence.coverage = "excerpt"
      context.sources[0].evidence.textCoverage = { availableCharacters: 20, totalCharacters: 30, ranges: [{ start: 0, end: 10 }], complete: false }
    }
    const data = { state: "reserved", runId: identity.runId, created: true, dispatch: false }
    rpc.mockResolvedValueOnce({ data, error: null })
    expect(await reserveManagedChatTurn({ ...staged, nativeContext: context })).toEqual(data)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][0]).toBe("manage_workspace_ai_conversation")
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_action: "reserve", p_id: identity.runId,
      p_payload: { nativeContext: context, staging: binding, maxCredits: 0, maximumProviderExposureMicrodollars: null } })
    expect(rpc.mock.calls[0][1].p_payload.staging).not.toHaveProperty("nativeContext")
  })
  it("rejects a native context outside staging before any reservation", async () => {
    expect(await reserveManagedChatTurn({ ...reserve, nativeContext: nativeContext() })).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each(["null", "profile", "source", "extra source", "raw text", "range", "coverage", "timestamp", "limit"])(
    "rejects native context %s corruption before any reservation", async corruption => {
      const context = nativeContext()
      let candidate: unknown = context
      if (corruption === "null") candidate = null
      if (corruption === "profile") context.profileHash = "0".repeat(64)
      if (corruption === "source") context.dependencies.records[0].id = "document:other"
      if (corruption === "extra source") candidate = { ...context, sources: [...context.sources, context.sources[0]] }
      if (corruption === "raw text") candidate = { ...context, text: "Private bytes must not enter accounting" }
      if (corruption === "range") context.sources[0].evidence.textCoverage.ranges[0].end = 9
      if (corruption === "coverage") context.sources[0].evidence.coverage = "excerpt"
      if (corruption === "timestamp") context.sources[0].checkedAt = "2026-11-16T00:00:01.000Z"
      if (corruption === "limit") context.sources[0].evidence.location.end = 6001
      expect(await reserveManagedChatTurn({ ...staged, nativeContext: candidate } as ManagedChatReserveInput)).toMatchObject({ state: "denied", reason: "staging_not_authorized" })
      expect(rpc).not.toHaveBeenCalled()
    })
  it("preserves native context disclosure denial from the authoritative transaction", async () => {
    rpc.mockResolvedValueOnce({ data: { state: "denied", runId: identity.runId, reason: "staging_not_authorized" }, error: null })
    expect(await reserveManagedChatTurn({ ...staged, nativeContext: nativeContext() })).toEqual({ state: "denied", runId: identity.runId, reason: "staging_not_authorized" })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
