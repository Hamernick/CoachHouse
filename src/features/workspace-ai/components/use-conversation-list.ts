"use client"

import { useRef, useState } from "react"

import { getWorkspaceConversation } from "../conversation-actions"
import type { ConversationListCursor, ResearchConversationEntry } from "../lib/research-conversation"
import type { NewObjectiveTarget } from "../research-types"

function prependOlder(older: ResearchConversationEntry[], recent: ResearchConversationEntry[]) {
  const known = new Set(recent.map(entry => entry.rootId))
  return [...older.filter(entry => !known.has(entry.rootId)), ...recent]
}

export function useConversationList() {
  const [entries, setEntries] = useState<ResearchConversationEntry[] | null>(null)
  const [cursor, setCursor] = useState<ConversationListCursor | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const appending = useRef(false)
  const pages = useRef(1)

  async function refresh(target: NewObjectiveTarget, current: () => boolean) {
    let next: ConversationListCursor | null = null
    let recent: ResearchConversationEntry[] = []
    let count = 0
    do {
      const reply = await getWorkspaceConversation(target, null, undefined, next ?? undefined)
      if (!current()) return null
      if ("error" in reply) throw new Error("Chat list unavailable")
      recent = prependOlder(reply.entries, recent)
      next = reply.nextChat ?? null
      count++
    } while (next && count < pages.current)

    pages.current = count
    setEntries(recent)
    setCursor(next)
    return { entries: recent, hasMore: Boolean(next) }
  }

  async function loadMore(target: NewObjectiveTarget, current: () => boolean) {
    if (!cursor || appending.current) return
    appending.current = true
    setLoadingMore(true)
    try {
      const reply = await getWorkspaceConversation(target, null, undefined, cursor)
      if (!current()) return
      if ("error" in reply) throw new Error("Chat list unavailable")
      pages.current++
      setEntries(recent => prependOlder(reply.entries, recent ?? []))
      setCursor(reply.nextChat ?? null)
    } finally {
      appending.current = false
      setLoadingMore(false)
    }
  }

  return { entries, cursor, refresh, loadMore, loadingMore }
}
