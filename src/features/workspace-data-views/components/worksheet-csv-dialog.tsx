"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { parseDataTableCsv } from "../lib/import"
import { nativeTableAccessSchema } from "../lib/native-table-access"
import type { DataColumn, DataViewCommand } from "../lib/schema"
import { runDataViewCommand } from "../source-actions"
import { DataViewOption, DataViewSelect } from "./data-view-select"
import { WorksheetMergeReview, mergePreviewSchema, type Decision, type MergePreview } from "./worksheet-merge-review"

type ImportCommand = Extract<DataViewCommand, { action: "workbook_new_sheet" | "workbook_append_rows" | "workbook_merge_preview" | "workbook_merge_rows" }>
type Mode = "new" | "append" | "merge"
type Props = {
  file: File; organizationId: string; canvasId: string; viewId: string; tableId: string; revision: number; name: string
  columns: DataColumn[]; visibleKeys:string[]; onClose: () => void; onSaved: (viewId: string) => void
}
export function WorksheetCsvDialog({ file, organizationId, canvasId, viewId, tableId, revision, name, columns:allColumns, visibleKeys, onClose, onSaved }: Props) {
  const columns = useMemo(() => allColumns.filter(col => visibleKeys.includes(col.key)),[allColumns,visibleKeys])
  const [source,setSource] = useState<{csv:string; columns:DataColumn[]; count:number; accessRevision:number} | null>(null)
  const [mode,setMode] = useState<Mode>("new")
  const [mapping,setMapping] = useState<Record<string,string>>({})
  const [mergeKey,setMergeKey] = useState("")
  const [preview,setPreview] = useState<MergePreview | null>(null)
  const [choices,setChoices] = useState<Record<number,Decision>>({})
  const [confirmed,setConfirmed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  const [retry,setRetry] = useState<ImportCommand | null>(null)
  const [title,setTitle] = useState(file.name.replace(/\.csv$/i,"").slice(0,100))
  const live = useRef(false)
  const inFlight = useRef(false)
  useEffect(() => {
    let current = true
    live.current = true
    async function read() {
      if (file.size > 1_000_000 || !/\.csv$/i.test(file.name)) throw Error("Choose one CSV file up to 1 MB.")
      const csv = await file.text()
      const parsed = parseDataTableCsv(csv)
      if (!parsed.rows.length) throw Error("Include at least one data row.")
      const result = await runDataViewCommand({action:"native_table_access", organizationId, tableId})
      if (!result.ok) throw Error(result.error)
      const access = nativeTableAccessSchema.parse(result.data)
      if (!current) return
      setSource({csv, columns:parsed.columns, count:parsed.rows.length, accessRevision:access.revision})
      setMapping(Object.fromEntries(parsed.columns.map(col => {
        const matches = columns.filter(dest => dest.label === col.label)
        return [col.key,matches.length === 1 ? matches[0].key : ""]
      })))
    }
    void read().catch(e => {if (current) setError(e instanceof Error ? e.message : "Unable to read CSV.")})
    return () => {current = false; live.current = false}
  }, [file, organizationId, tableId, columns])

  function resetReview() { setPreview(null); setChoices({}); setConfirmed(false); setError("") }
  const selected = Object.values(mapping).filter(Boolean)
  const validMap = selected.length > 0 && new Set(selected).size === selected.length &&
    selected.every(key => columns.some(col => col.key === key && (col.writable || (mode === "merge" && key === mergeKey))))
  const decisions = preview?.rows.map(row => choices[row.sourceRecord])
  const decided = decisions?.every(choice => choice && (choice.action !== "update" || choice.columns.length > 0))
  const ready = mode === "new" ? Boolean(title.trim()) : validMap && (mode === "append" || Boolean(mergeKey && selected.includes(mergeKey) && (!preview || decided)))

  async function submit() {
    if (inFlight.current || !source || !confirmed || !ready) return
    const common = {organizationId,viewId,canvasId,destinationTableId:tableId,accessRevision:source.accessRevision,
      audienceConfirmed:true as const, filename:file.name,csv:source.csv,requestId:crypto.randomUUID()}
    const mapped = {...common,viewRevision:revision,mapping:source.columns.map(col => ({sourceKey:col.key,destinationKey:mapping[col.key] || null}))}
    let command: ImportCommand
    if (retry) command = retry
    else if (mode === "new") command = {...common,action:"workbook_new_sheet",name:title.trim(),newViewId:crypto.randomUUID()}
    else if (mode === "append") command = {...mapped,action:"workbook_append_rows"}
    else if (!preview) command = {...mapped,action:"workbook_merge_preview",mergeKey}
    else command = {...mapped,action:"workbook_merge_rows",mergeKey,requestId:previewRequest.current,previewToken:preview.previewToken,decisions:decisions!}
    inFlight.current = true; setBusy(true); setError("")
    try {
      const result = await runDataViewCommand(command)
      if (!live.current) return
      if (!result.ok) {
        setError(result.error); setRetry(result.code === "unavailable" ? command : null)
        if (result.code === "conflict" || result.code === "denied") {setPreview(null); setChoices({}); setConfirmed(false)}
        return
      }
      if (command.action === "workbook_merge_preview") {
        const review = mergePreviewSchema.parse(result.data)
        if (review.viewId !== viewId || review.tableId !== tableId) throw Error()
        previewRequest.current = command.requestId
        setRetry(null); setPreview(review); setChoices({})
      } else {
        const expected = command.action === "workbook_new_sheet" ? command.newViewId : viewId
        const receipt = result.data as {viewId?:string;requestId?:string;tableId?:string} | null
        if (receipt?.viewId !== expected || (command.action !== "workbook_new_sheet" && (receipt.tableId !== tableId || receipt.requestId !== command.requestId))) throw Error()
        onSaved(expected)
      }
    } catch {
      if (live.current) {setError("The server did not confirm the request. Retry to check the same import."); setRetry(command)}
    } finally {inFlight.current = false; if (live.current) setBusy(false)}
  }
  const previewRequest = useRef("")
  return <Dialog open onOpenChange={open => {if (!open && !busy) onClose()}}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Import CSV</DialogTitle><DialogDescription>{file.name} → {name}{source && ` · ${source.count} rows`}</DialogDescription></DialogHeader>
      <fieldset disabled={busy || Boolean(retry)} className="space-y-3">
        <label>Import action<DataViewSelect value={mode} onChange={e => {setMode(e.target.value as Mode); resetReview()}}>
          <DataViewOption value="new">New sheet</DataViewOption><DataViewOption value="append">Append rows</DataViewOption><DataViewOption value="merge">Merge by column</DataViewOption>
        </DataViewSelect></label>
        {mode === "new" ? <label>Sheet name<Input value={title} maxLength={100} onChange={e => setTitle(e.target.value)} /></label> : source?.columns.map(col =>
          <label key={col.key} className="block">{col.label}<DataViewSelect value={mapping[col.key] ?? ""} onChange={e => {setMapping({...mapping,[col.key]:e.target.value}); resetReview()}}>
            <DataViewOption value="">Skip column</DataViewOption>{columns.filter(dest => dest.writable || mode === "merge").map(dest => <DataViewOption key={dest.key} value={dest.key}>{dest.label}</DataViewOption>)}
          </DataViewSelect></label>)}
        {mode === "merge" && <label>Match rows by<DataViewSelect value={mergeKey} onChange={e => {setMergeKey(e.target.value); resetReview()}}>
          <DataViewOption value="">Choose column</DataViewOption>{columns.filter(col => selected.includes(col.key)).map(col => <DataViewOption key={col.key} value={col.key}>{col.label}</DataViewOption>)}
        </DataViewSelect></label>}
        {preview && <WorksheetMergeReview {...{preview, mergeKey, columns, choices}} onChoose={choice => setChoices({...choices,[choice.sourceRecord]:choice})} />}
        <label className="flex items-center gap-2"><Checkbox checked={confirmed} onCheckedChange={v => setConfirmed(v === true)} />Share the imported data with people who can access the destination.</label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button disabled={!source || busy || !confirmed || !ready} onClick={() => void submit()}>{retry ? "Retry same request" : mode === "new" ? "Create sheet" : mode === "append" ? "Append rows" : preview ? "Apply merge" : "Review matches"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
