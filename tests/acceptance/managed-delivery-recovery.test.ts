import { beforeEach, expect, it, vi } from "vitest"
import { managedHistoryDeliveryState } from "@/features/workspace-ai/server/conversation-history"
import { checkManagedChatDelivery } from "@/features/workspace-ai/managed-delivery-recovery-action"

const f = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), deployment: vi.fn(), read: vi.fn(), restore: vi.fn(), quarantine: vi.fn(), observe: vi.fn(), bind: vi.fn(), stop: vi.fn() }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: f.auth }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: f.scope }))
vi.mock("@/features/workspace-ai/server/managed-chat-session", () => ({ managedChatRequestDeployment: f.deployment, loadManagedNormalChatClient: async () => ({}) }))
vi.mock("@/features/workspace-ai/server/managed-session-discovery", () => ({ observeManagedCreate: f.observe }))
vi.mock("@/features/ai-credits/accounting", () => ({ correlateManagedChatTurn: f.bind }))
vi.mock("@/features/workspace-ai/server/managed-chat-recovery", () => ({ recoverOwnedChatStop: f.stop, recoverObservedStagingReply: f.restore }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({
  rpc: f.quarantine,
  from: () => {
    const query = { select: () => query, eq: () => query, maybeSingle: f.read }
    return query
  },
}) }))

const runId = "11111111-1111-4111-8111-111111111111", actorId = "22222222-2222-4222-8222-222222222222"
const organizationId = "33333333-3333-4333-8333-333333333333", hash = "a".repeat(64)
const target = { mode: "new_objective", organizationId, canvasId: null, revision: 0 }
const identity = { runId, actorId, organizationId, conversationId: runId, turn: 1, parentRunId: null, draftRevision: 0, accessRevision: "1", configurationHash: hash, inputHash: hash }
function record(cancel: string | null = null) {
  return { data: { status: "running", settled_at: null, cancel_requested_at: cancel, provider_response_id: null, usage: { managed: {
    accounting: { staging: { environment: "staging", providerProjectId: "project" } }, dispatch: { input: { kind: "start", inputHash: hash } },
    binding: { identity, rootTurnId: null, receipts: { input: { transport: "unknown", providerRequestId: "original_request" } } },
  } } }, error: null }
}
beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({user:{id:actorId}})
  f.deployment.mockResolvedValue({providerProjectId:"project"})
  f.read.mockResolvedValue(record())
  f.observe.mockResolvedValue({sessionId:"session",rootTurnId:"turn",terminal:true})
  f.bind.mockResolvedValue({state:"recorded",runId})
})
it("correlates an exact observed terminal turn without inventing charges, completion, or cancellation", async () => {
  await expect(checkManagedChatDelivery(runId, target)).resolves.toEqual({deliveryState:"terminal_observed"})
  expect(f.bind).toHaveBeenCalledWith({...identity,providerSessionId:"session",rootTurnId:"turn",providerRequestId:"original_request",transport:"accepted"})
  expect(f.stop).not.toHaveBeenCalled()
  expect(f.quarantine).toHaveBeenCalledWith("quarantine_workspace_ai_staging_delivery", {
    p_run_id: runId, p_org_id: organizationId, p_actor_id: actorId, p_provider_project_id: "project",
  })
  expect(f.scope).toHaveBeenCalledTimes(2)
})
it("uses the first claim's durable server marker during a scoped read-only lookup", async () => {
  const held = record()
  const marker = "d".repeat(64)
  Object.assign(held.data.usage.managed.dispatch.input, { createAttemptMarker: marker })
  f.read.mockResolvedValue(held)
  await checkManagedChatDelivery(runId, target)
  expect(f.observe).toHaveBeenCalledWith(expect.objectContaining({ runId, savedCreateAttemptMarker: marker }))
})
it("does not bind an observation if the durable marker changed during the provider read", async () => {
  const first = record(), second = record()
  Object.assign(first.data.usage.managed.dispatch.input, { createAttemptMarker: "a".repeat(64) })
  Object.assign(second.data.usage.managed.dispatch.input, { createAttemptMarker: "b".repeat(64) })
  f.read.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  await expect(checkManagedChatDelivery(runId, target)).resolves.toEqual({ deliveryState: "unconfirmed" })
  expect(f.bind).not.toHaveBeenCalled()
})
it("uses existing terminal-stop reconciliation only for a previously requested stop", async () => {
  f.read.mockResolvedValue(record("2026-12-03T15:00:00Z")); f.stop.mockResolvedValue(true)
  await expect(checkManagedChatDelivery(runId,target)).resolves.toEqual({deliveryState:"settled"})
  expect(f.stop).toHaveBeenCalledTimes(1)
})
it("does not touch ledger or bindings after an empty metadata search", async () => {
  f.observe.mockResolvedValue(null)
  await expect(checkManagedChatDelivery(runId,target)).resolves.toEqual({deliveryState:"unconfirmed"})
  expect(f.bind).not.toHaveBeenCalled(); expect(f.stop).not.toHaveBeenCalled()
})
it("rechecks authorization and the stored project after the provider GET", async () => {
  f.scope.mockResolvedValueOnce({}).mockRejectedValueOnce(Error("membership withdrawn"))
  await expect(checkManagedChatDelivery(runId,target)).resolves.toEqual({deliveryState:"unavailable"})
  expect(f.bind).not.toHaveBeenCalled(); expect(f.stop).not.toHaveBeenCalled()
  const different = record(); different.data.usage.managed.accounting.staging.providerProjectId = "elsewhere"
  f.read.mockResolvedValue(different)
  await expect(checkManagedChatDelivery(runId,target)).resolves.toEqual({deliveryState:"unavailable"})
  expect(f.observe).toHaveBeenCalledTimes(1)
})
it("does not attribute a different root to an interrupted followup", async () => {
  const continued=record(); continued.data.usage.managed.dispatch.input.kind="continue"
  f.read.mockResolvedValue(continued)
  await expect(checkManagedChatDelivery(runId,target)).resolves.toEqual({deliveryState:"unconfirmed"})
  expect(f.observe).not.toHaveBeenCalled(); expect(f.bind).not.toHaveBeenCalled()
})

