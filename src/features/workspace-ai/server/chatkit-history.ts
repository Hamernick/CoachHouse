import "server-only"
import { getWorkspaceConversation } from "../conversation-actions"
import type { NewObjectiveTarget } from "../research-types"
import type { ResearchConversationTurn } from "../lib/research-conversation"

export function chatItem(role: "user" | "assistant", text: string, run: string, thread: string, created: string) {
  const base = { id: run + ":" + role, thread_id: thread, created_at: created }
  return role === "user"
    ? { ...base, type: "user_message", content: [{ type: "input_text", text }], attachments: [], inference_options: {} }
    : { ...base, type: "assistant_message", content: [{ type: "output_text", text, annotations: [] }] }
}

export function chatThread(id: string, created: string, title: string | null, items = page([])) {
  return { id, created_at: created, title, status: { type: "active" }, items }
}

function page(items: ReturnType<typeof chatItem>[], limit = 20, after?: string) {
  const cursor = after ? items.findIndex(item => item.id === after) : -1
  if (after && cursor === -1) throw new Error("Chat page is unavailable.")
  const data = items.slice(cursor + 1, cursor + 1 + limit)
  const hasMore = cursor + 1 + data.length < items.length
  return { data, has_more: hasMore, after: hasMore ? data.at(-1)?.id : null }
}

function turnItems(turn: ResearchConversationTurn) {
  if (turn.unavailable) return []
  const item = (role: "user" | "assistant", text: string) => chatItem(role, text, turn.id, turn.rootId, turn.createdAt)
  return [...(turn.prompt ? [item("user", turn.prompt)] : []), ...(turn.summary ? [item("assistant", turn.summary)] : [])]
}

export async function readChatThread(target: NewObjectiveTarget, id: string, limit: number, after?: string, descending = false) {
  const latest = await getWorkspaceConversation(target, id)
  if (!latest.turns?.length) throw new Error("Chat could not be loaded.")
  let turns = latest.turns
  let cursor = latest.beforeTurn
  while (cursor) {
    const older = await getWorkspaceConversation(target, id, cursor)
    if (!older.turns || (older.beforeTurn && older.beforeTurn >= cursor)) throw new Error("Chat could not be loaded.")
    turns = [...older.turns, ...turns]
    cursor = older.beforeTurn
  }
  const items = turns.flatMap(turnItems)
  return chatThread(id, turns[0].createdAt, turns.find(turn => !turn.unavailable)?.title ?? null,
    page(descending ? items.reverse() : items, limit, after))
}
