"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import { z } from "zod"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { ParticleCheckbox as Checkbox } from "@/components/ui/particle-ui"
import { ParticleInput as Input } from "@/components/ui/particle-ui"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { DataViewSelect, DataViewOption } from "./data-view-select"
import { runDataViewCommand } from "../source-actions"
import { dataColumnsSchema, nativeTableColumnLimit, type DataColumn, type DataViewCommand } from "../lib/schema"
import { DataViewSheetSource } from "./data-view-sheet-source"
import { googleSheetRangeSchema, type GoogleSheetRange } from "@/features/google-drive/client"
import { readSpreadsheetFile, type ImportedSpreadsheet } from "../lib/spreadsheet-import"

export function DataViewSourcePicker({ organizationId, viewId, canvasId, pending, onCreate, onError, nativeOnly = false, onDirty, onCancel, initialFile }: {
  organizationId: string; viewId: string; canvasId?: string; pending: boolean; onCreate: (command: DataViewCommand) => Promise<boolean>; onError: (error: string) => void
  initialFile?: File; nativeOnly?: boolean; onDirty?: (dirty: boolean) => void; onCancel?: () => void
}) {
  const [source, setSource] = useState(initialFile ? "import" : nativeOnly ? "new" : "projects")
  const [sheetRange, setSheetRange] = useState<GoogleSheetRange>({ spreadsheetId: "", sheetId: 0, startRow: 1, rowCount: 101, startColumn: 1, columnCount: 3 })
  const [versionId, setVersionId] = useState("")
  const [name, setName] = useState(nativeOnly ? "My table" : "Projects")
  const [tables, setTables] = useState<{ id: string; name: string }[]>([])
  const [columns, setColumns] = useState<DataColumn[]>([{ key: "column_1", label: "Name", type: "text", options: [], writable: true }])
  const [imported, setImported] = useState<ImportedSpreadsheet | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const namedByUser = useRef(false)
  const importRequest = useRef(0)
  useEffect(() => () => { importRequest.current += 1 }, [])
  const readFile = useCallback(async (file?: File) => {
    const request = ++importRequest.current
    setImported(null); setConfirmed(false); onError("")
    if (!file) return
    try {
      const book = await readSpreadsheetFile(file)
      if (request !== importRequest.current) return
      setImported(book); setColumns(book.sheets[0].table.columns)
      if (!namedByUser.current) setName(file.name.replace(/\.[^.]+$/, "").slice(0, 100) || "Worksheet")
    } catch (cause) {
      if (request === importRequest.current) onError(cause instanceof Error ? cause.message : "Unable to read the spreadsheet.")
    }
  }, [onError])
  useEffect(() => { if (initialFile) void readFile(initialFile) }, [initialFile, readFile])
  const draft = JSON.stringify([source, name, columns, confirmed, imported, sheetRange, versionId])
  const initialDraft = useRef(draft)
  useEffect(() => { onDirty?.(draft !== initialDraft.current) }, [draft, onDirty])
  useEffect(() => () => onDirty?.(false), [onDirty])
  useEffect(() => {
    if (nativeOnly) return
    let active = true
    setTables([])
    void runDataViewCommand({ action: "sources", organizationId, viewId, ...(canvasId ? { canvasId } : {}) }).then(result => {
      if (!active) return
      if (!result.ok) { onError(result.error); return }
      const parsed = z.array(z.object({ id: z.uuid(), name: z.string() })).safeParse(result.data)
      if (parsed.success) setTables(parsed.data)
    })
    return () => { active = false }
  }, [organizationId, viewId, canvasId, onError, nativeOnly])
  return <form className="flex flex-col gap-3" onSubmit={async event => {
    event.preventDefault()
    if (pending) return
    try {
      if (source === "import" && !imported) throw new Error("Choose a spreadsheet to review.")
      if ((source === "new" || source === "import") && !confirmed) throw new Error("Review and confirm the audience before creating a table.")
      if (source === "import" && imported?.excel) {
        await onCreate({ action: "import_workbook", organizationId, viewId, requestId: crypto.randomUUID(), name, filename: imported.filename,
          sheets: imported.sheets.map(sheet => ({ name: sheet.name, ...sheet.table })), audienceConfirmed: true })
        return
      }
      const selected: Extract<DataViewCommand, { action: "create_view" }>["source"] = source === "sheets" ? { kind: "sheets", range: googleSheetRangeSchema.parse(sheetRange) } : source === "responses" ? { kind: "responses", versionId: z.uuid().parse(versionId.trim().split("/").at(-1)) } : source === "projects" ? { kind: "projects" }
        : source === "new" || source === "import" ? { kind: "new_table", columns: dataColumnsSchema.parse(columns), rows: source === "import" ? imported?.sheets[0].table.rows ?? [] : [],
          provenance: { kind: source === "import" ? "csv_copy" : "new", filename: source === "import" ? imported?.filename ?? null : null, rowCount: source === "import" ? imported?.sheets[0].table.rows.length ?? 0 : 0 }, audienceConfirmed: true }
        : { kind: "table", tableId: source }
      await onCreate({ action: "create_view", organizationId, viewId, requestId: crypto.randomUUID(), name, source: selected,
        ...(selected.kind === "table" && canvasId ? { canvasId } : {}) })
    } catch (error) { onError(error instanceof Error ? error.message : "Check the source.") }
  }}>
    <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
    <FieldGroup>
      <Field><FieldLabel htmlFor={`${viewId}-source`}>Source</FieldLabel><DataViewSelect id={`${viewId}-source`} value={source} onChange={event => { const value = event.target.value; importRequest.current += 1; namedByUser.current = false; setSource(value); setImported(null); setConfirmed(false); setName(value === "projects" ? "Projects" : "My table") }} disabled={pending}>
        {!nativeOnly && <><DataViewOption value="projects">Coach House projects</DataViewOption>
        <DataViewOption value="sheets">Linked Google Sheet…</DataViewOption>
        <DataViewOption value="responses">Private form responses…</DataViewOption></>}
        <DataViewOption value="new">New workspace table</DataViewOption>
        <DataViewOption value="import">Import CSV or Excel…</DataViewOption>
        {tables.map(table => <DataViewOption key={table.id} value={table.id}>{table.name}</DataViewOption>)}
      </DataViewSelect></Field>
      <Field><FieldLabel htmlFor={`${viewId}-name`}>View name</FieldLabel><Input size="2xl" id={`${viewId}-name`} name="view-name" autoComplete="off" required maxLength={100} value={name} onChange={event => { namedByUser.current = true; setName(event.target.value) }} /></Field>
    </FieldGroup>
    {source === "sheets" && <DataViewSheetSource value={sheetRange} onChange={setSheetRange} disabled={pending} onError={onError} />}
    {source === "responses" && <Field><FieldLabel htmlFor={`${viewId}-version`}>Response version ID or response page URL</FieldLabel><Input size="2xl" id={`${viewId}-version`} value={versionId} autoComplete="off" onChange={event => setVersionId(event.target.value)} /><p className="text-muted-foreground text-xs">Only this form’s authorized collaborators can access its answers. Workspace ownership does not grant access.</p></Field>}
    {source === "new" && <div className="flex flex-col gap-2"><p className="text-muted-foreground text-xs">Declare columns before creating the table.</p>{columns.map((column, index) => <div key={column.key} className="flex flex-wrap gap-2">
      <Input size="2xl" className="min-w-24 flex-1" aria-label={`Column ${index + 1} name`} value={column.label} maxLength={80} onChange={event => setColumns(current => current.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} />
      <DataViewSelect aria-label={`Column ${index + 1} type`} value={column.type} onChange={event => setColumns(current => current.map((item, position) => position === index ? { ...item, type: event.target.value as DataColumn["type"] } : item))}>
        {(["text", "number", "boolean", "date", "select"] as const).map(type => <DataViewOption key={type} value={type}>{type}</DataViewOption>)}
      </DataViewSelect>
      {column.type === "select" && <Input size="2xl" aria-label={`Column ${index + 1} options, comma separated`} placeholder="First option, second option…" value={column.options.join(",")} onChange={event => setColumns(current => current.map((item, position) => position === index ? { ...item, options: event.target.value.split(",") } : item))} />}
    </div>)}<Button size="lg" color="primary" type="button" variant="outline" disabled={columns.length >= nativeTableColumnLimit || pending} onClick={() => setColumns(current => [...current, { key: `column_${current.length + 1}`, label: `Column ${current.length + 1}`, type: "text", options: [], writable: true }])}>Add column</Button></div>}
    {source === "import" && <Field><FieldLabel htmlFor={`${viewId}-file`}>CSV or Excel file</FieldLabel>
      <Input size="2xl" id={`${viewId}-file`} type="file" accept=".csv,.xlsx" disabled={pending}
        onChange={event => { void readFile(event.target.files?.[0]) }} />
      {imported && <div className="text-muted-foreground text-xs">
        {imported.sheets.map(sheet => <p key={sheet.name}>{sheet.name} · {sheet.table.rows.length} rows · {sheet.table.columns.length} columns</p>)}
        <p>{imported.excel ? "Each worksheet becomes a tab. Cells import as text using stored values." : "All imported columns are editable text."}</p>
      </div>}
    </Field>}
    {(source === "new" || source === "import") && <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={confirmed} onCheckedChange={value => setConfirmed(value === true)} />I approve this workspace’s existing member audience for this table.</label>}
    {source !== "responses" && source !== "sheets" && <p className="text-muted-foreground text-xs">Workspace owners, admins and staff can edit; other authorized workspace members can read. Tables are private. Views share source records, and hiding a column does not change access.</p>}
    <Button size="lg" color="primary" type="submit" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending}>{pending ? "Creating…" : "Create saved view"}</Button>
    {onCancel && <Button size="lg" color="primary" variant="ghost" type="button" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending} onClick={() => { if (!pending) onCancel() }}>Cancel new table</Button>}
    </fieldset>
  </form>
}
