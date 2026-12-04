"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import { buildWorkspaceBoardUiPreferencesStorageKey } from "../../workspace-board-ui-preferences"

export type DashboardFileScope = { organizationId: string; userId: string; workspaceCanvasId?: string }

const changeEvent = "dashboard-file-selection"
const sessionFallback = new Map<string, string>()
const serverSnapshot = () => null

function read(key: string) {
  if (sessionFallback.has(key)) return sessionFallback.get(key)!
  try { return localStorage.getItem(key) } catch { return null }
}

export function useDashboardFileSelection(scope: DashboardFileScope, recentIds: string[]) {
  const key = buildWorkspaceBoardUiPreferencesStorageKey({
    orgId: scope.organizationId, viewerId: scope.userId, workspaceCanvasId: scope.workspaceCanvasId,
  }) + ":files:v1"
  const subscribe = useCallback((notify: () => void) => {
    function onChange(event: Event) {
      if (event instanceof StorageEvent) {
        if (event.key !== null && event.key !== key) return
        sessionFallback.delete(key)
      } else if ((event as CustomEvent<string>).detail !== key) return
      notify()
    }
    window.addEventListener("storage", onChange)
    window.addEventListener(changeEvent, onChange)
    return () => {
      window.removeEventListener("storage", onChange)
      window.removeEventListener(changeEvent, onChange)
    }
  }, [key])
  const snapshot = useCallback(() => read(key), [key])
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  const saved = useMemo(() => parseIds(raw), [raw])
  function update(transform: (current: string[]) => string[]) {
    const current = parseIds(read(key)) ?? recentIds
    const next = JSON.stringify(transform(current))
    try {
      localStorage.setItem(key, next)
      sessionFallback.delete(key)
    } catch { sessionFallback.set(key, next) }
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: key }))
  }
  function toggle(id: string) {
    update(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  }
  function add(ids: string[]) {
    if (ids.length) update(current => [...new Set([...current, ...ids])])
  }
  function move(id: string, targetId: string) {
    update(current => {
      const target = current.indexOf(targetId)
      if (id === targetId || target < 0 || !current.includes(id)) return current
      const next = current.filter(item => item !== id)
      next.splice(target, 0, id)
      return next
    })
  }
  return { ids: saved ?? recentIds, toggle, add, move }
}

function parseIds(raw: string | null): string[] | null {
  if (!raw) return null
  try {
    const ids: unknown = JSON.parse(raw)
    return Array.isArray(ids) && ids.every(id => typeof id === "string") ? ids : null
  } catch { return null }
}
