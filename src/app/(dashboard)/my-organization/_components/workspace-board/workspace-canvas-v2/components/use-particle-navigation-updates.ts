"use client"

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react"

const changed = "workspace-particle-navigation-read"
const baselineParticles = new Map<string, string>()
const receipts = new Map<string, number>()

function read(key: string) {
  const cached = receipts.get(key) ?? -1
  try {
    const stored = localStorage.getItem(key)
    const value = stored === null ? -1 : Number(stored)
    return Number.isSafeInteger(value) ? Math.max(cached, value) : cached
  } catch { return cached }
}

function write(key: string, revision: number) {
  if (read(key) >= revision) return
  receipts.set(key, revision)
  try { localStorage.setItem(key, String(revision)) } catch { /* Keep the session receipt. */ }
  window.dispatchEvent(new Event(changed))
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(changed, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(changed, notify)
  }
}

type RecordVersion = { id: string; revision: number; createdAt: string; updatedAt: string }

function readBaseline(key: string) {
  try { return localStorage.getItem(key) ?? baselineParticles.get(key) ?? "" }
  catch { return baselineParticles.get(key) ?? "" }
}

export function useParticleNavigationUpdates(scope: string, revision: number | undefined,
  allParticles: readonly RecordVersion[] | undefined, items: readonly (RecordVersion & { assignedToViewer: boolean })[], activeId: string | null, inspectorId?: string | null) {
  const prefix = "workspace-particle-navigation:" + scope + ":"
  const baselineKey = prefix + "baseline"
  const idsKey = prefix + "baseline-ids"
  useEffect(() => {
    if (revision === undefined || !allParticles || readBaseline(idsKey)) return
    const previous = read(baselineKey)
    // Older browsers stored only the baseline revision. Keep identifiable additions unread.
    const existing = previous < 0 ? allParticles : allParticles.filter(item =>
      item.revision <= previous || item.createdAt !== item.updatedAt)
    const ids = "|" + existing.map(item => item.id).join("|")
    baselineParticles.set(idsKey, ids)
    try { localStorage.setItem(idsKey, ids) } catch { /* Keep the session baseline. */ }
    if (previous < 0) write(baselineKey, revision)
    window.dispatchEvent(new Event(changed))
  }, [allParticles, baselineKey, idsKey, revision])

  const snapshot = useCallback(() => {
    const baseline = read(baselineKey)
    const stored = readBaseline(idsKey)
    if (baseline < 0 || !stored) return ""
    const existing = new Set(stored.split("|"))
    return items.filter(item => {
      if (item.revision <= baseline) return false
      const seen = read(prefix + item.id)
      if (seen >= item.revision) return false
      return item.assignedToViewer || (seen < 0 && !existing.has(item.id))
    })
      .map(item => item.id).join("\0")
  }, [baselineKey, idsKey, items, prefix])
  const ids = useSyncExternalStore(subscribe, snapshot, () => "")
  const unread = useMemo(() => new Set(ids ? ids.split("\0") : []), [ids])
  const markRead = useCallback((id: string) => {
    const item = items.find(candidate => candidate.id === id)
    if (item && item.revision > read(baselineKey)) write(prefix + id, item.revision)
  }, [items, prefix, baselineKey])

  const previous = useRef<{ scope: string; activeId: string | null; inspectorId?: string | null } | null>(null)
  useEffect(() => {
    if (revision === undefined) return
    const last = previous.current?.scope === scope ? previous.current : null
    if (activeId && activeId !== last?.activeId) markRead(activeId)
    if (inspectorId && inspectorId !== last?.inspectorId) markRead(inspectorId)
    previous.current = { scope, activeId, inspectorId }
  }, [activeId, inspectorId, markRead, revision, scope])
  return { unread, markRead }
}
