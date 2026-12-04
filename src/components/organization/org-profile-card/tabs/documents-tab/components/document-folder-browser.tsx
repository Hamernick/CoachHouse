"use client"

import { useRef, useState } from "react"
import { FolderDocumentsFinder } from "@openai/apps-sdk-ui/components/Icon"
import { ArrowLeft, ArrowRight, Download, Ellipsis, FilePlus2, FolderOpen, Pencil, Trash2 } from "lucide-react"
import { DocumentListIdentity, listRow, rowCaption, rowDetail, rowMenu, rowThumbnail } from "./document-list-row"
import { MoveDocumentDialog } from "./move-document-dialog"
import type { DocumentFolder } from "@/lib/organization/document-library-folders"
import { DocumentTileSelect, tileAction, tileMenu } from "./document-tile"
import { cn } from "@/lib/utils"
import { FavoriteMenuItem } from "./document-library-menu-actions"
import { DocumentFolderTilePreview } from "./document-folder-tile-preview"
import { DocumentFolderButton } from "./document-folder-button"
import { DocumentFolderBreadcrumb } from "./document-folder-breadcrumb"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { DocumentFolders } from "../hooks/use-document-folders"
import type { LibraryItem } from "./documents-library-items"
import { canFileInFolder } from "./documents-library-items"

