import { beforeEach, describe, expect, it, vi } from "vitest"
import { createManagedConversationPort, loadManagedConversationStopPort } from "@/features/workspace-ai/server/managed-conversation"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ResearchRequest } from "@/features/workspace-ai/research-types"
import type { ManagedConversationConfiguration } from "@/features/workspace-ai/managed-conversation-types"

const f = vi.hoisted(() => ({ rpc: vi.fn(), canvas: vi.fn(), reserve: vi.fn(), claim: vi.fn(), bind: vi.fn(), result: vi.fn(), cancel: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: f.rpc }) }))
vi.mock("@/features/workspace-ai/server/research-canvas-access", () => ({ assertResearchCanvasAccess: f.canvas }))
vi.mock("@/features/ai-credits/accounting", () => ({ reserveManagedChatTurn: f.reserve, claimManagedChatTurn: f.claim,
  correlateManagedChatTurn: f.bind, recordManagedChatResult: f.result, cancelManagedChatTurn: f.cancel }))

const runId = "11111111-1111-4111-8111-111111111111", organizationId = "22222222-2222-4222-8222-222222222222"
const actorId = "33333333-3333-4333-8333-333333333333", parentId = "44444444-4444-4444-8444-444444444444"
const target = { mode: "new_objective" as const, organizationId, canvasId: null, revision: 0 }
const context = { user: { id: actorId }, target, canvasId: null } as ResearchContext
const request: ResearchRequest = { id: runId, target, prompt: "A plain question", tariffVersion: "fixture", maximumCredits: 10, skill: "research" }
const configuration: ManagedConversationConfiguration = { configurationHash: "a".repeat(64), generationEnabled: false,
  maximumProviderExposureMicrodollars: null, boundEvidence: null, maxCredits: 10, memberBillingEnabled: false,
  tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 2, microdollarsPerCredit: 10 } }
const unknown = { state: "unknown", runId, reason: "accounting_unavailable" }
const success = { outcome: "succeeded" as const, replyKind: "answer" as const, summary: "A bounded answer", usage: null,
  observationSequence: 1, providerSessionId: "session", rootTurnId: "root" }
const make = (change: Partial<ResearchRequest> = {}) => createManagedConversationPort({ context, request: { ...request, ...change }, configurationHash: configuration.configurationHash })
const current = (identity: Awaited<ReturnType<typeof make>>["identity"]) => ({ state: "authorized", identity, canvasId: null,
  providerSessionId: null, rootTurnId: null, previousRootTurnId: null, knownRootTurnIds: [] })
const response = (data: unknown) => ({ data, error: null })
const snapshot = () => ({ version: 1, id: runId, status: "succeeded", credits: 0, resultRevision: 1, applicability: "read_only",
  result: { responseKind: "answer", title: "Answer", summary: success.summary, items: [], questions: [], decisions: [], removeReferences: [], sources: [], target, runId } })
beforeEach(() => { Object.values(f).forEach(fn => fn.mockReset()); f.canvas.mockResolvedValue(undefined) })

