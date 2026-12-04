import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { restoreBoundManagedReply } from "./managed-chat-delivery"
import type OpenAI from "openai"
import type { ManagedChatIdentity } from "@/features/ai-credits/accounting"
import { requestsManagedCanvasPlan } from "@/lib/workspace/managed-canvas-plan"
import type { NewObjectiveTarget } from "../research-types"
import type { ResearchContext } from "./research-context"
import { bindManagedCanvasPlan, canvasPlanActorAllowed } from "./managed-canvas-plan"
import { researchContextFingerprint } from "./research-dependencies"
import { hasAttachedText } from "./managed-chat-stream-text"
import { savedManagedChatPort, loadManagedConversationStopPort } from "./managed-conversation"
import { loadManagedNormalChatClient, managedNormalChatStopOperationId, refreshStoppedManagedChatTurn, managedChatRequestDeployment } from "./managed-chat-session"

type Scope = { organizationId: string; actorId: string }

export async function recoverOwnedChatStop(scope: Scope, runId: string, providerProjectId: string) {
  const port = await loadManagedConversationStopPort({ ...scope, runId })
  return port.state === "managed" && refreshStoppedManagedChatTurn({
    port, operationId: managedNormalChatStopOperationId(runId), providerProjectId,
    loadClient: () => loadManagedNormalChatClient(providerProjectId),
  })
}

// A new chat has no selected run. Only look up the caller's already-stopped
// turn on the same staging project. No other actor's reservation can be cleared.
export async function recoverBusyStagingChat(scope: Scope, providerProjectId: string) {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 })
    .from("workspace_ai_runs").select("id").eq("org_id", scope.organizationId).eq("actor_id", scope.actorId)
    .eq("target->>runtime", "managed_chat").eq("usage->managed->accounting->staging->>providerProjectId", providerProjectId)
    .in("status", ["running", "reconciling"]).not("cancel_requested_at", "is", null).is("settled_at", null)
    .not("provider_response_id", "is", null).not("usage->managed->binding->>rootTurnId", "is", null)
    .limit(1).maybeSingle()
  return !error && Boolean(data && await recoverOwnedChatStop(scope, data.id, providerProjectId))
}

/** Read-only provider recovery for a terminal first turn in the approved
 * ordinary or canvas-plan profile. Tool and source profiles keep their own receipts. */
export async function recoverObservedStagingReply(context: ResearchContext, target: NewObjectiveTarget,
  identity: ManagedChatIdentity, prompt: string, client: OpenAI, sessionId: string, rootTurnId: string) {
  if (identity.turn !== 1 || identity.parentRunId || hasAttachedText(prompt)) return false
  const plan = requestsManagedCanvasPlan(prompt)
  const deployment = await managedChatRequestDeployment(undefined, plan)
  if (!deployment.selected || !deployment.configuration.staging || deployment.providerProjectId !== client.project ||
      deployment.configuration.configurationHash !== identity.configurationHash || deployment.questionsEnabled ||
      deployment.nativeContextEnabled || deployment.fundingEnabled || deployment.worksheet ||
      (deployment.localRequested && (!deployment.localRequestAllowed || !deployment.localApproved))) return false
  if (plan && (!canvasPlanActorAllowed(identity.organizationId, identity.actorId, context.canvasId) ||
      identity.configurationHash !== process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_APPROVED_HASH)) return false
  const port = savedManagedChatPort(context, identity, prompt)
  return restoreBoundManagedReply({ port, configuration: deployment.configuration, providerProjectId: deployment.providerProjectId,
    loadClient: async () => client, ...(plan ? { bindPlan: (value: unknown) =>
      bindManagedCanvasPlan(value, prompt, identity.runId, target, researchContextFingerprint(context, target)) } : {}) },
    client, { sessionId, rootTurnId, requestId: null })
}