export function DocumentFolderBrowser({ onDownloadFolder, onNavigate, controller, dragType, items, editable, childFolders, selectedIds, onToggle, pending, viewMode, previewItems, organizationId, onAddFromDrive, drivePending }: {
  onDownloadFolder: (id: string) => void; onNavigate?: () => void
  onAddFromDrive?: () => void; drivePending?: boolean
  viewMode: "grid" | "list"; previewItems: LibraryItem[]; organizationId?: string
  dragType: string
  controller: DocumentFolders; items: readonly LibraryItem[]; editable: boolean
  childFolders: DocumentFolder[]; selectedIds: string[]; onToggle: (id: string) => void; pending: boolean
}) {
  const { library, busy, error, openId, open, creating, create, save, clearError } = controller
  const [targetId, setTargetId] = useState<string | null>(null)
  const [mode, setMode] = useState<"rename" | "delete" | "add" | "remove" | null>(null)
  const [editingRevision, setEditingRevision] = useState<number | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [name, setName] = useState("")
  const creationId = useRef<string | null>(null)
  const current = library.data?.folders.find(folder => folder.id === openId)
  const target = targetId ? library.data?.folders.find(folder => folder.id === targetId) : current
  const canEdit = editable && library.data?.canEdit
  const canManage = editable && library.data?.canManage
  function close() { creationId.current = null; setEditingRevision(null); create(false); setMode(null); setTargetId(null); setName(""); setSelected([]); clearError() }
  if (library.error) return <p className="col-span-full" role="status">Folders unavailable. <Button variant="link" onClick={library.refresh}>Retry</Button></p>
  if (!library.data) return null
  const folderList = library.data.folders
  const action = creating ? "create" : target ? mode : null
  function editFolder(folder: DocumentFolder, operation: "rename" | "delete" | "add" | "remove") {
    clearError()
    setTargetId(folder.id)
    setName(folder.name)
    setEditingRevision(folder.revision)
    setSelected([])
    setMode(operation)
  }
  const drop = (destination: string | null) => canEdit && !busy ? async (id: string) => {
    const item = items.find(candidate => candidate.id === id)
    return Boolean(item && canFileInFolder(item)) && controller.move(id, destination)
  } : undefined
  function navigate(id: string | null) { close(); onNavigate?.(); open(id) }
  const picker = action === "add" || action === "remove"
  const options = picker && target ? items.filter(item => canFileInFolder(item) && target.items.includes(item.id) === (action === "remove")) : []
  const title = action === "create" ? "New folder" : action === "rename" ? "Rename folder" : action === "delete" ? "Delete folder" :
    action === "add" ? "Add documents" : "Remove documents"
  async function submit() {
    if (!canEdit || !action) return
    if (action === "create") {
      const folderId = creationId.current ??= crypto.randomUUID()
      if (await save({ action, folderId, name, parentId: openId })) { open(folderId); close() }
    } else if (target) {
      const folderId = target.id
      if (!picker && editingRevision === null) return
      const success = picker ? await save({ action, folderId, items: selected }) :
        action === "delete" ? await save({ action, folderId, revision: editingRevision! }) :
        await save({ action: "rename", folderId, revision: editingRevision!, name })
      if (success) { if (action === "delete" && openId === target.id) open(target.parentId ?? null); close() }
    }
  }
  return <>
    {openId ? <div className="col-span-full flex min-w-0 items-center gap-2">
      <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={current?.parentId ? "Back to parent folder" : "Back to all files"} title={current?.parentId ? "Back to parent folder" : "Back to all files"}
        onClick={() => navigate(current?.parentId ?? null)}><ArrowLeft aria-hidden /></Button>
      {current ? <>
        <DocumentFolderBreadcrumb folders={library.data.folders} current={current} open={navigate} dragType={dragType} drop={drop} />
        {canEdit && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label="Folder actions" title="Folder actions">
              <Ellipsis aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={tileMenu}>
            <DropdownMenuItem onSelect={() => { close(); create(true) }}>New subfolder</DropdownMenuItem>
            {onAddFromDrive && <DropdownMenuItem disabled={drivePending} onSelect={onAddFromDrive}>Add files from Google Drive</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => editFolder(current, "add")}>Add documents</DropdownMenuItem>
            {current.items.length > 0 && <DropdownMenuItem onSelect={() => editFolder(current, "remove")}>Remove documents</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => onDownloadFolder(current.id)}><Download aria-hidden />Download</DropdownMenuItem>
            <FavoriteMenuItem controller={controller} id={"folder:" + current.id} />
            {canManage && <>
              <DropdownMenuItem onSelect={() => controller.startMove("folder:" + current.id)}><ArrowRight aria-hidden />Move to folder</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editFolder(current, "rename")}><Pencil aria-hidden />Rename</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => editFolder(current, "delete")}>Delete folder</DropdownMenuItem>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </> : <p role="status">Folder unavailable.</p>}
    </div> : null}
    {childFolders.length > 0 && <div role="group" aria-label="Folders" className={viewMode === "grid" ? "contents" : "grid"}>
      {childFolders.map(folder => {
        const selected = selectedIds.includes(folder.id)
        const folderItemCount = folderList.filter(child => child.parentId === folder.id).length + folder.items.length
        return <div key={folder.id} data-selected={selected || undefined}
          className={cn("group/card relative min-w-0", viewMode === "list" ? listRow : "flex flex-col")}>
          <DocumentFolderButton folderId={folder.id} list={viewMode === "list"} name={folder.name} open={() => selectedIds.length ? onToggle(folder.id) : navigate(folder.id)} dragType={dragType}
            onFile={drop(folder.id)} tile={viewMode === "grid" && <DocumentFolderTilePreview organizationId={organizationId}
              files={previewItems.filter(item => folder.items.includes(item.id))}
              subfolders={folderList.filter(child => child.parentId === folder.id)} />} />
          {viewMode === "list" && <>
            <span className={cn(rowThumbnail, "border border-border bg-background")}><FolderDocumentsFinder className="size-5" aria-hidden /></span>
            <span className={rowCaption}><span className="truncate text-sm">{folder.name}</span>
              <span className={rowDetail}>{folderItemCount.toLocaleString()} {folderItemCount === 1 ? "item" : "items"}</span>
            </span>
            <DocumentListIdentity />
          </>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" aria-label={`Manage ${folder.name}`}
              className={viewMode === "grid" ? cn(tileAction, "top-1.5 right-1.5") : rowMenu}>
              <Ellipsis aria-hidden />
            </Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={tileMenu}>
              <DropdownMenuItem onSelect={() => navigate(folder.id)}><FolderOpen aria-hidden />Open folder</DropdownMenuItem>
              {canEdit && <DropdownMenuItem onSelect={() => editFolder(folder, "add")}><FilePlus2 aria-hidden />Add documents</DropdownMenuItem>}
              {canManage && <DropdownMenuItem onSelect={() => editFolder(folder, "rename")}><Pencil aria-hidden />Rename</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => onDownloadFolder(folder.id)}><Download aria-hidden />Download</DropdownMenuItem>
              <DropdownMenuSeparator />
              <FavoriteMenuItem controller={controller} id={"folder:" + folder.id} />
              {canManage && <>
                <DropdownMenuItem onSelect={() => { clearError(); controller.startMove("folder:" + folder.id) }}><ArrowRight aria-hidden />Move to folder</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => editFolder(folder, "delete")}><Trash2 aria-hidden />Delete folder</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
          <DocumentTileSelect name={folder.name} selected={selected} onToggle={() => onToggle(folder.id)} disabled={pending} list={viewMode === "list"} />
        </div>
      })}
    </div>}
    {canEdit && controller.movingId && <MoveDocumentDialog key={controller.movingId} controller={controller}
      itemId={controller.movingId} name={folderList.find(f => "folder:" + f.id === controller.movingId)?.name ?? items.find(item => item.id === controller.movingId)?.name ?? "file"} />}
    <Dialog open={Boolean(action && canEdit)} onOpenChange={value => { if (!value && !busy) close() }}>
      <DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle>
        <DialogDescription>{action === "delete" || action === "remove" ? "The original documents stay in your library." :
          "Folder access follows this workspace. Each document keeps its existing permissions."}</DialogDescription></DialogHeader>
        <form onSubmit={event => { event.preventDefault(); void submit() }} className="space-y-4">
          {picker ? <div className="max-h-64 space-y-1 overflow-auto">{options.length ? options.map(item =>
            <label key={item.id} className="flex min-h-9 items-center gap-2">
              <input type="checkbox" checked={selected.includes(item.id)} disabled={busy || (selected.length >= 100 && !selected.includes(item.id))}
                onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
              {item.name}</label>) : <p>No matching documents.</p>}</div> :
            action !== "delete" && <label className="grid gap-1">Folder name<Input autoFocus value={name} maxLength={80} required onChange={event => setName(event.target.value)} /></label>}
          {error && <p role="alert">{error}</p>}
          <DialogFooter><Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
            <Button type="submit" variant={action === "delete" ? "destructive" : "default"} disabled={busy || (picker ? !selected.length : action !== "delete" && !name.trim())}>
              {action === "create" ? "Create folder" : action === "rename" ? "Save name" : title}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>
}