describe("server-owned managed conversation authority", () => {
  it("derives private identity and prompt hash from verified context", async () => {
    const port = await make(), repeated = await make(), changed = await make({ prompt: "A different question" })
    expect(port.identity).toMatchObject({ runId, organizationId, actorId, conversationId: runId, parentRunId: null, turn: 1, draftRevision: 0 })
    expect(repeated.identity.inputHash).toBe(port.identity.inputHash)
    expect(changed.identity.inputHash).not.toBe(port.identity.inputHash)
    expect(f.rpc).not.toHaveBeenCalled()
    await port.reserve(configuration)
    expect(f.reserve).toHaveBeenCalledWith({ ...port.identity, ...configuration, conversation: { prompt: request.prompt, canvasId: null, targetRevision: 0 } })
  })
  it("never accepts client runtime or actor overrides", async () => {
    await expect(make({ runtime: "managed_chat" } as Partial<ResearchRequest>)).rejects.toThrow()
    await expect(createManagedConversationPort({ context: { ...context, canvasId: parentId }, request, configurationHash: configuration.configurationHash })).rejects.toThrow()
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("rejects pricing/configuration mismatches before admission", async () => {
    const port = await make()
    expect(await port.reserve({ ...configuration, configurationHash: "b".repeat(64) })).toEqual(unknown)
    expect(await port.reserve({ ...configuration, maxCredits: 11 })).toEqual(unknown)
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("pins a follow-up to a durable managed parent rather than browser history", async () => {
    const root = await make()
    f.rpc.mockResolvedValueOnce(response({ ...current({ ...root.identity, runId: parentId, conversationId: parentId }), status: "succeeded", targetRevision: 0 }))
    const next = await make({ parentRunId: parentId })
    expect(next.identity).toMatchObject({ conversationId: parentId, parentRunId: parentId, turn: 2 })
    expect(f.rpc.mock.calls[0][1]).toMatchObject({ p_action: "parent", p_id: parentId, p_actor_id: actorId })
  })
  it("rejects a running, legacy or changed parent", async () => {
    f.rpc.mockResolvedValue(response({ state: "not_managed" }))
    await expect(make({ parentRunId: parentId })).rejects.toThrow()
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("rechecks canvas authorization before every disclosure", async () => {
    const port = await make(); f.rpc.mockResolvedValue(response(current(port.identity)))
    expect((await port.readAuthority()).state).toBe("authorized")
    f.canvas.mockRejectedValueOnce(new Error("Revoked"))
    expect(await port.readAuthority()).toMatchObject({ state: "unavailable", runId, reason: "access_denied" })
    expect(f.rpc).toHaveBeenCalledTimes(1)
  })
  it.each(["actorId", "inputHash", "configurationHash", "conversationId"])("rejects changed stored %s", async field => {
    const port = await make()
    f.rpc.mockResolvedValue(response(current({ ...port.identity, [field]: field.endsWith("Hash") ? "b".repeat(64) : parentId })))
    expect((await port.readAuthority()).state).toBe("unavailable")
  })
})

describe("atomic managed reply publication", () => {
  it("returns terminal UI state only after the accounting/publication receipt", async () => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))).mockResolvedValueOnce(response(snapshot()))
    f.result.mockResolvedValueOnce({ state: "recorded", runId, memberBilling: "disabled", providerCostState: "unconfirmed" })
    expect(await port.complete(success)).toMatchObject({ state: "recorded", runId, snapshot: { resultRevision: 1, result: { summary: success.summary } } })
    expect(f.result).toHaveBeenCalledWith({ ...port.identity, outcome: success.outcome, replyKind: success.replyKind, replyText: success.summary,
      usage: null, observationSequence: 1, providerSessionId: "session", rootTurnId: "root" })
    expect(f.rpc.mock.calls[1][1].p_action).toBe("snapshot")
  })
  it.each([unknown, { state: "existing", runId, dispatch: false }])("does not fabricate a terminal snapshot for %j", async receipt => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))); f.result.mockResolvedValueOnce(receipt)
    expect(await port.complete(success)).toEqual(receipt)
    expect(f.rpc).toHaveBeenCalledTimes(1)
  })
  it("does not truncate oversized answers or publish after revocation", async () => {
    const port = await make(); f.rpc.mockResolvedValue(response(current(port.identity)))
    expect(await port.complete({ ...success, summary: "x".repeat(1501) })).toEqual(unknown)
    f.canvas.mockRejectedValueOnce(new Error("Revoked"))
    expect(await port.complete(success)).toEqual(unknown)
    expect(f.result).not.toHaveBeenCalled()
  })
  it("retains the application UUID if durable snapshot readback is unavailable", async () => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))).mockRejectedValueOnce(new Error("Lost readback"))
    f.result.mockResolvedValueOnce({ state: "recorded", runId, memberBilling: "disabled", providerCostState: "unconfirmed" })
    expect(await port.complete(success)).toEqual(unknown)
    expect(f.result).toHaveBeenCalledTimes(1)
    expect(f.claim).not.toHaveBeenCalled()
  })
})

describe("ownership-only managed stop after reload", () => {
  const scope = { runId, organizationId, actorId }
  it("uses no prompt/history/canvas authorization for a managed expense stop", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "managed", runId }))
    const stop = await loadManagedConversationStopPort(scope)
    expect(stop.state).toBe("managed"); expect(f.canvas).not.toHaveBeenCalled()
    if (stop.state !== "managed") throw new Error("Fixture not managed")
    f.cancel.mockResolvedValueOnce({ state: "claimed", runId, dispatch: true, providerSessionId: "session" })
    await stop.cancel({ operationId: parentId })
    expect(f.cancel).toHaveBeenCalledWith({ ...scope, operationId: parentId })
    f.rpc.mockResolvedValueOnce(response({ state: "recorded", runId }))
    expect(await stop.bindStopReceipt({ operationId: parentId, providerSessionId: "session", providerRequestId: "req_stop", transport: "accepted" })).toEqual({ state: "recorded", runId })
    expect(f.rpc.mock.calls[1][1].p_action).toBe("bind_stop")
  })
  it("allows legacy fallback only for an explicit not_managed receipt", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "not_managed" }))
    expect(await loadManagedConversationStopPort(scope)).toEqual({ state: "not_managed" })
    f.rpc.mockRejectedValueOnce(new Error("Actor denied"))
    expect(await loadManagedConversationStopPort(scope)).toEqual(unknown)
  })
  it("rejects a stop classification for a different application run", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "managed", runId: parentId }))
    expect(await loadManagedConversationStopPort(scope)).toEqual(unknown)
    expect(f.cancel).not.toHaveBeenCalled()
  })
})
