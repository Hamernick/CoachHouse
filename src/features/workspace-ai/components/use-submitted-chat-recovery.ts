"use client"

import { useEffect, useEffectEvent, useState, type RefObject } from "react"
import { getWorkspaceConversation } from "../conversation-actions"
import { useChatRecovery } from "../hooks/use-chat-recovery"
import type { ManagedChatDraft } from "../lib/managed-chat-draft"
import type { NewObjectiveTarget } from "../research-types"

export function canRetryPlainDraft(draft: ManagedChatDraft | null) {
  return Boolean(draft?.attempt && !draft.attachment && !draft.parts && !draft.refs.length && !draft.quoted)
}

export async function readSavedChatTurn(target: NewObjectiveTarget, root: string, id: string) {
  const history = await getWorkspaceConversation(target, root).catch(() => null)
  if (!history?.turns) return "unknown"
  const turn = history.turns.find(entry => entry.id === id && entry.rootId === root)
  return turn ? (turn.unavailable ? "unknown" : history) : "missing"
}

export type SavedChatPage = Exclude<Awaited<ReturnType<typeof readSavedChatTurn>>, string>

export function useSubmittedChatRecovery({ enabled, held, awaiting, selection, target, alive, accessVersion,
  selectedThread, submitLock, draftRef, onRecovered, refresh }: {
  enabled: boolean; held?: string | null; awaiting: boolean; selection: string | null; target: NewObjectiveTarget
  alive: RefObject<boolean>; accessVersion: RefObject<number>; selectedThread: RefObject<string | null>
  submitLock: RefObject<boolean>; draftRef: RefObject<ManagedChatDraft | null>
  onRecovered: (root: string, page: SavedChatPage) => void; refresh: () => Promise<unknown>
}) {
  const [missing, setMissing] = useState<string | null>(null)
  async function recover() {
    if (!enabled || !held || submitLock.current || draftRef.current?.attempt !== held) return
    const thread = selection ?? held, version = accessVersion.current
    const status = await readSavedChatTurn(target, thread, held)
    if (!alive.current || version !== accessVersion.current || selectedThread.current !== selection ||
      submitLock.current || draftRef.current?.attempt !== held) return
    setMissing(status === "missing" ? held : null)
    if (typeof status !== "string") onRecovered(thread, status)
  }
  const checkOnRestore = useEffectEvent(recover)
  useEffect(() => {
    if (enabled && held) void checkOnRestore()
  }, [enabled, held, selection])
  useChatRecovery(enabled && Boolean(held || awaiting), held ? recover : refresh)
  return Boolean(enabled && held && held === missing)
}
