import "server-only"
import type OpenAI from "openai"
import type { AgentSessionEvent, AgentSessionItem } from "openai/resources/beta/agents/agents"
import { normalChatUsage } from "./managed-chat-stop"

/** Only catch an interruption while reading the provider stream. Authorization,
 * tool and persistence errors in the consumer still propagate normally. */
export async function* readManagedEvents(events: AsyncIterable<AgentSessionEvent>, canRecover: () => boolean) {
  try { yield* events }
  catch (error) { if (!canRecover()) throw error }
}

function finalMessage(item: AgentSessionItem, rootId: string) {
  if (item.type !== "message" || item.turn_id !== rootId || item.role !== "assistant" || item.phase === "commentary") return null
  if (item.status !== "completed" || (item.phase !== null && item.phase !== "final_answer"))
    throw new Error("Saved reply incomplete")
  return item
}

async function readFinalText(client: OpenAI, sessionId: string, rootId: string, limit: number,
  signal: AbortSignal, authorize: () => Promise<unknown>) {
  let text = "", after: string | undefined
  const cursors = new Set<string>(), messages = new Set<string>()
  for (;;) {
    await authorize()
    const page = await client.beta.agents.sessions.items.list(sessionId, { limit: 100, order: "asc", after }, { maxRetries: 0, timeout: 15000, signal })
    for (const item of page.data) {
      const message = finalMessage(item, rootId)
      if (!message) continue
      if (!message.id || messages.has(message.id)) throw new Error("Saved reply identity repeated")
      messages.add(message.id)
      for (const part of message.content) {
        if (part.type !== "output_text" || typeof part.text !== "string" || text.length + part.text.length > limit) throw new Error("Invalid saved reply")
        text += part.text
      }
    }
    if (!page.has_more) break
    const cursor = page.data.at(-1)?.id
    if (!cursor || cursors.has(cursor)) throw new Error("Saved turn history incomplete")
    cursors.add(cursor)
    after = cursor
  }
  if (!text.trim()) throw new Error("No saved final answer")
  return text
}

type ReplyStatus = "completed" | "failed" | "cancelled"
const isTerminal = (status: string): status is ReplyStatus => status === "completed" || status === "failed" || status === "cancelled"

export async function readSavedChatReply(client: OpenAI, sessionId: string, rootId: string,
  limit: number, signal: AbortSignal, authorize: () => Promise<unknown>) {
  const api = client.beta.agents.sessions
  const options = { maxRetries: 0, timeout: 15000, signal }
  async function readTurn() {
    await authorize()
    const turn = await api.turns.retrieve(rootId, { session_id: sessionId }, options)
    if (turn.object !== "agent.session.turn" || turn.id !== rootId || turn.session_id !== sessionId || turn.subagent_id !== null)
      throw new Error("Saved turn identity changed")
    return turn
  }
  let turn = await readTurn()
  if (!isTerminal(turn.status)) {
    await authorize()
    const stream = await api.events.stream(sessionId, options)
    try {
      // Subscribe first, then reread. The root may have finished during reconnection.
      turn = await readTurn()
      if (!isTerminal(turn.status)) {
        for await (const event of stream) {
          await authorize()
          if (event.type === "error" || event.type === "agent.session.failed" || event.type === "agent.session.environment.failed") break
          if ("turn" in event && event.turn.id === rootId && event.turn.session_id === sessionId && isTerminal(event.turn.status)) break
        }
        turn = await readTurn()
      }
    } finally { stream.controller.abort() }
  }
  if (!isTerminal(turn.status)) throw new Error("Saved turn is still pending")
  const text = turn.status === "completed" ? await readFinalText(client, sessionId, rootId, limit, signal, authorize) : ""
  await authorize()
  return { terminal: turn.status, usage: normalChatUsage(turn.usage), text }
}
