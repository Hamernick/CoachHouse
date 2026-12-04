"use client"

import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react"
import { useParticleLibraryDropTarget } from "@/features/workspace-particles/client"
import { WORKSPACE_LIBRARY_ENTRY_TYPE } from "@/lib/workspace/library-entry-drag"
import { postDocumentFolderCommand } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-folders"
import type { DashboardFileScope } from "./use-dashboard-file-selection"
import { captureDashboardDrop, importDashboardFolders, isDroppedFolder, type DroppedEntry } from "./import-dashboard-folders"
import { toast } from "@/lib/toast"

import { CANVAS_FILE_DROP } from "./workspace-canvas-file-drop"

type Options = {
  ref: RefObject<HTMLElement | null>
  enabled: boolean
  scope: DashboardFileScope
  foldersEditable: boolean
  revalidateFolders: () => void
  availableIds: ReadonlySet<string>
  add: (ids: string[]) => void
  library: {
    canUpload?: boolean
    uploadFiles?: (files: File[], coreSectionId?: string, feedbackId?: string) => Promise<string[] | undefined>
  }
}

export function useDashboardFileDrop({ ref, enabled, availableIds, add, library, scope, foldersEditable, revalidateFolders }: Options) {
  const [uploading, setUploading] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(false)
  const active = useRef({ availableIds, add })
  active.current = { availableIds, add }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  function pin(id?: string) {
    if (!id || !active.current.availableIds.has(id)) return false
    active.current.add([id])
    return true
  }

  useParticleLibraryDropTarget(ref, item => pin(item.libraryFile?.id), enabled,
    item => Boolean(item.libraryFile && availableIds.has(item.libraryFile.id)))
  useEffect(() => {
    if (!enabled || !ref.current) return
    const element = ref.current
    function receive(event: Event) {
      if (!(event instanceof CustomEvent) || !active.current.availableIds.has(event.detail?.id)) return
      if (event.detail.commit) pin(event.detail.id)
      event.preventDefault()
    }
    element.addEventListener(CANVAS_FILE_DROP, receive)
    return () => element.removeEventListener(CANVAS_FILE_DROP, receive)
  }, [enabled, ref])

  function accepts(event: DragEvent) {
    const types = event.dataTransfer.types
    return enabled && (types.includes(WORKSPACE_LIBRARY_ENTRY_TYPE) || types.includes("Files"))
  }
  async function upload(files: File[]) {
    if (!library.canUpload || !library.uploadFiles) { toast.error("File uploads are unavailable for this workspace."); return }
    if (pending.current) { toast.error("Wait for the current upload to finish."); return }
    if (!files.length) return
    pending.current = true
    setUploading(true)
    try {
      const ids = await library.uploadFiles(files)
      if (ids?.length && mounted.current) active.current.add(ids.map(id => "uploaded:" + id))
    } finally {
      pending.current = false
      if (mounted.current) setUploading(false)
    }
  }
  async function importFolders(entries: DroppedEntry[]) {
    if (pending.current) { toast.error("Wait for the current upload to finish."); return }
    pending.current = true
    setUploading(true)
    const id = String(toast.loading("Importing dropped items…"))
    try {
      const result = await importDashboardFolders(entries, {
        active: () => mounted.current,
        async write(command) {
          if (!foldersEditable) throw new Error("You need permission to edit workspace folders.")
          const response = await postDocumentFolderCommand(scope, scope.workspaceCanvasId ?? "default", command)
          if (!response.ok) {
            const payload = await response.json().catch(() => null)
            throw new Error(payload?.error ?? "Folder change failed.")
          }
        },
        async upload(file) {
          if (!library.canUpload || !library.uploadFiles) throw new Error("File uploads are unavailable for this workspace.")
          return (await library.uploadFiles([file], undefined, id))?.[0]
        },
      })
      if (!mounted.current) { toast.dismiss(id); return }
      if (result.folders) revalidateFolders()
      if (result.pinned.length) active.current.add(result.pinned)
      const counts = `${result.folders} folder${result.folders === 1 ? "" : "s"} created, ${result.files} file${result.files === 1 ? "" : "s"} uploaded.`
      if (result.errors.length) {
        const unfiled = result.unfiled ? ` ${result.unfiled} uploaded file${result.unfiled === 1 ? " remains" : "s remain"} in the library outside the intended folder.` : ""
        toast.error(counts, { id, description: `${result.errors.length} import issue${result.errors.length === 1 ? "" : "s"}. ${result.errors[0]}${unfiled}` })
      } else toast.success(counts, { id })
    } finally {
      pending.current = false
      if (mounted.current) setUploading(false)
    }
  }
  return {
    uploading,
    upload,
    dropProps: {
      "data-dashboard-file-drop": enabled ? "true" : undefined,
      onDragOver(event: DragEvent) {
        if (!accepts(event)) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = "copy"
        event.currentTarget.setAttribute("data-library-drag-over", "true")
      },
      onDragLeave(event: DragEvent) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          event.currentTarget.removeAttribute("data-library-drag-over")
      },
      onDrop(event: DragEvent) {
        if (!accepts(event)) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.removeAttribute("data-library-drag-over")
        const transfer = event.dataTransfer
        if (transfer.types.includes(WORKSPACE_LIBRARY_ENTRY_TYPE)) {
          if (!pin(transfer.getData(WORKSPACE_LIBRARY_ENTRY_TYPE))) toast.error("This item is unavailable in this workspace.")
          return
        }
        const dropped = captureDashboardDrop(transfer)
        if (dropped.some(isDroppedFolder)) void importFolders(dropped)
        else void upload(Array.from(transfer.files))
      },
    },
  }
}
