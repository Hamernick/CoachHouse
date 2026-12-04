"use client"

import { useState } from "react"
import { FileText, Search, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { LibraryItem } from "./documents-library-items"

export function WorkspaceFilePickerList({ files, loading, busy, error, onPick, onUpload, uploading, onDrive, drivePending }: {
  files: LibraryItem[]
  loading?: boolean
  busy: boolean
  error: string
  onPick: (file: LibraryItem) => Promise<void>
  uploading?: boolean
  onUpload?: () => void
  onDrive?: () => void
  drivePending?: boolean
}) {
  const [query, setQuery] = useState("")
  const matches = files.filter(file => file.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <>
    <div className="relative border-b">
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label="Search workspace files" placeholder="Search workspace files…" value={query}
        onChange={event => setQuery(event.target.value)} className="h-10 rounded-none border-0 ps-9 shadow-none focus-visible:ring-inset" />
    </div>
    <ul aria-label="Workspace files" className="max-h-64 overflow-y-auto overscroll-contain p-1">
      {matches.map(file => <li key={file.id}>
        <Button type="button" variant="ghost" size="sm" disabled={busy} className="w-full justify-start"
          onClick={() => void onPick(file)}>
          <FileText aria-hidden /><span className="truncate">{file.name}</span>
        </Button>
      </li>)}
      {!matches.length && <li role="status" className="px-3 py-4 text-sm text-muted-foreground">
        {loading ? "Loading files…" : query.trim() ? "No matching files." : "No workspace files available."}
      </li>}
    </ul>
    {error && <p role="alert" className="px-3 pb-2 text-sm text-destructive">{error}</p>}
    {(onUpload || onDrive) && <div className="flex flex-wrap justify-between gap-1 border-t p-1">
      {onUpload && <Button type="button" variant="ghost" size="sm" disabled={busy || uploading}
        onClick={onUpload}><Upload aria-hidden />Upload files</Button>}
      {onDrive && <Button type="button" variant="ghost" size="sm" disabled={busy || drivePending}
        onClick={onDrive}>Add from Google Drive</Button>}
    </div>}
  </>
}
