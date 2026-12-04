"use client"

import { useRef, useState, type DragEvent } from "react"
import { ChevronRight, FilePlus2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"
import { cn } from "@/lib/utils"
import { ReviewFilePicker } from "./review-file-picker"
import { TaskDocumentLabel } from "./task-document-label"

export type DraftTaskDocument = { id: string; file: File }

export function TaskCreatorDocuments({ scope, documents, disabled, add, remove }: {
  scope: DocumentLibraryScope
  documents: DraftTaskDocument[]
  disabled: boolean
  add: (files: File[]) => void
  remove: (id: string) => void
}) {
  const [picking, setPicking] = useState(false)
  const [dragging, setDragging] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const dragDepth = useRef(0)

  function dragFiles(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  return <section aria-label="Documents"
    className={cn("rounded-2xl border border-dashed border-border", dragging && "border-ring bg-accent ring-2 ring-ring/30")}
    onDragEnter={event => {
      if (dragFiles(event) && !disabled) {
        dragDepth.current += 1
        setDragging(true)
      }
    }}
    onDragOver={event => { if (dragFiles(event)) event.dataTransfer.dropEffect = disabled ? "none" : "copy" }}
    onDragLeave={event => {
      if (dragFiles(event)) {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }
    }}
    onDrop={event => {
      if (!dragFiles(event)) return
      dragDepth.current = 0
      setDragging(false)
      if (!disabled) add(Array.from(event.dataTransfer.files))
    }}>
    <Popover open={picking} onOpenChange={setPicking}>
      <PopoverTrigger asChild>
        <Button ref={trigger} type="button" variant="ghost" aria-label="Add documents"
          className="h-11 w-full justify-start gap-3 rounded-[inherit] px-3 text-sm font-normal" disabled={disabled}>
          <FilePlus2 aria-hidden />
          Add documents
          <span className="ml-auto hidden text-xs text-muted-foreground [@media(pointer:fine)]:inline">
            {dragging ? "Release to add" : "or drop files"}
          </span>
          <ChevronRight aria-hidden className="ms-auto opacity-50 [@media(pointer:fine)]:ms-0" />
        </Button>
      </PopoverTrigger>
      {picking && <PopoverContent align="end" aria-label="Choose documents" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
        <ReviewFilePicker scope={scope} onFile={file => { add([file]); setPicking(false) }}
          onUpload={() => { upload.current?.click(); setPicking(false) }} />
      </PopoverContent>}
    </Popover>
    {documents.length > 0 && <ul aria-label="Attached documents" className="divide-y divide-border/60 border-t">
      {documents.map(({ id, file }) => <li key={id} className="flex min-h-11 min-w-0 items-center gap-2 py-1 ps-3 pe-1">
        <TaskDocumentLabel file={file} />
        <Button type="button" variant="ghost" size="icon" aria-label={"Remove " + file.name}
          className="size-9 shrink-0 text-muted-foreground [@media(pointer:coarse)]:size-11" disabled={disabled}
          onClick={() => {
            remove(id)
            trigger.current?.focus()
          }}><X aria-hidden /></Button>
      </li>)}
    </ul>}
    <input ref={upload} hidden type="file" multiple onChange={event => {
      if (!disabled) add(Array.from(event.currentTarget.files ?? []))
      event.currentTarget.value = ""
    }} />
  </section>
}
