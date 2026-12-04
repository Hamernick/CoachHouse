"use client"

import { useState } from "react"
import ArrowDownUp from "lucide-react/dist/esm/icons/arrow-down-up"
import Columns3 from "lucide-react/dist/esm/icons/columns-3"
import Download from "lucide-react/dist/esm/icons/download"
import Filter from "lucide-react/dist/esm/icons/filter"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import Upload from "lucide-react/dist/esm/icons/upload"
import Plus from "lucide-react/dist/esm/icons/plus"
import { ParticleButton as Button, ParticleCheckbox as Checkbox, ParticleInput as Input } from "@/components/ui/particle-ui"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DataViewSelect, DataViewOption } from "./data-view-select"
import type { DataColumn, DataViewConfig } from "../lib/schema"

const regularControl = "h-9 min-w-0 max-w-full whitespace-normal [@media(pointer:coarse)]:min-h-11"
const popover = "nodrag nopan nowheel flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-3"
type ViewDraft = { config: DataViewConfig; revision: number }

export function DataViewToolbar({ compact = false, columns, config, revision, editable, blocked, exporting, onAddRow, onImport, onExport, onDirty, onSave, sheetUrl }: {
  compact?: boolean
  columns: DataColumn[]
  config: DataViewConfig
  revision: number
  editable: boolean
  blocked: boolean
  exporting: boolean
  onAddRow?: () => void
  onImport?: () => void
  onExport?: () => void
  sheetUrl?: string
  onDirty: (dirty: boolean) => void
  onSave: (config: DataViewConfig, revision: number) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<ViewDraft | null>(null)
  const control = compact ? "h-7 min-w-0 gap-1.5 rounded px-2 text-xs data-[active=true]:bg-accent data-[active=true]:text-accent-foreground [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11" : regularControl
  const label = compact ? "max-sm:sr-only" : undefined
  const variant = compact ? "ghost" : "outline"
  const value = draft?.config ?? config
  const stale = draft !== null && draft.revision !== revision
  const queryable = columns.filter(column => column.queryable !== false)
  const change = (next: DataViewConfig) => {
    const modified = JSON.stringify(next) !== JSON.stringify(config)
    setDraft(modified ? { config: next, revision: draft?.revision ?? revision } : null)
    onDirty(modified)
  }

  if (!editable && !onExport && !sheetUrl) return null

  return (
    <div role="group" aria-label="Table toolbar" className={compact ? "flex shrink-0 flex-wrap items-center gap-x-0.5 gap-y-1 border-b bg-muted/30 px-2 py-1" : "flex flex-wrap items-center gap-2"}>
      {onImport && <Button type="button" title="Import CSV" size="md" color="secondary" variant={variant} className={control} disabled={blocked} onClick={onImport}><Upload aria-hidden /><span className={label}>Import CSV</span></Button>}
      {editable && <>
        <Popover>
          <PopoverTrigger asChild>
            <Button title="Columns" type="button" size="md" color="secondary" variant={variant} className={control} disabled={blocked}>
              <Columns3 aria-hidden /><span className={label}>Columns</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className={popover}>
            <fieldset className="flex min-w-0 flex-col gap-1" disabled={blocked}>
              <legend className="mb-2 text-sm font-medium">Visible columns</legend>
              {columns.map(column => {
                const selected = value.columns.includes(column.key)
                return <label key={column.key} className="flex min-h-8 items-center gap-2 text-sm [@media(pointer:coarse)]:min-h-11">
                  <Checkbox checked={selected} disabled={blocked || (selected && value.columns.length === 1)} onCheckedChange={checked => change({
                    ...value, columns: checked === true ? [...value.columns, column.key] : value.columns.filter(key => key !== column.key),
                  })} />
                  <span className="min-w-0 break-words">{column.label}</span>
                </label>
              })}
            </fieldset>
          </PopoverContent>
        </Popover>
        {queryable.length > 0 && <>
          <Popover>
            <PopoverTrigger asChild>
              <Button title="Sort" type="button" size="md" color="secondary" variant={variant} className={control} disabled={blocked}>
                <ArrowDownUp aria-hidden /><span className={label}>Sort</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className={popover}>
              <DataViewSelect aria-label="Sort column" value={value.sort.column} disabled={blocked} onChange={event => change({ ...value, sort: { ...value.sort, column: event.target.value } })}>
                {queryable.map(column => <DataViewOption key={column.key} value={column.key}>{column.label}</DataViewOption>)}
              </DataViewSelect>
              <DataViewSelect aria-label="Sort direction" value={value.sort.direction} disabled={blocked} onChange={event => change({ ...value, sort: { ...value.sort, direction: event.target.value as "asc" | "desc" } })}>
                <DataViewOption value="asc">Ascending</DataViewOption>
                <DataViewOption value="desc">Descending</DataViewOption>
              </DataViewSelect>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button title={value.filter ? "Filter active" : "Filter"} data-active={Boolean(value.filter)} type="button" size="md" color="secondary" variant={variant} className={control} disabled={blocked}>
                <Filter aria-hidden /><span className={label}>Filter</span>{value.filter && <span className="sr-only"> active</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className={popover}>
              <DataViewSelect aria-label="Filter column" value={value.filter?.column ?? ""} disabled={blocked} onChange={event => change({
                ...value, filter: event.target.value ? { column: event.target.value, value: value.filter?.value ?? "" } : null,
              })}>
                <DataViewOption value="">No filter</DataViewOption>
                {queryable.map(column => <DataViewOption key={column.key} value={column.key}>{column.label} contains</DataViewOption>)}
              </DataViewSelect>
              {value.filter && <Input aria-label="Filter contains" placeholder="Contains…" value={value.filter.value} maxLength={120} disabled={blocked}
                onChange={event => { if (value.filter) change({ ...value, filter: { ...value.filter, value: event.target.value } }) }} />}
            </PopoverContent>
          </Popover>
        </>}
        {draft && <>
          <Button type="button" size="md" color="primary" className={control} disabled={blocked || stale} onClick={async () => {
            if (await onSave(draft.config, draft.revision)) { setDraft(null); onDirty(false) }
          }}>Save view</Button>
          <Button type="button" size="md" color="secondary" variant="ghost" className={control} disabled={blocked} onClick={() => { setDraft(null); onDirty(false) }}>Cancel</Button>
        </>}
      </>}
      {(onAddRow || onExport || sheetUrl) && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
        {sheetUrl && <a className="text-sm underline underline-offset-4" href={sheetUrl} target="_blank" rel="noopener noreferrer">Open in Sheets</a>}
        {onExport && <Button title="Export CSV" type="button" size="md" color="secondary" variant={variant} className={control} disabled={blocked || Boolean(draft)} aria-busy={exporting} onClick={onExport}>
          {exporting ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download aria-hidden />}<span className={label}>Export CSV</span>
        </Button>}
        {onAddRow && <Button title="Add row" type="button" size="md" color="secondary" variant={variant} className={control} disabled={blocked || Boolean(draft)} onClick={onAddRow}><Plus aria-hidden /><span className={label}>Add row</span></Button>}
      </div>}
      {editable && stale && <div className="flex w-full flex-wrap items-center gap-2">
        <p role="status" className="text-muted-foreground text-sm">Saved view changed. Your draft is still here.</p>
        <Button type="button" size="md" color="secondary" variant="ghost" disabled={blocked} onClick={() => { if (draft) setDraft({ ...draft, revision }) }}>Use latest view revision</Button>
      </div>}
    </div>
  )
}
