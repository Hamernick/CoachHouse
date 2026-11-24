"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { dataViewPageSchema, type DataViewCommand, type DataViewPage } from "../lib/schema"
import { runDataViewCommand } from "../source-actions"

const DATA_VIEW_CHANGED = "coach-house:data-view-changed"

export function useWorkspaceDataViewsController(organizationId: string, viewId: string, preview = false) {
  const [data, setData] = useState<DataViewPage | null>(null)
  const [page, setPage] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState<DataViewCommand | null>(null)
  const generation = useRef(0)
  const busy = useRef(false)
  const sheetRevision = useRef<{ scope: string; revision: string } | undefined>(undefined)
  const load = useCallback(async (clear = false) => {
    const current = ++generation.current
    const scope = `${organizationId}:${viewId}`
    if (clear) { setData(null); setError(null) }
    try {
      const result = await runDataViewCommand({ action: "read", organizationId, viewId, page, ...(page > 0 && sheetRevision.current?.scope === scope ? { sourceRevision: sheetRevision.current.revision } : {}) })
      if (current !== generation.current) return false
      if (!result.ok) {
        setError(result.error)
        setData(null)
        if (result.code === "conflict" && sheetRevision.current) { sheetRevision.current = undefined; setPage(0) }
        return false
      }
      const parsed = dataViewPageSchema.safeParse(result.data)
      if (!parsed.success || (parsed.data.view && parsed.data.view.id.toLowerCase() !== viewId.toLowerCase())) {
        setData(null); setError("The saved view is unavailable. Try reloading."); return false
      }
      sheetRevision.current = parsed.data.sheetSource ? { scope, revision: parsed.data.sheetSource.revision } : undefined
      setData(parsed.data)
      setError(null)
      return true
    } catch {
      if (current === generation.current) {
        setData(null)
        setError("The saved view is unavailable. Try reloading.")
      }
      return false
    }
  }, [organizationId, viewId, page])
  useEffect(() => { const ticket = generation; void load(); return () => { ticket.current++ } }, [load])
  useEffect(() => {
    if (!preview) return
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, () => { void load(true) })
    const refresh = () => {
      if (document.visibilityState !== "hidden") void load()
    }
    const onSaved = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.organizationId === organizationId && event.detail?.viewId === viewId) refresh()
    }
    window.addEventListener("focus", refresh)
    window.addEventListener("online", refresh)
    window.addEventListener(DATA_VIEW_CHANGED, onSaved)
    return () => {
      unsubscribe()
      window.removeEventListener("focus", refresh)
      window.removeEventListener("online", refresh)
      window.removeEventListener(DATA_VIEW_CHANGED, onSaved)
    }
  }, [preview, organizationId, viewId, load])
  const mutate = useCallback(async (command: DataViewCommand) => {
    if (busy.current) return false
    busy.current = true; setPending(true); setError(null)
    const epoch = generation.current
    try {
      const result = await runDataViewCommand(command)
      if (command.action === "create_view" && epoch !== generation.current) return false
      if (!result.ok) {
        setError(result.error)
        setUncertain(result.code === "unavailable" ? command : null)
        if (result.code === "denied") setData(null)
        return false
      }
      setUncertain(null)
      if ("viewId" in command) window.dispatchEvent(new CustomEvent(DATA_VIEW_CHANGED, {
        detail: { organizationId: command.organizationId, viewId: command.viewId },
      }))
      await load()
      return true
    } catch (cause) {
      if (command.action !== "create_view") throw cause
      if (epoch === generation.current) {
        setUncertain(command)
        setError("Unable to confirm this request. Retry the same request to reconcile its result.")
      }
      return false
    } finally { busy.current = false; setPending(false) }
  }, [load])
  return { data, page, setPage, pending, error, setError, uncertain, load, mutate }
}
