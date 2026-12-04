"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { startBackgroundPolling } from "@/lib/background-polling"
import { createSupabaseBrowserClient } from "@/lib/supabase/client"

import { PersonPresenceContext } from "./person-presence-context"

export function PersonPresenceProvider({
  organizationId,
  children,
}: {
  organizationId: string
  children: ReactNode
}) {
  const [states, setStates] = useState<Map<string, boolean> | null>(null)
  const watched = useRef(new Map<string, number>())
  const watch = useCallback((key: string) => {
    const id = key.slice(5)
    if (
      !key.startsWith("user:") ||
      !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
    )
      return () => {}
    const counts = watched.current
    counts.set(id, (counts.get(id) ?? 0) + 1)
    return () => {
      const count = counts.get(id) ?? 0
      if (count > 1) counts.set(id, count - 1)
      else counts.delete(id)
    }
  }, [])

  useEffect(() => {
    const lifetime = new AbortController()
    const stop = startBackgroundPolling({
      intervalMs: () => 25_000,
      run: async () => {
        try {
          const { data, error } = await createSupabaseBrowserClient()
            .rpc("sync_internal_person_presence", {
              p_org: organizationId,
              p_people: Array.from(watched.current.keys()),
            })
            .abortSignal(
              AbortSignal.any([lifetime.signal, AbortSignal.timeout(8_000)])
            )
          if (lifetime.signal.aborted) return
          if (document.hidden || !navigator.onLine) {
            setStates(null)
            return
          }
          if (error || !data) throw new Error("Presence unavailable")
          const next = new Map(
            data.map((row) => [row.identity_key, row.online])
          )
          setStates((previous) =>
            previous?.size === next.size &&
            [...next].every(([k, v]) => previous.get(k) === v)
              ? previous
              : next
          )
          return true
        } catch {
          if (!lifetime.signal.aborted) setStates(null)
          return false
        }
      },
    })
    const clear = () => setStates(null)
    const visibility = () => {
      if (document.hidden) clear()
    }
    window.addEventListener("offline", clear)
    document.addEventListener("visibilitychange", visibility)
    return () => {
      lifetime.abort()
      stop()
      window.removeEventListener("offline", clear)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [organizationId])
  const value = useMemo(() => ({ states, watch }), [states, watch])
  return (
    <PersonPresenceContext.Provider value={value}>
      {children}
    </PersonPresenceContext.Provider>
  )
}
