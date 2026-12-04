"use client"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { getWorkspaceConversation, updateWorkspaceConversation } from "../conversation-actions"
import type { NewObjectiveTarget, ResearchTarget } from "../research-types"
import { chatRoleRequired, type ChatMutation, type ResearchConversationTurn } from "../lib/research-conversation"
import type { SavedChatPage } from "./use-submitted-chat-recovery"
import { useConversationList } from "./use-conversation-list"

export function useResearchConversation(target: NewObjectiveTarget, enabled: boolean, onRestore: (id: string, automatic: boolean, target?: ResearchTarget, threadId?: string) => void, initialThread?: string | null, rememberedThread?: () => string | undefined, onMissingThread?: () => void) {
  const chats = useConversationList()
  const entries = chats.entries ?? []
  const [turns, setTurns] = useState<ResearchConversationTurn[]>([])
  const [rootId, setRootId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [beforeTurn, setBeforeTurn] = useState<number | null>(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const paging = useRef(false), loadedPages = useRef(1)
  const mutation = useRef(false), refreshing = useRef(false)
  const recorded = useRef(new Map<string, string>())
  const epoch = useRef(0), alive = useRef(false), root = useRef<string | null>(null)
  const latestTarget = useRef(target); latestTarget.current = target
  const retryAttempts = useRef(0)
  const initialRestorePending = useRef(true)
  const restore = useRef(onRestore); restore.current = onRestore
  async function refresh(options: { id?: string; rootId?: string; preferredRoot?: string; restore?: boolean; automatic?: boolean; savedPage?: SavedChatPage } = {}) {
    if (options.rootId || options.id) initialRestorePending.current = false
    const version = ++epoch.current
    refreshing.current = true
    setLoading(true)
    if (options.rootId && options.rootId !== root.current) { root.current = options.rootId; setRootId(options.rootId); setTurns([]); setBeforeTurn(null); loadedPages.current = 1 }
    try {
      const current = () => alive.current && version === epoch.current
      const list = options.rootId ? { entries, hasMore: Boolean(chats.cursor) } : await chats.refresh(latestTarget.current, current)
      if (!list || !current()) return
      const remembered = options.automatic ? rememberedThread?.() : undefined
      if (remembered === "" && !options.preferredRoot) { initialRestorePending.current = false; setError(null); return }
      const accessibleThread = remembered && (list.hasMore || list.entries.some(entry => entry.rootId === remembered)) ? remembered : undefined
      let selected = options.rootId ?? options.preferredRoot ?? (options.id ? list.entries.find(entry => entry.id === options.id)?.rootId : root.current)
        ?? accessibleThread ?? (options.restore ? list.entries.at(-1)?.rootId : undefined)
      if (!selected) { initialRestorePending.current = false; setError(null); return }
      let reply = options.savedPage ?? await getWorkspaceConversation(latestTarget.current, selected)
      if (!current()) return
      // A remembered thread can be beyond the first page, or deleted on another device.
      // Use the authorized thread read before restoring its draft or selecting a fallback.
      if (reply.turns?.length === 0) {
        loadedPages.current = 1
        const fallback = options.automatic && list.entries.at(-1)?.rootId
        if (fallback && fallback !== selected) {
          selected = fallback
          reply = await getWorkspaceConversation(latestTarget.current, selected)
          if (!current()) return
        }
        if (reply.turns?.length === 0) {
          if (!onMissingThread) throw new Error("Chat unavailable")
          root.current = null; setRootId(null); setTurns([]); setBeforeTurn(null); setError(null)
          onMissingThread()
          initialRestorePending.current = false
          return
        }
      }
      if ("error" in reply || !reply.turns) throw new Error("Chat unavailable")
      let restored = reply.turns, cursor = reply.beforeTurn ?? null
      // Focus revalidation covers every displayed page, not just the latest page.
      for (let page = 1; page < loadedPages.current && cursor; page += 1) {
        const older = await getWorkspaceConversation(latestTarget.current, selected, cursor)
        if (!alive.current || version !== epoch.current) return
        if ("error" in older || !older.turns) throw new Error("Chat unavailable")
        restored = [...older.turns, ...restored]; cursor = older.beforeTurn ?? null
      }
      initialRestorePending.current = false
      setError(null)
      root.current = selected; setRootId(selected); setTurns(restored); setBeforeTurn(cursor)
      // Publish the verified transcript before refreshing the independent Recents list.
      if (options.savedPage) await chats.refresh(latestTarget.current, current)
      if (options.restore && reply.entries.at(-1)) restore.current(reply.entries.at(-1)!.id, Boolean(options.automatic), reply.turns.at(-1)?.target, selected)
    } catch (cause) {
      if (options.id) recorded.current.delete(options.id)
      if (alive.current && version === epoch.current) {
        setTurns([])
        setBeforeTurn(null)
        setError(cause instanceof Error && cause.message === chatRoleRequired ? chatRoleRequired : "Chat could not be loaded. Retry.")
      }
    }
    finally { if (alive.current && version === epoch.current) { refreshing.current = false; setLoading(false) } }
  }
  const retry = () => refresh(initialRestorePending.current ? { restore: true, automatic: true, preferredRoot: initialThread ?? undefined } : { restore: Boolean(error && root.current) })
  const reload = useEffectEvent(() => { if (!refreshing.current && !mutation.current) void retry() })
  useEffect(() => {
    if (!error) { retryAttempts.current = 0; return }
    if (error === chatRoleRequired || !enabled || loading || mutating || retryAttempts.current >= 3) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      if (document.visibilityState !== "visible" || !navigator.onLine) return
      timer = setTimeout(() => {
        retryAttempts.current++
        reload()
      }, 1000 * 2 ** retryAttempts.current)
    }
    schedule()
    document.addEventListener("visibilitychange", schedule)
    window.addEventListener("online", schedule)
    window.addEventListener("offline", schedule)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", schedule)
      window.removeEventListener("online", schedule)
      window.removeEventListener("offline", schedule)
    }
  }, [error, enabled, loading, mutating])
  const initial = useEffectEvent(() => { void refresh({ restore: true, automatic: true, preferredRoot: initialThread ?? undefined }) })
  useEffect(() => {
    alive.current = true
    if (enabled) {
      initialRestorePending.current = true
      // A development effect replay or an immediate scope change invalidates
      // this mount before its server action enters the request queue.
      const version = epoch.current
      queueMicrotask(() => { if (alive.current && epoch.current === version) initial() })
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const visibility = () => {
      clearTimeout(timer)
      // Focus and visibilitychange often arrive together. Revalidate in place;
      // only a rejected read or a different chat should remove verified turns.
      if (enabled && document.visibilityState === "visible" && navigator.onLine) {
        const scheduledVersion = epoch.current
        timer = setTimeout(() => { if (scheduledVersion === epoch.current) reload() }, 100)
      }
    }
    window.addEventListener("online", visibility)
    window.addEventListener("focus", visibility)
    document.addEventListener("visibilitychange", visibility)
    return () => { clearTimeout(timer); alive.current = false; epoch.current += 1; window.removeEventListener("online", visibility); window.removeEventListener("focus", visibility); document.removeEventListener("visibilitychange", visibility) }
  }, [enabled])
  async function loadEarlier() {
    if (paging.current || loading || !beforeTurn || !root.current) return false
    paging.current = true; setLoadingEarlier(true)
    const version = epoch.current, selected = root.current
    try {
      const reply = await getWorkspaceConversation(latestTarget.current, selected, beforeTurn)
      if (!alive.current || version !== epoch.current || selected !== root.current) return false
      if ("error" in reply || !reply.turns) throw new Error("Chat unavailable")
      setTurns(current => [...reply.turns!, ...current.filter(turn => !reply.turns!.some(older => older.id === turn.id))])
      setBeforeTurn(reply.beforeTurn ?? null); loadedPages.current += 1; setError(null)
      return true
    } catch {
      if (alive.current && version === epoch.current) { setTurns([]); setBeforeTurn(null); setError("Chat could not be loaded. Retry.") }
      return false
    } finally { paging.current = false; if (alive.current) setLoadingEarlier(false) }
  }
  async function update(change: ChatMutation): Promise<string | null> {
    if (mutation.current) return "A chat update is already in progress."
    mutation.current = true; setMutating(true)
    try {
      const reply = await updateWorkspaceConversation(latestTarget.current, change)
      if ("error" in reply) return reply.error
      if (!alive.current) return null
      epoch.current += 1; refreshing.current = false; setLoading(false)
      if (change.action === "delete" && root.current === change.rootId) {
        root.current = null; setRootId(null); setTurns([]); setBeforeTurn(null); loadedPages.current = 1
      }
      const version = epoch.current
      try {
        const list = await chats.refresh(latestTarget.current, () => alive.current && version === epoch.current)
        if (list) setError(null)
      } catch { if (alive.current && version === epoch.current) setError("Chat list could not be refreshed. Retry.") }
      return null
    } catch { return "Chat could not be updated. Reload and retry." }
    finally { mutation.current = false; if (alive.current) setMutating(false) }
  }
  async function loadOlderChats() {
    if (refreshing.current || mutation.current) return
    const version = epoch.current
    const current = () => alive.current && version === epoch.current
    try { await chats.loadMore(latestTarget.current, current) }
    catch { if (current()) setError("Chat list could not be loaded. Retry.") }
  }
  return { hasOlderChats: Boolean(chats.cursor), loadingOlderChats: chats.loadingMore, loadOlderChats, entries, entriesLoaded: chats.entries !== null, turns, rootId, error, loading, mutating, update, beforeTurn, loadingEarlier, loadEarlier,
    adoptSavedTurn: (rootId: string, savedPage: SavedChatPage) => refresh({ rootId, savedPage }),
    show: (id: string) => {
      const entry = entries.find(entry => entry.rootId === id)
      if (entry) restore.current(entry.id, false, entry.target, entry.rootId)
      if (root.current === id && refreshing.current) return Promise.resolve()
      return refresh({ rootId: id, restore: !entry })
    },
    record: (id: string, status: string, threadId?: string) => {
      // Restoring a turn already read by history must not clear/re-fetch it.
      if (recorded.current.get(id) === status || entries.some(entry => entry.id === id && entry.status === status)) return Promise.resolve()
      recorded.current.set(id, status)
      return refresh({ id, preferredRoot: threadId }).then(() => {
        // A failed read must remain retryable; repeated receipts are otherwise inert.
        if (!alive.current) recorded.current.delete(id)
      })
    },
    retry,
    clear: () => { initialRestorePending.current = false; epoch.current += 1; refreshing.current = false; root.current = null; setRootId(null); setTurns([]); setBeforeTurn(null); loadedPages.current = 1; setLoading(false); setError(null); if (enabled && chats.entries === null) void refresh() },
  }
}
