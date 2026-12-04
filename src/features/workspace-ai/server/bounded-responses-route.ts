import "server-only"
import { setTimeout as wait } from "node:timers/promises"
import { z } from "zod"
import { readAiRun } from "@/features/ai-credits"
import { isResearchReply } from "../lib/research-response"
import type { ResearchPhase } from "../lib/research-progress"
import type { researchSnapshotSchema } from "../lib/research-snapshot"
import type { NewObjectiveTarget, ResearchRequest, ResearchTarget } from "../research-types"
import { boundedResponsesDeployment, startBoundedResponsesChat } from "./bounded-responses-chat"
import { readConversationTurn } from "./research-conversation"
import { loadResearchContext, type ResearchContext } from "./research-context"
import { ResearchRecoveryError, researchRecoveryResponse } from "./research-recovery"

import { readMemoryProviderRoute } from "./conversational-memory"

const headers = { "Cache-Control": "no-store" }
const terminal = new Set(["succeeded", "failed", "canceled"])
const runStatus = z.object({
  id: z.uuid(), status: z.enum(["reserved", "running", "reconciling", "succeeded", "failed", "canceled"]),
  target: z.object({ runtime: z.literal("bounded_responses_chat") }),
})
type SnapshotReader = (id: string, target: ResearchTarget) => Promise<z.infer<typeof researchSnapshotSchema>>

function rejected(error: unknown, reserved: boolean) {
  return Response.json({ ...researchRecoveryResponse(error, "admission_unavailable"), reserved }, { status: 409, headers })
}

async function previousTurn(context: ResearchContext, input: ResearchRequest, target: NewObjectiveTarget) {
  if (!input.parentRunId) return {
    conversation: { id: input.id, parentId: null, turn: 1, draftRevision: 0 },
    history: [],
  }
  const { raw, snapshot, target: previousTarget } = await readConversationTurn(context, input.parentRunId)
  const previous = raw.target.conversation
  const memory = raw.target.mode === "new_objective" && raw.target.runtime === undefined
    ? await readMemoryProviderRoute(input.parentRunId, target.organizationId, context.user.id, target.canvasId, "bounded_responses_chat") : null
  if (!previous || raw.target.mode !== "new_objective" || (raw.target.runtime !== "bounded_responses_chat" && !memory) ||
      !terminal.has(snapshot.status) || previousTarget.mode !== "new_objective" ||
      previousTarget.organizationId !== target.organizationId || previousTarget.canvasId !== target.canvasId ||
      previousTarget.revision !== target.revision) throw new ResearchRecoveryError("conversation_changed")
  const provider = memory
    ? memory.providerParentId ? await readConversationTurn(context, memory.providerParentId) : null
    : { raw, snapshot }
  if (provider && (provider.raw.target.mode !== "new_objective" || provider.raw.target.runtime !== "bounded_responses_chat"
      || provider.raw.target.conversation?.id !== previous.id || provider.raw.target.canvasId !== target.canvasId
      || provider.raw.target.organizationId !== target.organizationId || provider.raw.target.revision !== target.revision
      || !terminal.has(provider.snapshot.status))) throw new ResearchRecoveryError("conversation_changed")
  const result = provider?.snapshot.result
  if (provider?.snapshot.status === "succeeded" && (!result || !isResearchReply(result) || result.sources.length || !provider.raw.prompt))
    throw new ResearchRecoveryError("conversation_changed")
  const history = result && provider?.raw.prompt
    ? [{ role: "user" as const, text: provider.raw.prompt }, { role: "assistant" as const, text: result.summary }]
    : []
  const historyMemory = provider?.raw.target.mode === "new_objective" ? provider.raw.target.boundedMemoryRevisions : undefined
  return { conversation: { id: previous.id, parentId: input.parentRunId, turn: previous.turn + 1, draftRevision: 0 }, history, historyMemory }
}

export async function handleBoundedResponsesChat(request: Request, input: ResearchRequest, readRun: SnapshotReader, reportPhase?: (phase: ResearchPhase) => void) {
  const deployment = boundedResponsesDeployment()
  if (!deployment) return rejected(new ResearchRecoveryError("ai_disabled"), false)
  const target = input.target
  if (input.context?.length) return rejected(new ResearchRecoveryError("sources_changed"), false)
  if (target.mode !== "new_objective" || input.skill !== "planning" || input.publicResearch || input.embeddingApproval || input.billingMode)
    return rejected(new ResearchRecoveryError("invalid_request"), false)
  if (input.maximumCredits !== deployment.maxCredits || input.tariffVersion !== deployment.tariff.version)
    return rejected(new ResearchRecoveryError("pricing_changed"), false)
  let context: ResearchContext, prepared: Awaited<ReturnType<typeof previousTurn>>
  try {
    context = await loadResearchContext(target, false, { includeDataViewSources: false })
    prepared = await previousTurn(context, input, target)
    request.signal.throwIfAborted()
  } catch (error) { return rejected(error, false) }

  try {
    const result = await startBoundedResponsesChat({ context, input, ...prepared, signal: request.signal })
    if (result.runId !== input.id) return rejected(new ResearchRecoveryError("reservation_uncertain"), true)
    if (result.state === "denied")
      return Response.json({ error: "Chat is unavailable.", failure: { code: result.reason }, reserved: false }, { status: 409, headers })
    if (result.state === "unknown") return rejected(new ResearchRecoveryError("run_interrupted"), true)

    // The bridge waits briefly for the verified webhook to save the answer.
    // Losing a reader only ends readback. It does not cancel or replay inference.
    const deadline = Date.now() + 30_000
    reportPhase?.("planning")
    do {
      request.signal.throwIfAborted()
      const run = runStatus.parse(await readAiRun(input.id, target.organizationId, context.user.id))
      if (run.id !== input.id) throw new ResearchRecoveryError("scope_mismatch")
      if (terminal.has(run.status)) {
        const snapshot = await readRun(input.id, target)
        if (snapshot.id !== input.id) throw new ResearchRecoveryError("scope_mismatch")
        return Response.json({ run: snapshot }, { headers })
      }
      await wait(2000, undefined, { signal: request.signal })
    } while (Date.now() < deadline)
  } catch { /* Reopen the original run when dispatch or readback is uncertain. */ }
  return rejected(new ResearchRecoveryError("run_interrupted"), true)
}
