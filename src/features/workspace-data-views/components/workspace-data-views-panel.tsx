"use client"
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { useWorkspaceEditorStatus } from "@/components/workspace/workspace-editor-status"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { DataViewCanvasContext } from "../hooks/data-view-canvas-context"
import { notifyDataViewChanged, useWorkspaceDataViewsController } from "../hooks/use-workspace-data-views-controller"
import { WorksheetCsvDialog } from "./worksheet-csv-dialog"
import { WorkbookTabs } from "./workbook-tabs"
import { DataViewSourcePicker } from "./data-view-source-picker"
import { DataViewToolbar } from "./data-view-toolbar"
import { NativeBudgetSheet, budgetViewColumns, isBudgetView } from "./native-budget-sheet"
import { DataViewTable } from "./data-view-table"
import type { DataColumn, DataViewPage } from "../lib/schema"
import { DataViewResponseCell } from "./data-view-response-cell"
import { responseQuestionKey } from "../lib/response-source"
import { DataViewCell } from "./data-view-cell"
import { exportNativeTableCsv } from "../source-actions"
import { TABLE_CSV_MAX_BYTES } from "../lib/table-csv"

type WorkspaceDataViewsPanelProps = {
  organizationId: string; viewId: string; canvasId?: string; editable?: boolean; showTitle?: boolean; onDirtyChange?: (dirty: boolean) => void
  fillWindow?: boolean
  savedAction?: ReactNode; initialFile?: File; creationMode?: "native-table"; onCancelCreate?: () => void
}

export function WorkspaceDataViewsPanel(props: WorkspaceDataViewsPanelProps) {
  const activeCanvas = useContext(DataViewCanvasContext)
  const canvasId = props.canvasId ?? activeCanvas
  return <WorkbookEditor key={JSON.stringify([props.organizationId, props.viewId, canvasId])} {...props} canvasId={canvasId} />
}

function WorkbookEditor(props: WorkspaceDataViewsPanelProps) {
  const [viewId, setViewId] = useState(props.viewId)
  return <WorkspaceDataViewsEditor key={viewId} {...props} viewId={viewId} onSelectSheet={setViewId} />
}

