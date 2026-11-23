import type { ResearchConversationEntry } from "./research-conversation"

export function recentChatPage(ranked: ResearchConversationEntry[]) {
  const entries = ranked.slice(0, 12)
  const last = entries.at(-1)
  const nextChat = ranked.length > entries.length && last
    ? { pinned: last.pinned ?? false, createdAt: last.createdAt, id: last.id } : null
  // Clients restore the most recent chat at the end. Keep database timestamp
  // precision when ordering rows from this single timestamptz result set.
  entries.sort((a, b) => {
    if (a.createdAt === b.createdAt) return a.id.localeCompare(b.id)
    return a.createdAt < b.createdAt ? -1 : 1
  })
  return { entries, nextChat }
}
