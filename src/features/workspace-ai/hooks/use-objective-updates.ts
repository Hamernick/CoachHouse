"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import type { Particle } from "@/features/workspace-particles/client"

const acknowledged = new Map<string, number>()
const changed = "workspace-objective-updates-read"

function seen(key: string) {
  let stored = 0
  try { stored = Number(localStorage.getItem(key)) } catch { /* Session-only in restricted browsers. */ }
  return Math.max(acknowledged.get(key) ?? 0, Number.isSafeInteger(stored) ? stored : 0)
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(changed, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(changed, notify)
  }
}

export function useObjectiveUpdates(particles: readonly Particle[] | undefined, viewer: string | undefined, org: string, canvas: string | null) {
  const prefix = "workspace-objective-updates:" + JSON.stringify([viewer, org, canvas]) + ":"
  const updates = useMemo(() => viewer ? particles?.flatMap(item =>
    item.type === "objective" && item.updateCount
      ? [{ key: prefix + item.id + ":" + item.createdAt, count: item.updateCount }]
      : []
  ) ?? [] : [], [particles, prefix, viewer])
  const snapshot = useCallback(() => updates.reduce(
    (total, item) => total + Math.max(0, item.count - seen(item.key)), 0
  ), [updates])
  const count = useSyncExternalStore(subscribe, snapshot, () => 0)

  function markRead() {
    if (!viewer || !count) return
    for (const { key, count: updateCount } of updates) {
      if (updateCount <= seen(key)) continue
      acknowledged.set(key, updateCount)
      try { localStorage.setItem(key, String(updateCount)) } catch { /* Keep the in-memory receipt. */ }
    }
    window.dispatchEvent(new Event(changed))
  }
  return { count, markRead }
}