function WorkspaceDataViewsEditor({ organizationId, viewId, canvasId, editable = true, showTitle = true, fillWindow = false, onDirtyChange, creationMode, onCancelCreate, initialFile, savedAction, onSelectSheet }: WorkspaceDataViewsPanelProps & { onSelectSheet: (id: string) => void }) {
  const [dirty, setDirty] = useState<Record<string, boolean>>({})
  const [sheetDirty, setSheetDirty] = useState(false)
  const [importFile,setImportFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const hasDrafts = Boolean(importFile) || Object.values(dirty).some(Boolean) || sheetDirty
  const hasCellDrafts = sheetDirty || Object.entries(dirty).some(([key, value]) => key !== "settings" && value)
  const controller = useWorkspaceDataViewsController(organizationId, viewId, hasDrafts, { canvasId })
  const { data, pending: sourcePending, error, uncertain, mutate, load, page, setPage, setError } = controller
  const view = data?.view
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const exportRequest = useRef<object | null>(null)
  const exportScope = JSON.stringify([organizationId, viewId, controller.canvasId, view?.id, view?.tableId, view?.revision])
  const currentExportScope = useRef(exportScope)
  currentExportScope.current = exportScope
  const changingPage = Boolean(data && data.page !== page)
  const pending = sourcePending || exporting || changingPage
  useEffect(() => {
    setExporting(false); setExportMessage(null)
    return () => { exportRequest.current = null }
  }, [exportScope])
  useWorkspaceEditorStatus({ label: "Data view", dirty: hasDrafts || Boolean(uncertain), pending, error: Boolean(error) })
  useEffect(() => { onDirtyChange?.(hasDrafts || sourcePending || Boolean(uncertain)); return () => onDirtyChange?.(false) }, [hasDrafts, sourcePending, uncertain, onDirtyChange])
  const markSettingsDirty = useCallback((value: boolean) => setDirty(current => ({ ...current, settings: value })), [])
  const markSourceDirty = useCallback((value: boolean) => setDirty(current => ({ ...current, source: value })), [])
  useEffect(() => {
    if (!hasDrafts && !uncertain) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [hasDrafts, uncertain])
  const isBudget = Boolean(data && isBudgetView(data))
  const usesSheetEditor = Boolean(data && budgetViewColumns(data).length)
  const target = { organizationId, viewId }
  const tableScope = view?.source === "table" && controller.canvasId ? { canvasId: controller.canvasId } : {}
  const writable = Boolean(editable && data?.canEdit && !uncertain)
  const canImport = writable && view?.source === "table" && Boolean(view.tableId)
  function chooseCsv(files: FileList | null) {
    if (!canImport || pending || hasDrafts || !files?.length) return
    if (files.length !== 1) { setError("Choose one CSV file."); return }
    setImportFile(files[0])
  }
  async function downloadCsv() {
    if (exportRequest.current || pending || hasDrafts || uncertain || view?.source !== "table" || !view.tableId || view.id.toLowerCase() !== viewId.toLowerCase()) return
    const request = {}, scope = exportScope
    exportRequest.current = request; setExporting(true); setExportMessage(null)
    const current = () => exportRequest.current === request && currentExportScope.current === scope
    try {
      const result = await exportNativeTableCsv({ ...target, tableId: view.tableId, viewRevision: view.revision,
        ...(controller.canvasId ? { canvasId: controller.canvasId } : {}) })
      if (!current()) return
      if (!result.ok) {
        setExportMessage({ text: result.code === "conflict" ? "The saved view changed during export." : result.error, failed: true })
        if (result.code === "denied" || result.code === "conflict") await load({ background: true })
        return
      }
      if (result.viewId !== viewId || result.tableId !== view.tableId || result.viewRevision !== view.revision) throw new Error("Unconfirmed export")
      const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8" })
      if (blob.size > TABLE_CSV_MAX_BYTES) throw new Error("Export too large")
      const url = URL.createObjectURL(blob), link = document.createElement("a")
      try {
        link.href = url; link.download = `table-${view.tableId}-view-${viewId}.csv`
        document.body.appendChild(link); link.click()
      } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
      setExportMessage({ text: `Download started: ${result.rowCount.toLocaleString()} saved rows.`, failed: false })
    } catch {
      if (current()) setExportMessage({ text: "Unable to export the saved view.", failed: true })
    } finally {
      if (current()) { exportRequest.current = null; setExporting(false) }
    }
  }
  function renderCell(row: DataViewPage["rows"][number], column: DataColumn) {
    const key = column.key
    const value = row.values[key]
    const question = data?.responseSource?.version.definition.questions.find(item => responseQuestionKey(item.id) === key)
    const response = data?.responseSource?.responses.find(item => item.id === row.id)
    const onDirty = (value: boolean) => setDirty(current => ({ ...current, [`${row.id}:${key}`]: value }))
    if (question && response) return <DataViewResponseCell
      question={question} response={response} display={String(value ?? "")} writable={writable} pending={pending}
      canStartEdit={!hasDrafts} onDirty={onDirty} onSave={(next, revision) => mutate({
        ...target, action: "edit_response_cell", requestId: crypto.randomUUID(), rowId: row.id, questionId: question.id, revision, value: next,
      })}
    />
    return <DataViewCell
      column={column}
      value={view?.source === "responses" && key === "submitted_at" && value != null ? new Date(String(value)).toLocaleString() : value}
      revision={row.revision} writable={writable} pending={pending} canStartEdit={!hasDrafts} onDirty={onDirty}
      onSave={(next, revision) => mutate({
        ...target, ...tableScope, action: "edit_cell", requestId: crypto.randomUUID(), rowId: row.id, revision, column: key, value: next,
      })}
    />
  }

  return <section onDragOver={event => { if (canImport && event.dataTransfer.types.includes("Files")) event.preventDefault() }}
    onDrop={event => { if (canImport && event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); chooseCsv(event.dataTransfer.files) } }}
    aria-label="Saved data view" className={fillWindow ? "nodrag nopan nowheel flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-background [&>[role=alert]]:px-3 [&>[role=status]]:px-3" : "nodrag nopan nowheel flex min-w-0 flex-col gap-3"}>
    {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    {uncertain && (!usesSheetEditor || uncertain.action === "add_row" || uncertain.action === "save_view") && <Button size="md" color="secondary" variant="outline" className="self-start" disabled={pending} onClick={() => void mutate(uncertain)}>Retry the same request</Button>}
    {!data ? !error && <p role="status" className="text-muted-foreground text-sm">Loading saved view…</p>
      : !view ? editable && data.canEdit ? <DataViewSourcePicker canvasId={controller.canvasId} initialFile={initialFile} {...target} pending={pending || Boolean(uncertain)} nativeOnly={creationMode === "native-table"} onDirty={markSourceDirty} onCancel={onCancelCreate} onCreate={mutate} onError={setError} /> : <p className="text-muted-foreground text-sm">An editor can configure this saved view.</p>
      : <>
        {showTitle && <h3 className="min-w-0 truncate font-medium" title={view.name}>{view.name}</h3>}
        {savedAction}
        {canImport && <input type="file" accept=".csv,text/csv" aria-label="Choose worksheet CSV" ref={fileInput} hidden onChange={event => {chooseCsv(event.target.files); event.target.value=""}} />}
        {importFile && view.tableId && writable && <WorksheetCsvDialog file={importFile} {...{organizationId,viewId}} name={view.name}
          canvasId={controller.canvasId ?? "default"} tableId={view.tableId} revision={view.revision}
          columns={data.columns} visibleKeys={view.config.columns}
          onClose={() => setImportFile(null)} onSaved={id => {
            setImportFile(null); notifyDataViewChanged(organizationId,viewId)
            if (id !== viewId) onSelectSheet(id)
            else void load()
          }} />}
        <DataViewToolbar onImport={canImport ? () => fileInput.current?.click() : undefined} compact={fillWindow}
          config={view.config} revision={view.revision} columns={data.columns} editable={editable && data.canEdit}
          blocked={pending || hasCellDrafts || Boolean(uncertain)} exporting={exporting}
          sheetUrl={data.sheetSource?.url} onDirty={markSettingsDirty}
          onSave={(config, revision) => mutate({ ...target, ...tableScope, action: "save_view", requestId: crypto.randomUUID(), revision, config })}
          onExport={view.source === "table" ? () => void downloadCsv() : undefined}
          onAddRow={!isBudget && editable && data.canEdit && view.source === "table" ? () => void mutate({
            ...target, ...tableScope, action: "add_row", requestId: crypto.randomUUID(), values: {},
          }) : undefined}
        />
        {exportMessage && <p role={exportMessage.failed ? "alert" : "status"} className="text-sm">{exportMessage.text}</p>}
        {usesSheetEditor ? <NativeBudgetSheet fillWindow={fillWindow} {...{ organizationId, viewId, canvasId, editable, controller }} onCellDirty={setSheetDirty} blocked={exporting || Object.values(dirty).some(Boolean)} /> : <DataViewTable fillWindow={fillWindow} data={data} view={view} loading={changingPage} blocked={pending || hasDrafts || Boolean(uncertain)} onPageChange={setPage} renderCell={renderCell} />}
        {view.source === "table" ? <WorkbookTabs {...target} canvasId={controller.canvasId}
          blocked={hasDrafts || pending || Boolean(uncertain)} onSelect={onSelectSheet} /> : null}
      </>}
  </section>
}
