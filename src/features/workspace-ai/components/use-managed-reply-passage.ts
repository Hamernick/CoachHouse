"use client"

import { useEffect, useEffectEvent, useState, type RefObject } from "react"
import type { ManagedChatDraft } from "../lib/managed-chat-draft"
import { restoreReplyPassage } from "../lib/reply-passage"
import type { useResearchConversation } from "./use-research-conversation"

export function useManagedReplyPassage(frame: RefObject<HTMLDivElement | null>, quoted: ManagedChatDraft["quoted"],
  verified: boolean, conversation: ReturnType<typeof useResearchConversation>, clear: () => void) {
  const { turns, beforeTurn, loading, loadingEarlier } = conversation
  const turn = quoted && turns.find(item => item.id === quoted.turnId)
  const [resolved, setResolved] = useState<{ ref: NonNullable<typeof quoted>; origin: typeof turn; text: string } | null>(null)
  const clearUnavailable = useEffectEvent(clear)
  const readEarlier = useEffectEvent(() => conversation.loadEarlier())
  useEffect(() => {
    if (!verified || !quoted) { setResolved(null); return }
    if (loading) return
    if (!turn && beforeTurn) {
      if (!loadingEarlier) void readEarlier()
      return
    }
    const body = turn && !turn.unavailable && frame.current?.querySelector<HTMLElement>(`[data-reply-quote-origin="${quoted.turnId}"]`)
    const text = body && restoreReplyPassage(body, quoted.anchor)
    if (text) setResolved({ ref: quoted, origin: turn, text })
    else { setResolved(null); clearUnavailable() }
  }, [frame, quoted, verified, turn, loading, beforeTurn, loadingEarlier])
  return verified && quoted && resolved?.ref === quoted && resolved.origin === turn && !turn?.unavailable ? resolved.text : null
}
