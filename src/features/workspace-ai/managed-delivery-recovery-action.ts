"use server"

import { z } from "zod"
import { correlateManagedChatTurn } from "@/features/ai-credits/accounting"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { newObjectiveTargetSchema } from "./research-types"
import { loadResearchContext } from "./server/research-context"
import { readResearchRun } from "./server/research-run"
import { loadManagedNormalChatClient, managedChatRequestDeployment } from "./server/managed-chat-session"
import { recoverObservedStagingReply, recoverOwnedChatStop } from "./server/managed-chat-recovery"
import { observeManagedCreate } from "./server/managed-session-discovery"

class AlreadySettled extends Error {}

const providerId = z.string().min(1).max(200)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const identity = z.strictObject({
  runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid(), conversationId: z.uuid(),
  parentRunId: z.uuid().nullable(), draftRevision: z.int().nonnegative(), turn: z.int().positive(),
  configurationHash: hash, accessRevision: z.string().min(1), inputHash: hash,
})
const record = z.object({
  prompt: z.string().min(1).max(2000).optional(), target: z.object({ revision: z.int().nonnegative() }).optional(),
  status: z.enum(["running", "reconciling"]), settled_at: z.null(),
  cancel_requested_at: z.string().nullable(), provider_response_id: providerId.nullable(),
  usage: z.object({ managed: z.object({
    accounting: z.object({ staging: z.object({ environment: z.literal("staging"), providerProjectId: providerId }) }),
    dispatch: z.object({ input: z.object({ kind: z.enum(["start", "continue"]), inputHash: hash, createAttemptMarker: hash.optional() }) }),
    binding: z.object({ identity, rootTurnId: providerId.nullable(),
      receipts: z.object({ input: z.object({ transport: z.enum(["accepted", "unknown"]), providerRequestId: providerId.nullable() }).optional() }) }),
  }) }),
})

// Called from the authenticated chat during recovery or an explicit status check. It never creates,
// resubmits, or stops a provider turn. A pre-existing stop may be reconciled
// through its original terminal-evidence path after exact correlation.
export async function checkManagedChatDelivery(runInput: unknown, targetInput: unknown): Promise<{
  deliveryState: "unconfirmed" | "provider_working" | "terminal_observed" | "settled" | "unavailable"
}> {
  const unconfirmed = { deliveryState: "unconfirmed" as const }
  try {
    const runId = z.uuid().parse(runInput), target = newObjectiveTargetSchema.parse(targetInput)
    const context = await loadResearchContext(target, false, { includeDataViewSources: false })
    const scope = { runId, organizationId: target.organizationId, actorId: context.user.id }
    const deployment = await managedChatRequestDeployment()
    if (!deployment.providerProjectId || (deployment.localRequested && !deployment.localRequestAllowed))
      return { deliveryState: "unavailable" }
    const project = deployment.providerProjectId
    const admin = createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10_000 })
    async function read() {
      await readResearchRun(runId, target, { requireManagedChat: true })
      const { data, error } = await admin.from("workspace_ai_runs")
        .select("prompt,target,status,settled_at,cancel_requested_at,provider_response_id,usage")
        .eq("id", runId).eq("org_id", scope.organizationId).eq("actor_id", scope.actorId).maybeSingle()
      if (error) throw error
      if (data?.settled_at && ["succeeded", "failed", "canceled"].includes(data.status)) throw new AlreadySettled()
      const run = record.parse(data), managed = run.usage.managed, saved = managed.binding.identity
      if (saved.runId !== runId || saved.organizationId !== scope.organizationId || saved.actorId !== scope.actorId ||
          managed.accounting.staging.providerProjectId !== project || managed.dispatch.input.inputHash !== saved.inputHash)
        throw Error("Managed run scope changed")
      return run
    }
    const original = await read(), managed = original.usage.managed, binding = managed.binding
    // A continuation shares a session with its parent. Only a recorded root
    // can identify that continuation without risking another turn's result.
    if (managed.dispatch.input.kind === "continue" && !binding.rootTurnId) return unconfirmed
    if (!original.provider_response_id && binding.receipts.input?.transport === "unknown") {
      // SQL checks the deadline and original claim under lock. Keep looking for the
      // original provider result even when its local slot has already been released.
      await admin.rpc("quarantine_workspace_ai_staging_delivery", {
        p_run_id: runId, p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_provider_project_id: project,
      })
    }
    const client = await loadManagedNormalChatClient(project)
    const observation = await observeManagedCreate({
      client, project, runId,
      savedSessionId: original.provider_response_id, savedRootTurnId: binding.rootTurnId,
      savedCreateAttemptMarker: managed.dispatch.input.createAttemptMarker,
    })
    if (!observation) return unconfirmed
    const current = await read(), now = current.usage.managed.binding
    if (now.identity.inputHash !== binding.identity.inputHash ||
        current.usage.managed.dispatch.input.createAttemptMarker !== managed.dispatch.input.createAttemptMarker ||
        (current.provider_response_id && current.provider_response_id !== observation.sessionId) ||
        (now.rootTurnId && now.rootTurnId !== observation.rootTurnId)) return unconfirmed
    if (!current.provider_response_id || !now.rootTurnId) {
      const accepted = await correlateManagedChatTurn({ ...now.identity, providerSessionId: observation.sessionId,
        rootTurnId: observation.rootTurnId, providerRequestId: now.receipts.input?.providerRequestId ?? null, transport: "accepted" })
      if (accepted.state !== "recorded" || accepted.runId !== runId) return unconfirmed
    }
    if (observation.terminal && current.cancel_requested_at && await recoverOwnedChatStop(scope, runId, project))
      return { deliveryState: "settled" }
    if (observation.terminal && !current.cancel_requested_at && current.prompt && current.target?.revision === target.revision &&
        await recoverObservedStagingReply(context, target, now.identity, current.prompt, client, observation.sessionId, observation.rootTurnId))
      return { deliveryState: "settled" }
    return { deliveryState: observation.terminal ? "terminal_observed" : "provider_working" }
  } catch (error) { return { deliveryState: error instanceof AlreadySettled ? "settled" : "unavailable" } }
}
