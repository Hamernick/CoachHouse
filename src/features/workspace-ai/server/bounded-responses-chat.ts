import "server-only"

import { randomUUID } from "node:crypto"
import OpenAI from "openai"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { ResearchConversationLink } from "../lib/research-conversation"
import type { ResearchRequest } from "../research-types"
import {
  cancelBoundedResponses,
  createBoundedResponses,
  prepareBoundedResponsesRequest,
  retrieveBoundedResponses,
} from "./bounded-responses-provider"
import type { BoundedMemoryRevisions } from "../lib/personal-memory"
import { readBoundedChatMemory } from "./personal-memory"
import { selectBoundedResponsesProfile } from "./bounded-responses-profiles"
import { assertResearchCanvasAccess } from "./research-canvas-access"
import type { ResearchContext } from "./research-context"

const projectSchema = z.string().regex(/^proj_[A-Za-z0-9_-]{1,128}$/)
const responseIdSchema = z.string().regex(/^resp_[A-Za-z0-9_-]{1,160}$/)
const rpcResult = z.object({
  state: z.enum(["reserved", "claimed", "bound", "pending", "settled", "existing", "stopped", "not_bounded", "denied"]),
  runId: z.uuid(),
  dispatch: z.boolean().optional(),
  reason: z.string().optional(),
  providerProjectId: projectSchema.nullable().optional(),
  providerResponseId: responseIdSchema.nullable().optional(),
})

type BoundedChatScope = { runId: string; organizationId: string; actorId: string }
type BoundedChatAction = "reserve" | "claim" | "bind" | "unknown" | "stop" | "settle"
type ProviderReceipt = Awaited<ReturnType<typeof retrieveBoundedResponses>>

export const boundedResponsesSelected = () => process.env.WORKSPACE_AI_CHAT_BACKEND === "bounded_responses"

export function boundedResponsesDeployment() {
  if (!boundedResponsesSelected() || process.env.WORKSPACE_AI_BOUNDED_RESPONSES_ENABLED !== "1"
    || !process.env.OPENAI_BOUNDED_RESPONSES_WEBHOOK_SECRET?.trim() || !process.env.OPENAI_API_KEY?.trim()) return null
  const mode = process.env.WORKSPACE_AI_BOUNDED_RESPONSES_STRIPE_MODE
  const project = projectSchema.safeParse(process.env.OPENAI_PROJECT_ID)
  if ((mode !== "test" && mode !== "live") || !project.success) return null
  const profile = selectBoundedResponsesProfile(process.env.WORKSPACE_AI_BOUNDED_RESPONSES_PROFILE)
  if (!profile) return null
  const { id, tariff, maxInputTokens, maxOutputTokens, maximumProviderExposureMicrodollars, maxCredits } = profile
  return { id, mode, providerProjectId: project.data, tariff, maxInputTokens, maxOutputTokens, maximumProviderExposureMicrodollars, maxCredits }
}

function loadProvider(providerProjectId: string) {
  const project = projectSchema.parse(providerProjectId)
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey || project !== process.env.OPENAI_PROJECT_ID) throw new Error("Bounded chat provider is unavailable.")
  return new OpenAI({ apiKey, project, organization: null, baseURL: "https://api.openai.com/v1", maxRetries: 0,
    timeout: 15_000, logLevel: "off", fetchOptions: { redirect: "error" } })
}

async function command(action: BoundedChatAction, runId: string, scope: BoundedChatScope | null, payload: unknown): Promise<z.infer<typeof rpcResult>> {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope?.actorId, requestTimeoutMs: 10_000 })
    .rpc("manage_workspace_bounded_chat", {
      p_action: action, p_id: runId, p_org_id: scope?.organizationId ?? null,
      p_actor_id: scope?.actorId ?? null, p_payload: z.json().parse(payload),
    })
  if (error && action === "stop" && (error.code === "PGRST202" || error.code === "42883"))
    return { state: "not_bounded" as const, runId }
  if (error) throw new Error("Bounded chat ledger is unavailable.")
  const result = rpcResult.parse(data)
  if (result.runId !== runId) throw new Error("Bounded chat ledger returned the wrong run.")
  return result
}

