"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useWorkspaceWindowHeaderActive } from "@/components/workspace/workspace-window-header-slots"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"

import { documentListReader, DocumentLibraryReadError, type DocumentListReader, type DocumentListSnapshots } from "./document-list-reader"
export type { DocumentListReader } from "./document-list-reader"

export type DocumentLibraryScope = { organizationId: string; userId: string }
export function documentLibraryUrl(path: string, scope: DocumentLibraryScope) {
  const separator = path.includes("?") ? "&" : "?"
  return `${path}${separator}${new URLSearchParams({ organizationId: scope.organizationId, expectedUserId: scope.userId })}`
}

const REOPEN_WINDOW_MS = 30_000
const FRESH_READ_MS = 3_000

/** One lifecycle per list, not per row. Never repopulate from obsolete reads or writes. */
export function useDocumentLibraryRead<T>(
  scope: DocumentLibraryScope,
  read: (readList: DocumentListReader, scope: DocumentLibraryScope) => Promise<T>,
  refreshKey = "",
) {
  const active = useWorkspaceWindowHeaderActive()
  const key = JSON.stringify([scope.organizationId, scope.userId, refreshKey])
  const [state, setState] = useState<{
    key: string; read: typeof read; data: T | null; error: string | null; resumeUntil?: number
  }>({ key, read, data: null, error: null })
  const lastRead = useRef<{ key: string; read: typeof read; time: number } | null>(null)
  const snapshots = useRef<DocumentListSnapshots>(new Map())
  const epoch = useRef(0)
  const refreshRef = useRef<(mode: "invalidate" | "revalidate") => void>(() => {})
  const refresh = useCallback(() => refreshRef.current("invalidate"), [])
  const revalidate = useCallback(() => refreshRef.current("revalidate"), [])
  const captureUpdate = useCallback(() => {
    const version = epoch.current
    return (update: (current: T) => T) => {
      if (version !== epoch.current) return
      setState(current => current.key === key && current.data ? { ...current, data: update(current.data) } : current)
    }
  }, [key])

  useEffect(() => {
    let disposed = false
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let resumeTimer: ReturnType<typeof setTimeout> | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      epoch.current++
      request?.abort()
      request = undefined
      clearTimeout(timer)
      clearTimeout(retryTimer)
      clearTimeout(resumeTimer)
    }
    const clear = () => {
      lastRead.current = null
      setState({ key, read, data: null, error: null })
    }
    const hide = () => { snapshots.current.clear(); cancel(); clear() }
    const load = (mode: "focus" | "invalidate" | "revalidate" = "focus") => {
      if (disposed || !active || (request && mode === "focus")) return
      cancel()
      if (mode === "invalidate") { snapshots.current.clear(); clear() }
      if (document.visibilityState === "hidden") return
      const version = epoch.current
      const controller = new AbortController()
      request = controller
      const fail = () => {
        if (disposed || version !== epoch.current) return
        cancel()
        snapshots.current.clear()
        lastRead.current = null
        setState({ key, read, data: null, error: "Documents unavailable. Try again." })
      }
      timer = setTimeout(fail, 15000)
      const attempt = (canRetry: boolean) => {
        const lists = documentListReader(snapshots.current, controller.signal)
        void read(lists.read, { organizationId: scope.organizationId, userId: scope.userId }).then(data => {
          if (disposed || version !== epoch.current) return
          snapshots.current = lists.snapshots
          clearTimeout(timer)
          request = undefined
          lastRead.current = { key, read, time: Date.now() }
          setState({ key, read, data, error: null })
        }).catch(error => {
          if (controller.signal.aborted || disposed || version !== epoch.current) return
          const temporary = error instanceof TypeError || (error instanceof DocumentLibraryReadError && error.status >= 500)
          if (canRetry && temporary) retryTimer = setTimeout(() => attempt(false), 450)
          else fail()
        })
      }
      attempt(true)
    }
    const focus = () => active ? load() : hide()
    const invalidate = () => active ? load("invalidate") : hide()
    const visibility = () => document.visibilityState === "hidden" ? hide() : invalidate()
    refreshRef.current = mode => active && document.visibilityState !== "hidden" ? load(mode) : hide()
    // A closed drawer is still in the same foreground workspace. Keep its rows
    // briefly, while listening for access changes even when it is off screen.
    const unsubscribe = subscribeWorkspaceAccessChanged(scope.organizationId, invalidate)
    window.addEventListener("focus", focus)
    window.addEventListener("online", invalidate)
    window.addEventListener("pageshow", invalidate)
    window.addEventListener("pagehide", hide)
    document.addEventListener("visibilitychange", visibility)
    if (document.visibilityState === "hidden") {
      hide()
    } else if (active) {
      const previous = lastRead.current
      const delay = previous?.key === key && previous.read === read ? previous.time + FRESH_READ_MS - Date.now() : 0
      if (delay > 0) resumeTimer = setTimeout(() => load(), delay)
      else load()
    } else if (lastRead.current) {
      const resumeUntil = Date.now() + REOPEN_WINDOW_MS
      setState(current => ({ ...current, resumeUntil }))
      resumeTimer = setTimeout(hide, REOPEN_WINDOW_MS)
    }
    return () => {
      disposed = true
      cancel()
      unsubscribe()
      refreshRef.current = () => {}
      window.removeEventListener("focus", focus)
      window.removeEventListener("online", invalidate)
      window.removeEventListener("pageshow", invalidate)
      window.removeEventListener("pagehide", hide)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [active, key, read, refreshKey, scope.organizationId, scope.userId])
  const canResume = state.resumeUntil === undefined || state.resumeUntil > Date.now()
  const current = active && canResume && state.key === key && state.read === read ? state : null
  return { data: current?.data ?? null, error: current?.error ?? null, loading: !current?.data && !current?.error, refresh, revalidate, captureUpdate }
}
