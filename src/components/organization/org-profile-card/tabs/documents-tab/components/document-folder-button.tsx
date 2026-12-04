"use client"

import { WORKSPACE_LIBRARY_ENTRY_TYPE } from "@/lib/workspace/library-entry-drag"
import { useRef, useState, type DragEvent, type ReactNode } from "react"
import { tileCaption } from "./document-tile"
import { FolderDocumentsFinder } from "@openai/apps-sdk-ui/components/Icon"
import { Button } from "@/components/ui/button"
import { useParticleLibraryDropTarget } from "@/features/workspace-particles/client"
import { cn } from "@/lib/utils"
import { toast } from "@/lib/toast"

export function DocumentFolderButton({ name, open, dragType, onFile, breadcrumb, tile, list, folderId }: {
  folderId?: string
  list?: boolean
  tile?: ReactNode
  breadcrumb?: boolean
  name: string
  open: () => void
  dragType: string
  onFile?: (id: string) => Promise<boolean>
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false)
  async function file(id: string) {
    if (!onFile || !id) return false
    const saved = await onFile(id)
    if (saved) toast.success(`File moved to ${name}.`)
    else toast.error(`Could not move the file to ${name}.`)
    return saved
  }
  useParticleLibraryDropTarget(button, item => item.libraryFile?.type === dragType && onFile
    ? file(item.libraryFile.id) : false, Boolean(onFile))
  function accepts(event: DragEvent) {
    return onFile && event.dataTransfer.types.includes(dragType)
  }
  return <Button ref={button} type="button" variant={tile || list ? "ghost" : breadcrumb ? "link" : "outline"} size={breadcrumb ? "sm" : "default"} onClick={open}
    draggable={Boolean(folderId)} onDragStart={event => {
      if (!folderId) return
      event.dataTransfer.effectAllowed = "copy"
      event.dataTransfer.setData(WORKSPACE_LIBRARY_ENTRY_TYPE, "folder:" + folderId)
    }}
    aria-label={name} title={name}
    className={cn(tile ? "group/folder h-auto w-full min-w-0 flex-col gap-0 rounded-2xl p-0 text-foreground hover:bg-transparent dark:hover:bg-transparent"
      : list ? "absolute inset-0 z-0 h-full w-full justify-start rounded-xl p-0 hover:bg-transparent dark:hover:bg-transparent data-[library-drag-over=true]:bg-accent" : "data-[library-drag-over=true]:border-primary data-[library-drag-over=true]:bg-accent")}
    data-library-drag-over={over || undefined}
    onDragOver={event => {
      if (!accepts(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
      setOver(true)
    }}
    onDragLeave={() => setOver(false)}
    onDrop={event => {
      setOver(false)
      if (!accepts(event)) return
      event.preventDefault()
      event.stopPropagation()
      void file(event.dataTransfer.getData(dragType))
    }}>
    {tile || null}
    {list ? <span className="sr-only">{name}</span> : tile ? <span className={tileCaption}>
      <FolderDocumentsFinder aria-hidden className="size-4" /><span className="truncate">{name}</span>
    </span> : <>{!breadcrumb && <FolderDocumentsFinder aria-hidden />}<span className="truncate">{name}</span></>}
  </Button>
}
