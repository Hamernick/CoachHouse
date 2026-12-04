import "server-only"
import { createHmac } from "node:crypto"
import type OpenAI from "openai"
import { workspaceChatKitBridgeKey } from "./chatkit-bridge-key"

// The original scope is established by the signed server request and globally
// unique durable run ID. No member, organization, prompt or secret is disclosed.
export function managedCreateMetadata(runId: string, key = workspaceChatKitBridgeKey()) {
  if (!key || Buffer.byteLength(key) < 32) return undefined
  return { coach_house_attempt: createHmac("sha256", key).update("coach-house/managed-session/v1\0" + runId).digest("hex") }
}

export type ManagedSessionObservation = { sessionId: string; rootTurnId: string; terminal: boolean }

// Read-only recovery of an initial turn. A missing/ambiguous/eventually
// consistent match cannot establish that the create failed or that it ran.
export async function observeManagedCreate(input: {
  client: OpenAI
  project: string
  runId: string
  savedCreateAttemptMarker?: string
  savedSessionId: string | null
  savedRootTurnId: string | null
}): Promise<ManagedSessionObservation | null> {
  const { client, project, savedSessionId, savedRootTurnId } = input
  if (!project || client.project !== project || client.baseURL !== "https://api.openai.com/v1") return null
  const api = client.beta.agents.sessions
  const options = { timeout: 15_000, maxRetries: 0 }
  let sessionId = savedSessionId
  if (!sessionId) {
    const marker = input.savedCreateAttemptMarker
    if (marker !== undefined && !/^[a-f0-9]{64}$/.test(marker)) return null
    // Older marked runs used the then-current deployment key; a zero-match
    // lookup never authorizes a retry or proves that no work was accepted.
    const metadata = marker === undefined ? managedCreateMetadata(input.runId) : { coach_house_attempt: marker }
    if (!metadata || savedRootTurnId) return null
    const page = await api.list({ metadata, limit: 2 }, options)
    const [match] = page.data
    if (page.has_more || page.data.length !== 1 || !match?.id || match.object !== "agent.session" || match.metadata?.coach_house_attempt !== metadata.coach_house_attempt) return null
    sessionId = match.id
  }
  const turn = savedRootTurnId
    ? await api.turns.retrieve(savedRootTurnId, { session_id: sessionId }, options)
    : await (async () => {
      const page = await api.turns.list(sessionId, { limit: 2, order: "asc" }, options)
      return !page.has_more && page.data.length === 1 ? page.data[0] : null
    })()
  if (!turn?.id || turn.object !== "agent.session.turn" || turn.session_id !== sessionId || turn.subagent_id !== null || (savedRootTurnId && savedRootTurnId !== turn.id)) return null
  return { sessionId, rootTurnId: turn.id, terminal: ["completed", "failed", "cancelled"].includes(turn.status) }
}
