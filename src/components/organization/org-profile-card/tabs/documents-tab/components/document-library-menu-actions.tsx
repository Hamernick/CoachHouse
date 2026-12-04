"use client"

import { useEffect, useRef, useState } from "react"
import { Bookmark, BookmarkMinus, Pencil } from "lucide-react"
import { useWorkspaceWindowHeaderActive } from "@/components/workspace/workspace-window-header-slots"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { toast } from "@/lib/toast"
import type { DocumentFolders } from "../hooks/use-document-folders"
import type { LibraryItem } from "./documents-library-items"

export function FavoriteMenuItem({ controller, id }: { controller: DocumentFolders; id: string }) {
  const active = controller.library.data?.favorites.includes(id)
  const Icon = active ? BookmarkMinus : Bookmark
  return <DropdownMenuItem disabled={controller.busy} onSelect={async () => {
    if (!await controller.save({ action: "favorite", item: id, enabled: !active })) toast.error("Could not update Favorites.")
  }}><Icon aria-hidden />{active ? "Remove from Favorites" : "Add to Favorites"}</DropdownMenuItem>
}

export function fileMenuExtras(controller: DocumentFolders | undefined, file: LibraryItem, editable: boolean, rename: (id: string) => void) {
  if (!controller?.library.data || file.deleted || file.driveDocument && file.driveDocument.status !== "available") return undefined
  return <>
    {editable && controller.library.data.canEdit && <DropdownMenuItem onSelect={() => rename(file.id)}><Pencil aria-hidden />Rename</DropdownMenuItem>}
    <FavoriteMenuItem controller={controller} id={file.id} />
  </>
}

export function RenameLibraryFileDialog({ controller, file, close }: { controller: DocumentFolders; file: LibraryItem; close: () => void }) {
  const [name, setName] = useState(file.name)
  const [previous] = useState(controller.library.data?.aliases[file.id] ?? null)
  return <Dialog open onOpenChange={open => { if (!open && !controller.busy) close() }}>
    <DialogContent><DialogHeader><DialogTitle>Rename file</DialogTitle><DialogDescription>Choose the name shown in this workspace.</DialogDescription></DialogHeader>
      <form className="grid gap-4" onSubmit={async event => {
        event.preventDefault()
        if (await controller.save({ action: "rename_file", item: file.id, name: name.trim(), previous })) close()
      }}>
        <label className="grid gap-1">File name<Input autoFocus required maxLength={255} value={name} onChange={e => setName(e.target.value)} /></label>
        {controller.error && <p role="alert">{controller.error}</p>}
        <DialogFooter><Button type="button" variant="ghost" disabled={controller.busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!name.trim() || controller.busy}>Save name</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function useLibraryDownloads(controller: DocumentFolders | undefined, files: LibraryItem[]) {
  const active = useWorkspaceWindowHeaderActive()
  const requests = useRef(new Map<string, AbortController>())
  const organizationId = controller?.scope.organizationId
  useEffect(() => {
    const pending = requests.current
    const cancel = () => { for (const request of pending.values()) request.abort(); pending.clear() }
    const unsubscribe = organizationId && subscribeWorkspaceAccessChanged(organizationId, cancel)
    window.addEventListener("pagehide", cancel)
    return () => { cancel(); if (unsubscribe) unsubscribe(); window.removeEventListener("pagehide", cancel) }
  }, [organizationId, active])
  return async (target: LibraryItem | string) => {
    if (!controller || !active) return
    const key = typeof target === "string" ? target : target.id
    if (requests.current.has(key)) return
    const request = new AbortController()
    requests.current.set(key, request)
    const notice = toast.loading("Preparing download…")
    try {
      const { downloadLibraryFile, downloadLibraryFolder } = await import("./document-library-download")
      if (typeof target === "string") await downloadLibraryFolder(target, files, controller.scope, controller.canvas, request.signal)
      else await downloadLibraryFile(target, controller.scope, request.signal)
      toast.dismiss(notice)
    } catch (error) {
      if (request.signal.aborted) toast.dismiss(notice)
      else toast.error(error instanceof Error ? error.message : "Download failed.", { id: notice })
    } finally { if (requests.current.get(key) === request) requests.current.delete(key) }
  }
}
