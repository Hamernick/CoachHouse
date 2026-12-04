"use client"

import { createContext, useContext, useEffect } from "react"

export type PersonPresenceKey = `user:${string}` | `contact:${string}` | "self"
export const PersonPresenceContext = createContext<{
  states: ReadonlyMap<string, boolean> | null
  watch: (key: string) => () => void
} | null>(null)

export function usePersonPresence(key?: PersonPresenceKey) {
  const presence = useContext(PersonPresenceContext)
  const watch = presence?.watch
  useEffect(() => (key && watch ? watch(key) : undefined), [key, watch])
  if (!presence || !key) return null
  if (!presence.states) return "Status unavailable"
  const active = presence.states.get(key)
  if (active === undefined)
    return key.startsWith("contact:")
      ? "No linked account"
      : "Status unavailable"
  return active ? "Online" : "Offline"
}