export async function startBoundedResponsesChat({
  context, input, conversation, history, historyMemory, signal,
}: {
  context: ResearchContext
  input: ResearchRequest
  conversation: ResearchConversationLink
  history?: readonly { role: "user" | "assistant"; text: string }[]
  historyMemory?: BoundedMemoryRevisions
  signal?: AbortSignal
}): Promise<{ state: "pending" | "existing" | "unknown"; runId: string }
  | { state: "denied"; runId: string; reason: string }> {
  const runId = input.id
  const scope = { runId, organizationId: context.target.organizationId, actorId: context.user.id }
  const profile = boundedResponsesDeployment()
  if (!profile) return { state: "denied", runId, reason: "ai_disabled" }
  if (signal?.aborted) return { state: "denied", runId, reason: "admission_closed" }
  if (input.tariffVersion !== profile.tariff.version || input.maximumCredits !== profile.maxCredits)
    return { state: "denied", runId, reason: "pricing_changed" }
  if (input.target.mode !== "new_objective" || input.target.organizationId !== scope.organizationId
    || input.target.canvasId !== context.canvasId || input.context?.length || input.billingMode
    || input.publicResearch || input.embeddingApproval || (input.parentRunId ?? null) !== conversation.parentId)
    return { state: "denied", runId, reason: "unsupported_scope" }

  let prepared: ReturnType<typeof prepareBoundedResponsesRequest>
  let memory: Awaited<ReturnType<typeof readBoundedChatMemory>>
  try {
    await assertResearchCanvasAccess(context)
    memory = await readBoundedChatMemory(context, scope.organizationId)
    const retainHistory = !historyMemory || (
      (historyMemory.personal === undefined || historyMemory.personal === memory?.revisions.personal)
      && (historyMemory.organization === undefined || historyMemory.organization === memory?.revisions.organization))
    prepared = prepareBoundedResponsesRequest(runId, input.prompt, randomUUID(), retainHistory ? history : [], profile.id, memory?.values)
  } catch {
    return { state: "denied", runId, reason: "admission_closed" }
  }

  const { requestHash, correlationNonce } = prepared
  const original = { requestHash }
  let claimed = false
  try {
    const reserve = await command("reserve", runId, scope, {
      target: { ...input.target, runtime: "bounded_responses_chat", kind: "particle_research", userId: scope.actorId, conversation,
        ...(memory ? { boundedMemoryRevisions: memory.revisions } : {}) },
      prompt: input.prompt, requestHash, correlationNonce, profile,
      ...(historyMemory ? { parentMemoryRevisions: historyMemory } : {}),
    })
    if (reserve.state === "existing") return { state: "existing", runId }
    if (reserve.state === "denied") return { state: "denied", runId, reason: reserve.reason ?? "admission_closed" }
    if (reserve.state !== "reserved") return { state: "unknown", runId }

    // Once claimed, neither a dropped client connection nor a transport error
    // authorizes another model submission. The original receipt can still land.
    const claim = await command("claim", runId, scope, original)
    if (claim.state === "existing") return { state: "existing", runId }
    if (claim.state === "denied") return { state: "unknown", runId }
    if (claim.state !== "claimed" || claim.dispatch !== true) return { state: "unknown", runId }
    claimed = true
    const providerResponseId = await createBoundedResponses(loadProvider(profile.providerProjectId), profile.providerProjectId, prepared)
    const bound = await command("bind", runId, scope, { ...original, providerResponseId })
    return { state: bound.state === "bound" || bound.state === "existing" ? "pending" : "unknown", runId }
  } catch {
    if (claimed) await command("unknown", runId, scope, original).catch(() => undefined)
    return { state: "unknown", runId }
  }
}

export async function settleBoundedResponsesReceipt(providerProjectId: string, receipt: ProviderReceipt) {
  if (receipt.state !== "terminal") return "pending"
  const saved = await command("settle", receipt.runId, null, {
    providerProjectId,
    providerResponseId: receipt.responseId,
    requestHash: receipt.requestHash,
    correlationNonce: receipt.correlationNonce,
    providerStatus: receipt.providerStatus,
    providerModel: receipt.providerModel,
    outputText: receipt.replyText,
    inputTokens: receipt.usage?.inputTokens ?? null,
    cachedInputTokens: receipt.usage?.cachedInputTokens ?? null,
    outputTokens: receipt.usage?.outputTokens ?? null,
  })
  return saved.state
}

export async function recoverBoundedResponsesChat(providerResponseId: string) {
  const providerProjectId = projectSchema.parse(process.env.OPENAI_PROJECT_ID)
  const receipt = await retrieveBoundedResponses(loadProvider(providerProjectId), providerProjectId, providerResponseId)
  return settleBoundedResponsesReceipt(providerProjectId, receipt)
}

export async function stopBoundedResponsesChat(scope: BoundedChatScope): Promise<"not_bounded" | "requested" | "existing" | "unknown"> {
  try {
    const stopped = await command("stop", scope.runId, scope, {})
    if (stopped.state === "not_bounded" || stopped.state === "existing") return stopped.state
    if (stopped.state !== "stopped") return "unknown"
    if (stopped.providerResponseId && stopped.providerProjectId) {
      const receipt = await cancelBoundedResponses(loadProvider(stopped.providerProjectId), stopped.providerProjectId, stopped.providerResponseId)
      if (receipt.runId !== scope.runId) return "unknown"
      await settleBoundedResponsesReceipt(stopped.providerProjectId, receipt)
    }
    return "requested"
  } catch {
    return "unknown"
  }
}
