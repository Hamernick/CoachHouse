import { describe, expect, it, vi, beforeEach } from "vitest"
import { reserveManagedChatTurn, claimManagedChatTurn, correlateManagedChatTurn, recordManagedChatResult,
  readManagedChatFinancialState, cancelManagedChatTurn } from "@/features/ai-credits/accounting"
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
