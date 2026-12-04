"use client"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { DataViewCanvasContext } from "./data-view-canvas-context"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { dataViewPageSchema, type DataViewCommand, type DataViewPage } from "../lib/schema"
import { runDataViewCommand } from "../source-actions"

const DATA_VIEW_CHANGED = "coach-house:data-view-changed"

export function notifyDataViewChanged(organizationId: string, viewId: string) {
  window.dispatchEvent(new CustomEvent(DATA_VIEW_CHANGED, { detail: { organizationId, viewId } }))
}

export function useWorkspaceDataViewsController(organizationId: string, viewId: string, pauseRefresh = false, grid?: { canvasId?: string }) {
  const [data, setData] = useState<DataViewPage | null>(null)
  const [page, setPage] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState<DataViewCommand | null>(null)
  const activeCanvas = useContext(DataViewCanvasContext)
  const budgetGrid = Boolean(grid), canvasId = grid?.canvasId ?? activeCanvas
  const generation = useRef(0)
  const busy = useRef(false)
  const sheetRevision = useRef<{ scope: string; revision: string } | undefined>(undefined)
  const load = useCallback(async ({ clear = false, background = false, keepError = false } = {}) => {
    const current = ++generation.current
    const scope = JSON.stringify([organizationId, viewId, canvasId])
    if (clear) { setData(null); setError(null) }
    const command = { action: "read" as const, organizationId, viewId, page, ...(budgetGrid ? { budgetGrid: true as const } : {}), ...(canvasId ? { canvasId } : {}), ...(page > 0 && sheetRevision.current?.scope === scope ? { sourceRevision: sheetRevision.current.revision } : {}) }
    const read = () => runDataViewCommand(command).catch(() => ({
      ok: false as const, code: "unavailable" as const, error: "Unable to load saved view.",
    }))
    let result = await read()
    if (current !== generation.current) return false
    if (!result.ok && result.code === "unavailable") {
      await new Promise<void>(resolve => setTimeout(resolve, 450))
      if (current !== generation.current) return false
      result = await read()
      if (current !== generation.current) return false
    }
    if (!result.ok) {
      setError(result.code === "unavailable" ? "Unable to load saved view." : result.error)
      if (!background || result.code === "denied") setData(null)
      if (result.code === "conflict" && sheetRevision.current) { sheetRevision.current = undefined; setPage(0) }
      return false
    }
    const parsed = dataViewPageSchema.safeParse(result.data)
    if (!parsed.success || (parsed.data.view && parsed.data.view.id.toLowerCase() !== viewId.toLowerCase())) {
      setData(null); setError("Unable to load saved view."); return false
    }
    sheetRevision.current = parsed.data.sheetSource ? { scope, revision: parsed.data.sheetSource.revision } : undefined
    setData(parsed.data)
    if (!keepError) setError(null)
    return true
  }, [organizationId, viewId, page, budgetGrid, canvasId])
  useEffect(() => { const ticket = generation; void load(); return () => { ticket.current++ } }, [load])
  useEffect(() => {
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, () => { void load({ clear: true }) })
    const refresh = () => {
      if (!pauseRefresh && !busy.current && document.visibilityState !== "hidden") void load()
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
  }, [pauseRefresh, organizationId, viewId, load])
  const mutate = useCallback(async (command: DataViewCommand, onReceipt?: (receipt: unknown) => void) => {
    if (busy.current) return false
    busy.current = true; setPending(true); setError(null)
    const epoch = generation.current
    try {
      const result = await runDataViewCommand(command)
      if ((command.action === "create_view" || command.action === "import_workbook") && epoch !== generation.current) return false
      if (!result.ok) {
        setError(result.error)
        setUncertain(result.code === "unavailable" ? command : null)
        if (result.code === "denied") setData(null)
        if (result.code === "conflict") await load({ background: true, keepError: true })
        return false
      }
      onReceipt?.(result.data)
      setUncertain(null)
      if ("viewId" in command) notifyDataViewChanged(command.organizationId, command.viewId)
      if (command.action === "save_view" && page !== 0) setPage(0)
      else await load()
      return true
    } catch (cause) {
      if (command.action === "write_budget_grid" || command.action === "edit_cell" || command.action === "edit_table_column" || command.action === "add_row") {
        setUncertain(command)
        setError("Unable to confirm the table change.")
        return false
      }
      if (command.action !== "create_view" && command.action !== "import_workbook") throw cause
      if (epoch === generation.current) {
        setUncertain(command)
        setError("Unable to confirm this request. Retry the same request to reconcile its result.")
      }
      return false
    } finally { busy.current = false; setPending(false) }
  }, [load, page])
  return { data, canvasId, page, setPage, pending, error, setError, uncertain, load, mutate }
}
