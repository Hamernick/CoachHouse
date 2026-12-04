import "server-only"
import OpenAI from "openai"
import type { ManagedNormalChatStopInput, ManagedNormalChatStopResult } from "../managed-types"
import type { ManagedChatStopRecoveryPort } from "../managed-conversation-types"

export const safeRequestId = (value: unknown) => typeof value === "string" && value.length <= 200
  && /^(?:req_[A-Za-z0-9_-]+|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(value) ? value : null

export function normalChatUsage(value: unknown) {
  if (!value || typeof value !== "object") return null
  const token = (input: unknown) => typeof input === "number" && Number.isSafeInteger(input) && input >= 0 ? input : null
  const inputTokens = token("input_tokens" in value ? value.input_tokens : null)
  const outputTokens = token("output_tokens" in value ? value.output_tokens : null)
  const details = "input_tokens_details" in value ? value.input_tokens_details : null
  const cachedInputTokens = token(details && typeof details === "object" && "cached_tokens" in details ? details.cached_tokens : null)
  if (inputTokens !== null && cachedInputTokens !== null && cachedInputTokens > inputTokens) return null
  return { inputTokens, outputTokens, cachedInputTokens }
}

/** Ownership-only cancellation after reload/disconnect; no prompt or source read.
 * An existing/unknown claim never permits a second provider stop submission. */
export type ManagedExplicitStopInput = ManagedNormalChatStopInput & { loadRecoveryClient?: (providerProjectId: string) => Promise<OpenAI> }

export async function reconcileRecordedStop(input: ManagedExplicitStopInput, recovery: ManagedChatStopRecoveryPort,
  deployment: { stagingProject: string; configurationHash(project: string): string },
  claim?: Awaited<ReturnType<ManagedNormalChatStopInput["port"]["cancel"]>>): Promise<ManagedNormalChatStopResult> {
  const { port } = input, runId = port.runId, unknown = { state: "unknown" as const, runId }
  const saved = await recovery.read()
  if (saved.runId !== runId || saved.state === "unknown" || saved.state === "not_requested") return unknown
  if (saved.state === "settled") return { state: "existing", runId }
  const commercial = saved.state === "commercial_pending"
  const project = commercial ? input.providerProjectId : saved.providerProjectId
  if (!project || (commercial ? !/^proj_[A-Za-z0-9_-]{1,190}$/.test(project) || deployment.configurationHash(project) !== saved.configurationHash
    : project !== deployment.stagingProject)) return unknown
  if (!Number.isFinite(Date.parse(saved.stopRequestedAt)) || !saved.providerSessionId.trim() || !saved.rootTurnId.trim()
    || (claim?.state === "claimed" && (!claim.dispatch || claim.providerSessionId !== saved.providerSessionId))) return unknown
  const client = await (input.loadRecoveryClient ? input.loadRecoveryClient(project) : input.loadClient())
  if (client.project !== project || client.baseURL !== "https://api.openai.com/v1") return unknown
  // An existing/unbound stop claim authorizes no repeat cancellation or input.
  if (claim?.state === "claimed") {
    let requestId: string | null = null
    try {
      const sent = await client.beta.agents.sessions.events.create(saved.providerSessionId, { "Idempotency-Key": input.operationId,
        events: [{ type: "agent.session.input.cancel" }] }, { maxRetries: 0, timeout: 15000 }).withResponse()
      requestId = safeRequestId(sent.request_id)
      if (sent.response.status !== 202) throw new Error("Managed stop acceptance unconfirmed")
      const receipt = await port.bindStopReceipt({ operationId: input.operationId, providerSessionId: saved.providerSessionId,
        providerRequestId: requestId, transport: "accepted" })
      if (receipt.runId !== runId || receipt.state !== "recorded") throw new Error("Managed stop receipt unknown")
    } catch (error) {
      requestId ??= safeRequestId(error instanceof OpenAI.APIError ? error.requestID : null)
      try { await port.bindStopReceipt({ operationId: input.operationId, providerSessionId: saved.providerSessionId,
        providerRequestId: requestId, transport: "unknown" }) } catch { /* Terminal metadata may still resolve this Stop. */ }
    }
  }
  // Metadata for the original root only. A passive read never sends a cancellation.
  const observed = await client.beta.agents.sessions.turns.retrieve(saved.rootTurnId, { session_id: saved.providerSessionId },
    { maxRetries: 0, timeout: 15000 }).withResponse()
  const turn = observed.data
  if (turn.id !== saved.rootTurnId || turn.session_id !== saved.providerSessionId || turn.subagent_id !== null || turn.object !== "agent.session.turn"
    || !["completed", "failed", "cancelled"].includes(turn.status)
    || (turn.completed_at !== null && (!Number.isSafeInteger(turn.completed_at) || turn.completed_at < 0))) return unknown
  const settled = await recovery.finalize({ ...(commercial ? { commercialConfigurationHash: saved.configurationHash, ...(saved.usageCheckId ? { usageCheckId: saved.usageCheckId } : {}) } : {}),
    providerProjectId: project, providerSessionId: saved.providerSessionId, rootTurnId: saved.rootTurnId,
    providerStatus: turn.status as "completed" | "failed" | "cancelled", providerRequestId: safeRequestId(observed.request_id), observedAt: new Date().toISOString(),
    providerCompletedAt: turn.completed_at, usage: normalChatUsage(turn.usage) })
  return settled.runId === runId && settled.state === "settled" ? { state: "existing", runId } : unknown
}
