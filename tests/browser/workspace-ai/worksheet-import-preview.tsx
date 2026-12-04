import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import FileSpreadsheet from "lucide-react/dist/esm/icons/file-spreadsheet"
import Upload from "lucide-react/dist/esm/icons/upload"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { WorkspaceDataViewsPanel } from "@/features/workspace-data-views/components/workspace-data-views-panel"
import { BudgetSheet } from "@/features/workspace-data-views/components/budget-sheet"
import { DataViewOption, DataViewSelect } from "@/features/workspace-data-views/components/data-view-select"
import { emptyChoices, fallCsv, followUpCsv, readSampleSheet, reviewImport, type Choices, type ImportMode, type SampleSheet } from "./worksheet-import-sample"
import "@/app/globals.css"

function ImportReview({ source, file, onClose, onSave }: {
  source: SampleSheet; file: SampleSheet; onClose: () => void; onSave: (sheet: SampleSheet, isNew: boolean) => void
}) {
  const [mode, setMode] = useState<ImportMode>("new")
  const [key, setKey] = useState("")
  const [choices, setChoices] = useState<Choices>(emptyChoices)
  const [confirmed, setConfirmed] = useState(false)
  const review = reviewImport(source, file, mode, key, choices)
  const keys = source.columns.filter(col => file.columns.some(incoming => incoming.label === col.label))
  function apply() {
    if (!confirmed || !review.ready) return
    onSave(mode === "new" ? { ...file, id: crypto.randomUUID() } : { ...source, rows: review.rows }, mode === "new")
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-h-[90dvh] gap-0 overflow-y-auto p-0 sm:max-w-md">
      <DialogHeader className="gap-1 border-b px-5 py-4 text-left">
        <DialogTitle>Import CSV</DialogTitle>
        <DialogDescription className="break-words">{file.name}.csv · {file.rows.length} rows · {file.columns.length} columns</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 px-5 py-4">
        <div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Active sheet</span><span className="font-medium">{source.name}</span></div>
        <RadioGroup aria-label="Import action" value={mode} onValueChange={value => {
          setMode(value as ImportMode); setChoices(emptyChoices); setConfirmed(false)
        }} className="gap-0 overflow-hidden rounded-lg border">
          {([["new", "New sheet"], ["append", "Append rows"], ["merge", "Merge by column"]] as const).map(([value, title]) =>
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 border-b px-3 text-sm last:border-b-0 hover:bg-muted/50">
              <RadioGroupItem value={value} />{title}
            </label>)}
        </RadioGroup>
        {mode === "new" && <p className="text-sm">Create a <strong>{file.name}</strong> tab beside {source.name}.</p>}
        {mode === "append" && !review.error && <p className="text-sm">Add {review.added} rows to <strong>{source.name}</strong> ({source.rows.length} → {review.rows.length}).</p>}
        {mode === "merge" && <Field>
          <FieldLabel htmlFor="merge-key">Which column should identify matching rows?</FieldLabel>
          <DataViewSelect id="merge-key" value={key} onChange={event => { setKey(event.target.value); setChoices(emptyChoices); setConfirmed(false) }}>
            <DataViewOption value="">Choose column</DataViewOption>
            {keys.map(col => <DataViewOption key={col.key} value={col.key}>{col.label}</DataViewOption>)}
          </DataViewSelect>
        </Field>}
        {mode === "merge" && key && !review.error && <>
          <p className="text-sm text-muted-foreground">{review.matched} matched · {review.added} new{review.skipped > 0 && " · " + review.skipped + " skipped"}</p>
          {review.rowChoices.map(c => <Field key={c.index}>
            <FieldLabel htmlFor={"row-" + c.index}>File row {c.index + 1} · {c.key || "Empty match value"}</FieldLabel>
            <DataViewSelect id={"row-" + c.index} value={choices.targets[c.index] ?? ""} onChange={event => {
              setChoices({targets: {...choices.targets, [c.index]: event.target.value}, values: {}}); setConfirmed(false)
            }}>
              <DataViewOption value="">Choose row</DataViewOption>
              {c.candidates.map(i => <DataViewOption key={i} value={String(i)}>Row {i + 1} · {Object.values(review.rows[i]).filter(Boolean).slice(0, 3).join(" · ")}</DataViewOption>)}
              <DataViewOption value="skip">Skip row</DataViewOption>
            </DataViewSelect>
          </Field>)}
          {review.valueChoices.map(c => <fieldset key={c.id} className="space-y-1 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">{c.column} · {c.keyValue}</legend>
            <RadioGroup aria-label={c.column + " conflict for " + c.keyValue} value={choices.values[c.id] ?? ""} onValueChange={value => {
              setChoices({...choices, values: {...choices.values, [c.id]: value}}); setConfirmed(false)
            }}>
              {[["saved", "Keep saved value", c.saved], ["incoming", "Use incoming value", c.incoming]].map(([value, label, cell]) =>
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><RadioGroupItem value={value} /><span className="min-w-0 break-words">{label}<span className="block text-muted-foreground">{cell}</span></span></label>)}
            </RadioGroup>
          </fieldset>)}
        </>}
        {review.error && <p role="alert" className="text-sm text-destructive">{review.error}</p>}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-t pt-3 text-sm"><Checkbox checked={confirmed}
          onCheckedChange={value => setConfirmed(value === true)} /><span>Share the imported rows with this sample workspace’s members.</span></label>
      </div>
      <DialogFooter className="m-0 border-t px-5 py-3">
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!review.ready || !confirmed} onClick={apply}>
          {mode === "new" ? "Create sheet" : mode === "append" ? "Append rows" : "Apply merge"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function WorksheetPreview() {
  const [sheets, setSheets] = useState(() => [readSampleSheet("Fall event.csv", fallCsv)])
  const [active, setActive] = useState(0)
  const [file, setFile] = useState<SampleSheet | null>(() => location.hash === "#review" ? readSampleSheet("Follow-up.csv", followUpCsv) : null)
  const [error, setError] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const readTicket = useRef(0)
  const sheet = sheets[active]
  async function readFile(files: FileList | null) {
    const ticket = ++readTicket.current
    if (!files?.length) return
    try {
      if (files.length !== 1 || !/\.csv$/i.test(files[0].name) || files[0].size > 1_000_000) throw Error("Choose one CSV file up to 1 MB.")
      const parsed = readSampleSheet(files[0].name, await files[0].text())
      if (ticket === readTicket.current) { setError(""); setFile(parsed) }
    } catch (e) { if (ticket === readTicket.current) setError(e instanceof Error ? e.message : "Could not read the CSV.") }
  }
  return <main className="flex h-dvh min-w-0 flex-col bg-background text-foreground"
    onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault() }}
    onDrop={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); if (!file) void readFile(e.dataTransfer.files) } }}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
      <div><h1 className="text-base font-medium">Event leads</h1><p className="text-xs text-muted-foreground">Sample workbook · reload to reset</p></div>
      <div className="flex items-center gap-1">
        <input type="file" accept=".csv" ref={input} aria-label="Choose CSV" hidden onChange={e => { void readFile(e.target.files); e.target.value = "" }} />
        <Button size="sm" variant="ghost" onClick={() => input.current?.click()}><Upload aria-hidden />Choose CSV</Button>
        <Button size="sm" variant="outline" onClick={() => { readTicket.current++; setError(""); setFile(readSampleSheet("Follow-up.csv", followUpCsv)) }}>
          <FileSpreadsheet aria-hidden />Try sample CSV
        </Button>
      </div>
    </header>
    {error && <p role="alert" className="px-4 py-2 text-sm text-destructive">{error}</p>}
    <div className="min-h-0 flex-1 overflow-auto"><BudgetSheet key={sheet.id} title={sheet.name} columns={sheet.columns} rows={sheet.rows} fillWindow /></div>
    <nav aria-label="Workbook sheets" className="flex shrink-0 items-center gap-1 overflow-x-auto border-t bg-muted/30 px-2 py-1">
      {sheets.map((tab,i) => <Button key={tab.id} variant={active === i ? "secondary" : "ghost"} size="sm" aria-current={active === i ? "page" : undefined} onClick={() => setActive(i)}>{tab.name}</Button>)}
    </nav>
    {file && <ImportReview key={file.id} source={sheet} file={file} onClose={() => setFile(null)} onSave={(next, isNew) => {
      if (isNew) {
        let name = next.name
        for (let suffix = 2; sheets.some(tab => tab.name === name); suffix++) name = next.name + " (" + suffix + ")"
        setSheets([...sheets, {...next, name}]); setActive(sheets.length)
      } else setSheets(sheets.map((tab,i) => i === active ? next : tab))
      setFile(null)
    }} />}
  </main>
}

createRoot(document.getElementById("root")!).render(new URLSearchParams(location.search).has("saved") ?
  <WorkspaceDataViewsPanel organizationId="10000000-0000-4000-8000-000000000001" viewId="10000000-0000-4000-8000-000000000101" canvasId="default" /> : <WorksheetPreview />)
