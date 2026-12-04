"use client"

import { useRef, useState } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { WorkspaceFilePickerList } from "./workspace-file-picker-list"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ORGANIZATION_DOCUMENT_ACCEPT } from "@/lib/organization/document-storage"
import type { LibraryItem } from "./documents-library-items"

type Props = {
  files: LibraryItem[]
  busy: boolean
  error: string
  clearError: () => void
  onAdd: (id: string) => Promise<boolean>
  onUpload?: (files: File[]) => void
  uploading: boolean
  onDrive?: () => void
  drivePending?: boolean
}

export function EmptyFolderFilePicker({ files, busy, error, clearError, onAdd, onUpload, uploading, onDrive, drivePending }: Props) {
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  return <>
    <Popover open={open} onOpenChange={next => {
      if (next) clearError()
      setOpen(next)
    }}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline"><Plus aria-hidden />Add files</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Add files to folder" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
        <WorkspaceFilePickerList files={files} busy={busy} error={error}
          onPick={async file => { if (await onAdd(file.id)) setOpen(false) }}
          onUpload={onUpload ? () => { input.current?.click(); setOpen(false) } : undefined}
          uploading={uploading}
          onDrive={onDrive ? () => { setOpen(false); onDrive() } : undefined} drivePending={drivePending} />
      </PopoverContent>
    </Popover>
    {onUpload && <input ref={input} type="file" hidden multiple accept={ORGANIZATION_DOCUMENT_ACCEPT} onChange={event => {
      const selected = Array.from(event.currentTarget.files ?? [])
      event.currentTarget.value = ""
      if (selected.length) onUpload(selected)
    }} />}
  </>
}
