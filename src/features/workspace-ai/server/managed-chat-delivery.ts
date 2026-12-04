import "server-only"
import OpenAI from "openai"
import type { AgentSessionEvent } from "openai/resources/beta/agents/agents"
import type { SessionCreateParamsStreaming } from "openai/resources/beta/agents/sessions/sessions"
import type { ManagedNormalChatInput, ManagedNormalChatResult } from "../managed-types"
import type { ManagedWorksheetEvidence } from "@/lib/workspace/managed-worksheet-evidence"
import type { PublicGrantReceipt } from "@/lib/workspace/managed-public-grants"
import { grantReplyPlaceholder } from "@/lib/workspace/managed-grant-plan"
import { parseUploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"
import { managedTurnAuthority, type ManagedTurnBinding } from "./managed-chat-authority"
import { readSavedChatReply } from "./managed-chat-saved-reply"
import { normalChatUsage, safeRequestId } from "./managed-chat-stop"
import { managedChatStructuredOutputEnabled, normalizeManagedChatReply, requestsGenericEmailTemplate, structuredChatEnvelopeLimit } from "./managed-chat-output"
import { bindManagedBudgetReply } from "./managed-budget-reply"
import { managedWorksheetCompletionText } from "./managed-worksheet-tool"
import { observeManagedCreate } from "./managed-session-discovery"

export const managedProviderId = (value: string) => {
  if (!value.trim() || value.length > 256) throw new Error("Invalid managed identity")
  return value
}

export async function bindManagedEventIdentity(input: ManagedNormalChatInput, event: AgentSessionEvent,
  binding: ManagedTurnBinding, knownRoots: Set<string>) {
  const { port } = input
  if (event.type === "agent.session.created") {
    if (binding.sessionId && event.session.id !== binding.sessionId) throw new Error("Managed session mismatch")
    binding.sessionId = managedProviderId(event.session.id)
    if ((await port.bind({ providerSessionId: binding.sessionId, rootTurnId: binding.rootTurnId, providerRequestId: binding.requestId, transport: "accepted" })).state !== "recorded")
      throw new Error("Managed session receipt unknown")
    if (input.configuration.memberBillingEnabled && event.session.spend_control?.limit !== input.configuration.sessionSpendLimitCents)
      throw new Error("Provider did not confirm the approved session spending limit")
  }
  if (!binding.sessionId || ("session_id" in event && event.session_id !== binding.sessionId) || ("session" in event && event.session.id !== binding.sessionId))
    throw new Error("Managed event session mismatch")
  if ("turn" in event && event.turn.subagent_id === null && !knownRoots.has(event.turn.id) && event.type === "agent.session.turn.created") {
    if (event.turn.session_id !== binding.sessionId || (binding.rootTurnId && binding.rootTurnId !== event.turn.id)) throw new Error("Managed root mismatch")
    binding.rootTurnId = managedProviderId(event.turn.id)
    if ((await port.bind({ providerSessionId: binding.sessionId, rootTurnId: binding.rootTurnId, providerRequestId: binding.requestId, transport: "accepted" })).state !== "recorded")
      throw new Error("Managed root receipt unknown")
  }
}

export class UnacknowledgedStagingCreate extends Error {}

/** The initial staging message may have reached OpenAI even if its stream
 * never announced a session. Preserve the claim for exact recovery. */
export function canHoldInitialCreate(input: ManagedNormalChatInput) {
  return Boolean(input.configuration.staging && !input.configuration.memberBillingEnabled && !input.port.identity.parentRunId &&
    !input.port.nativeContext && !input.questionsEnabled && !input.nativeDisclosure && !input.worksheet &&
    !input.budgetReply && !input.funding && !input.publicGrantPlan)
}

export async function createManagedChatStream(input: ManagedNormalChatInput, client: OpenAI, binding: ManagedTurnBinding,
  createRequest: SessionCreateParamsStreaming, spendLimit: number | null, signal: AbortSignal) {
  const { port } = input, runId = port.identity.runId
  const options = { maxRetries: 0, timeout: 15000, signal }
  return client.beta.agents.sessions.create({ ...createRequest,
    ...(spendLimit !== null ? { spend_control: { limit: spendLimit } } : {}) }, { ...options, headers: { "Idempotency-Key": runId } }).withResponse().catch(async (error: unknown) => {
    if (error instanceof OpenAI.APIConnectionError && !signal.aborted && canHoldInitialCreate(input))
      throw new UnacknowledgedStagingCreate()
    // This catch only sees the initial create response. Stream failures have a different recovery path.
    if (!input.configuration.staging || port.identity.parentRunId !== null || port.identity.turn !== 1
      || !(error instanceof OpenAI.APIError) || error.status !== 400 || error.type !== "invalid_request_error"
      || error.code !== "invalid_json_schema" || !/^req_[A-Za-z0-9_-]{1,190}$/.test(error.requestID ?? "")) throw error
    binding.requestId = safeRequestId(error.requestID)
    const receipt = await port.bind({ providerSessionId: null, rootTurnId: null, providerRequestId: binding.requestId,
      transport: "unknown", createRejection: { httpStatus: 400, code: "invalid_json_schema", providerProjectId: input.providerProjectId } })
    if (receipt.state !== "recorded" || receipt.runId !== runId || receipt.createRejected !== true) throw error
    return null
  })
}

type ReplyState = {
  structuredOutput: boolean; streamLimit: number; canRestore: boolean; read: ReturnType<typeof managedTurnAuthority>
  signal: AbortSignal; finalText: string; terminal?: "completed" | "failed" | "cancelled"; usage: ReturnType<typeof normalChatUsage>
  publish?: (text: string) => Promise<void>; fundingReply?: string; publicFunding?: PublicGrantReceipt
  worksheetReceipt?: { callId: string; evidence: ManagedWorksheetEvidence }
}

export async function finishManagedChatReply(input: ManagedNormalChatInput, client: OpenAI, binding: ManagedTurnBinding,
  state: ReplyState): Promise<ManagedNormalChatResult> {
  const { port } = input, runId = port.identity.runId
  const { structuredOutput, streamLimit, read, signal, worksheetReceipt, fundingReply, publicFunding } = state
  let { finalText, terminal, usage } = state
  const receivedTerminalEvent = Boolean(terminal)
  if (!binding.sessionId && !signal.aborted && canHoldInitialCreate(input)) throw new UnacknowledgedStagingCreate()
  if (!terminal && state.canRestore && binding.sessionId && !binding.rootTurnId) {
    // The transport can drop between session.created and turn.created. A new,
    // privately bound session with exactly one root identifies that first turn.
    await read()
    if (!await port.mayRestoreSavedReply?.()) throw new Error("Saved reply is no longer active")
    const observed = await observeManagedCreate({ client, project: input.providerProjectId, runId,
      savedSessionId: binding.sessionId, savedRootTurnId: null })
    await read()
    if (!observed || !await port.mayRestoreSavedReply?.()) throw new Error("Missing saved root")
    const receipt = await port.bind({ providerSessionId: binding.sessionId, rootTurnId: observed.rootTurnId,
      providerRequestId: binding.requestId, transport: "accepted" })
    if (receipt.state !== "recorded" || receipt.runId !== runId) throw new Error("Saved root receipt unknown")
    binding.rootTurnId = observed.rootTurnId
  }
  if (!terminal && state.canRestore && binding.sessionId && binding.rootTurnId) {
    const saved = await readSavedChatReply(client, binding.sessionId, binding.rootTurnId, streamLimit, signal, async () => {
      await read()
      if (!await port.mayRestoreSavedReply?.()) throw new Error("Saved reply is no longer active")
    })
    terminal = saved.terminal; usage = saved.usage; finalText = saved.text
  }
  if (!binding.sessionId || !binding.rootTurnId || !terminal || signal.aborted) throw new Error("Managed turn outcome unknown")
  const current = await read()
  let canvasPlan
  if (terminal === "completed" && input.bindPlan && structuredOutput && !port.identity.parentRunId && !current.nativeContext) {
    try {
      const envelope = JSON.parse(finalText)
      if (envelope?.result?.kind === "canvas_plan") canvasPlan = input.bindPlan(envelope.result)
    } catch { /* Invalid proposals cannot become executable replies. */ }
  }
  const offerStarter = !port.identity.parentRunId && !current.nativeContext && !port.nativeContext && !input.nativeDisclosure && !input.funding &&
    requestsGenericEmailTemplate(port.prompt)
  let summary = input.worksheet ? (terminal === "completed" && worksheetReceipt ? managedWorksheetCompletionText : null) : input.bindPlan ? (canvasPlan?.summary ?? null) : (terminal === "completed" && input.publicGrantPlan ? grantReplyPlaceholder(input.port.prompt) : terminal === "completed" ? (input.budgetReply ?? fundingReply ??
    await bindManagedBudgetReply(normalizeManagedChatReply(finalText, structuredOutput, offerStarter), input, Boolean(current.nativeContext))) : null)
  // Only the authorized attachment reader can issue a record citation receipt.
  if (!input.budgetReply && summary && parseUploadedCsvBudgetReply(summary)) summary = null
  if (receivedTerminalEvent && summary && !input.worksheet && !input.publicGrantPlan && !fundingReply && !input.budgetReply) await state.publish?.(finalText)
  if (canvasPlan && !state.signal.aborted) input.onActivity?.("Saving your plan…")
  const result = await port.complete(summary ? {
    outcome: "succeeded", replyKind: "answer", summary, ...(worksheetReceipt ? { worksheet: worksheetReceipt } : {}), ...(canvasPlan ? { canvasPlan } : {}), ...(input.publicGrantPlan ? { publicGrantPlan: input.publicGrantPlan.binding } : {}), ...(publicFunding ? { publicFunding } : {}), usage, observationSequence: 1, providerSessionId: binding.sessionId, rootTurnId: binding.rootTurnId,
  } : { outcome: terminal === "cancelled" ? "canceled" : "failed", replyKind: null, summary: null, usage,
    observationSequence: 1, providerSessionId: binding.sessionId, rootTurnId: binding.rootTurnId })
  if (result.runId !== runId || result.state === "unknown") return { state: "unknown", runId, failure: "run_interrupted", reserved: true }
  if (result.state === "existing") return { state: "existing", runId, reserved: true }
  return { state: "recorded", runId, snapshot: result.snapshot }
}

/** Recover through the same result validation and atomic completion as a live
 * turn. Only previously correlated provider data can enter this path. */
export async function restoreBoundManagedReply(input: ManagedNormalChatInput, client: OpenAI, binding: ManagedTurnBinding) {
  if (!binding.sessionId || !binding.rootTurnId || !canHoldInitialCreate(input) || client.project !== input.providerProjectId || client.baseURL !== "https://api.openai.com/v1")
    return false
  const read = managedTurnAuthority(input, binding, () => undefined)
  await read()
  if (!await input.port.mayRestoreSavedReply?.()) return false
  const structuredOutput = managedChatStructuredOutputEnabled()
  const result = await finishManagedChatReply(input, client, binding, { read, signal: AbortSignal.timeout(30_000), canRestore: true,
    structuredOutput, streamLimit: structuredOutput ? structuredChatEnvelopeLimit : 1500, finalText: "", usage: null })
  return result.state === "recorded" || result.state === "existing"
}

