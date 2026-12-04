import { withManagedWorksheetResult } from "./managed-worksheet-history"
import "server-only"
import { withManagedPublicGrantSources } from "./managed-public-grants-history"
import { z } from "zod"
import { validateUIMessages } from "ai"
import { readAiRun } from "@/features/ai-credits"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { conversationReplyPartSchema, conversationPlanPartSchema, parseConversationMessages, conversationMessageText } from "../lib/conversation-messages"
import { originalChatPlanItems } from "../lib/original-chat-plan-items"
import type { ResearchConversationEntry, ResearchConversationTurn } from "../lib/research-conversation"
import { researchResultSchema } from "../research-types"
import type { ResearchContext } from "./research-context"
import { researchRunSchema } from "./research-run"
import { storedConversationTarget, savedConversationPlan } from "./conversation-target"
import { assertResearchProvenance, assertResearchSourcesAccessible } from "./research-result-access"
import { ResearchRecoveryError } from "./research-recovery"
import { assertManagedFundingReplyAccess } from "./managed-funding-operation"

const unconfirmedDelivery = z.object({
  status: z.enum(["running", "reconciling"]),
  provider_response_id: z.null(),
  usage: z.object({ managed: z.object({
    dispatch: z.object({ input: z.object({ kind: z.literal("start"), createAttemptMarker: z.string().regex(/^[a-f0-9]{64}$/).optional() }) }),
    binding: z.object({
      rootTurnId: z.null().optional(),
      receipts: z.object({ input: z.object({ transport: z.literal("unknown"), providerSessionId: z.null(), rootTurnId: z.null() }) }),
    }),
  }) }),
})

// The server's ordinary first-turn worker runs for two minutes. A saved
// session can still finish after the worker disappears, including on reload.
const recoverableSession = z.object({
  status: z.enum(["running", "reconciling"]), cancel_requested_at: z.null(), provider_response_id: z.string().min(1),
  tariff: z.object({ version: z.literal("managed-plain-chat-staging-v1") }),
  usage: z.object({ managed: z.object({
    accounting: z.object({ staging: z.object({ environment: z.literal("staging") }) }),
    dispatch: z.object({ input: z.object({ kind: z.literal("start") }) }),
    binding: z.object({ identity: z.object({ turn: z.literal(1), parentRunId: z.null() }) }),
  }) }),
})

export function managedHistoryDeliveryState(stored: unknown, createdAt: string, stopRequested: boolean) {
  const unknown = unconfirmedDelivery.safeParse(stored).data
  const marked = Boolean(unknown?.usage.managed.dispatch.input.createAttemptMarker)
  const workerExpired = Date.now() - Date.parse(createdAt) >= 120_000
  const canRecover = workerExpired && (marked || recoverableSession.safeParse(stored).success)
  // A newly claimed request can have a request ID before its first stream
  // event. Continue reading history until the worker finishes or expires.
  return canRecover ? "recoverable" : unknown && (!marked || stopRequested) ? "unconfirmed" : undefined
}

/** Readable history is not an executable proposal. Do not call readResearchRun:
 * that checks current proposal applicability and may reject unrelated board edits.
 * All actual observed source dependencies still require fresh authorization.
 */
export async function readConversationHistoryTurn(context: ResearchContext, entry: ResearchConversationEntry): Promise<ResearchConversationTurn> {
  const stored = await readAiRun(entry.id, context.target.organizationId, context.user.id)
  const raw = researchRunSchema.parse(stored)
  const target = storedConversationTarget(context, raw)
  if (raw.id !== entry.id || raw.target.conversation?.id !== entry.rootId || raw.target.conversation.turn !== entry.turn)
    throw new ResearchRecoveryError("scope_mismatch")
  const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 }).rpc("manage_workspace_research_conversation", {
    p_org_id: context.target.organizationId, p_actor_id: context.user.id, p_canvas_id: context.canvasId,
    p_root_id: entry.rootId, p_operation: "read",
  })
  if (error || !data || data.deleted !== false) throw new ResearchRecoveryError("verification_unavailable")
  const messages = parseConversationMessages(raw.conversation_messages, raw.id)
  await validateUIMessages({ messages, dataSchemas: { plan: conversationPlanPartSchema, reply: conversationReplyPartSchema } })
  const saved = savedConversationPlan(context, raw.id)
  let sourcedCanvasPlan = false
  let originalPlanItems: ResearchConversationTurn["originalPlanItems"]
  let varianceReport: ResearchConversationTurn["varianceReport"]
  let sources: ResearchConversationTurn["sources"]
  if (messages.some(message => message.role === "assistant")) {
    const result = researchResultSchema.parse(JSON.parse(raw.proposal ?? "null"))
    assertResearchProvenance(result, raw.id, target)
    await assertResearchSourcesAccessible(context, result, "history")
    await assertManagedFundingReplyAccess(context, result.summary)
    const current = await withManagedPublicGrantSources(context, raw.id,
      await withManagedWorksheetResult(context, raw.id, result, raw.prompt))
    varianceReport = current.varianceReport
    if (result.responseKind === "answer" && current.responseKind === "proposal") {
      sourcedCanvasPlan = true
      const reply = messages.find(message => message.role === "assistant")
      if (reply) reply.parts = [
        { type: "text", text: current.summary },
        { type: "data-plan", data: { runId: raw.id, title: current.title } },
      ]
    }
    if (current.summary !== result.summary) {
      for (const message of messages) if (message.role === "assistant")
        for (const part of message.parts) if (part.type === "text") part.text = current.summary
    }
    if (result.responseKind === "answer" || result.responseKind === "clarify") sources = current.sources
    if (raw.target.mode === "new_objective" && raw.target.runtime === "managed_chat" && current.responseKind === "proposal")
      originalPlanItems = originalChatPlanItems(current)
  }
  const planPart = messages.flatMap(message => message.parts).find(part => part.type === "data-plan" || part.type === "data-reply")
  const managedChat = raw.target.mode === "new_objective" && raw.target.runtime === "managed_chat"
  const deliveryState = managedChat ? managedHistoryDeliveryState(stored, entry.createdAt, Boolean(raw.cancel_requested_at)) : undefined
  return { ...entry, ...(sourcedCanvasPlan && { responseKind: "proposal" as const }), target, ...(originalPlanItems && { originalPlanItems }), ...(managedChat ? { managedChat: true as const } : {}),
    ...(deliveryState && { deliveryState }), messages, ...(varianceReport && { varianceReport }), ...(sources?.length ? { sources } : {}), prompt: conversationMessageText(messages, "user"),
    title: planPart ? planPart.data.title : null,
    summary: conversationMessageText(messages, "assistant") || (raw.cancel_requested_at && raw.status !== "succeeded" && raw.status !== "failed" ? raw.chatkit_interrupted_reply : null) || null, applied: Boolean(saved), unavailable: false,
    ...(saved ? { savedPlan: { id: saved.objective.id, title: saved.objective.title, description: null,
      ...(originalPlanItems && { onCanvas: !saved.objective.canvasHidden }) } } : {}),
  }
}