it("recovers the exact late reply when there was no stop and the saved target revision matches", async () => {
  const current = record()
  Object.assign(current.data, { prompt: "Hello", target: { revision: target.revision } })
  f.read.mockResolvedValue(current)
  f.restore.mockResolvedValue(true)
  await expect(checkManagedChatDelivery(runId, target)).resolves.toEqual({ deliveryState: "settled" })
  expect(f.restore).toHaveBeenCalledWith({user:{id:actorId}}, target, identity, "Hello", {}, "session", "turn")
  expect(f.stop).not.toHaveBeenCalled()
  await checkManagedChatDelivery(runId, { ...target, revision: target.revision + 1 })
  expect(f.restore).toHaveBeenCalledTimes(1)
})
it("refreshes the saved conversation if another reader already settled its turn", async () => {
  f.read.mockResolvedValue({ data: { status: "succeeded", settled_at: "2026-12-03T15:00:00Z" }, error: null })
  await expect(checkManagedChatDelivery(runId, target)).resolves.toEqual({ deliveryState: "settled" })
  expect(f.observe).not.toHaveBeenCalled()
  expect(f.restore).not.toHaveBeenCalled()
})

it("shows a fresh marked create as pending, then enables recovery when its worker expires", () => {
  const saved = record().data
  Object.assign(saved.usage.managed.binding.receipts.input, { providerSessionId: null, rootTurnId: null })
  Object.assign(saved.usage.managed.dispatch.input, { createAttemptMarker: "f".repeat(64) })
  const now = Date.now()
  expect(managedHistoryDeliveryState(saved, new Date(now).toISOString(), false)).toBeUndefined()
  expect(managedHistoryDeliveryState(saved, new Date(now - 121_000).toISOString(), false)).toBe("recoverable")
  expect(managedHistoryDeliveryState(saved, new Date(now).toISOString(), true)).toBe("unconfirmed")
})
