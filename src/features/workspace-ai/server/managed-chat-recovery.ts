import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { loadManagedConversationStopPort } from "./managed-conversation"
import { loadManagedNormalChatClient, managedNormalChatStopOperationId, refreshStoppedManagedChatTurn } from "./managed-chat-session"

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
    .limit(1).maybeSingle()
  return !error && Boolean(data && await recoverOwnedChatStop(scope, data.id, providerProjectId))
}
