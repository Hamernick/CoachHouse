"use client"

import { useRef, useState } from "react"
import { ArrowLeft, Check, Ellipsis, Folder, Plus, Upload } from "lucide-react"
import { DashboardFileGridMenu } from "./workspace-dashboard-files-resize-control"
import { DashboardFilePages } from "./workspace-dashboard-file-pages"
import { cn } from "@/lib/utils"
import { PARTICLE_SIZES } from "@/lib/workspace-canvas/particle-presets"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useWorkspaceFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { tileSurface } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-tile"
import { DocumentThumbnail } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-thumbnail"
import { useDashboardFileSelection, type DashboardFileScope } from "./use-dashboard-file-selection"
import { availableFileGrid, defaultFilesSize, type DashboardFilesSize } from "@/features/workspace-particles/dashboard-widgets"
import { DocumentFolderTilePreview } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-folder-tile-preview"
import { useFolderDirectory } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-folders"
import type { DocumentFolder } from "@/lib/organization/document-library-folders"
import { useDashboardFileDrop } from "./use-dashboard-file-drop"

type Entry = { id: string; name: string; file?: LibraryItem; folder?: DocumentFolder }
type FileLibrary = ReturnType<typeof useWorkspaceFileLibrary>
type FilesProps = { density?: DashboardFilesSize; onDensityChange?: (size: DashboardFilesSize) => void; size?: DashboardFilesSize; scope: DashboardFileScope; library?: FileLibrary; onOpen?: (file: LibraryItem, trigger: HTMLButtonElement) => void }

export function DashboardFiles(props: FilesProps) {
  const key = JSON.stringify([props.scope.organizationId, props.scope.userId, props.scope.workspaceCanvasId])
  return props.library ? <FileTiles key={key} {...props} library={props.library} /> : <LibraryFiles key={key} {...props} />
}

function LibraryFiles(props: FilesProps) {
  const library = useWorkspaceFileLibrary(props.scope)
  return <FileTiles {...props} library={library} />
}

function FileTiles({ scope, onOpen, density, onDensityChange, library, size = defaultFilesSize }: FilesProps & { library: FileLibrary }) {
  const [mode, setMode] = useState<"view" | "edit" | "choose">("view")
  const [query, setQuery] = useState("")
  const narrowChooser = size.width <= PARTICLE_SIZES.small.width && mode === "choose"
  const [menuOpen, setMenuOpen] = useState(false)
  const touchMenu = useRef(false)
  const transferMenuFocus = useRef(false)
  const devicePicker = useRef<HTMLInputElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const sorted = [...library.items].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
  const directory = useFolderDirectory(scope, scope.workspaceCanvasId ?? "default")
  const folders = directory.data?.folders ?? []
  const [reveal, setReveal] = useState<{ id: string }>()
  const [folderPath, setFolderPath] = useState<string[]>([])
  const folder = folders.find(entry => entry.id === folderPath.at(-1))
  const entries: Entry[] = [
    ...folders.map(folder => ({ id: "folder:" + folder.id, name: folder.name, folder })),
    ...sorted.map(file => ({ id: file.id, name: directory.data?.aliases[file.id] ?? file.name, file })),
  ]
  const { ids, toggle, move, add } = useDashboardFileSelection(scope, sorted.slice(0, 4).map(file => file.id))
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  const tiles = folder
    ? entries.filter(entry => entry.folder?.parentId === folder.id || folder.items.includes(entry.id))
    : ids.flatMap(id => byId.get(id) ?? [])
  const gridSize = availableFileGrid(size, tiles.length, density)
  const filtered = entries.filter(entry => entry.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const { dropProps, upload, uploading } = useDashboardFileDrop({
    ref: controls, enabled: Boolean(onOpen), scope, foldersEditable: Boolean(directory.data?.canEdit), revalidateFolders: directory.revalidate, availableIds: new Set(byId.keys()), library,
    add(added) {
      add(added)
      if (added[0]) {
        setMode("view")
        setFolderPath([])
        setReveal({ id: added[0] })
      }
    },
  })

  function renderThumbnail(entry: Entry) {
    if (entry.folder) {
      const { id, items } = entry.folder
      return <DocumentFolderTilePreview files={library.items.filter(file => items.includes(file.id))}
        subfolders={folders.filter(child => child.parentId === id)} organizationId={scope.organizationId} />
    }
    return entry.file && <span className={tileSurface}><DocumentThumbnail item={entry.file} organizationId={scope.organizationId} compact={false} tile /></span>
  }
  function onOpenTile(entry: Entry, trigger: HTMLButtonElement) {
    if (entry.folder) {
      setReveal(undefined)
      setFolderPath([...folderPath, entry.folder.id])
      requestAnimationFrame(() => controls.current?.querySelector<HTMLButtonElement>("[data-folder-back]")?.focus({ preventScroll: true }))
    } else if (entry.file) onOpen?.(entry.file, trigger)
  }
  function back() {
    const previous = folderPath.at(-1)
    if (previous) setReveal({ id: "folder:" + previous })
    setFolderPath(folderPath.slice(0, -1))
    requestAnimationFrame(() => controls.current?.querySelector<HTMLButtonElement>(
      `[data-dashboard-file-id="folder:${CSS.escape(previous ?? "")}"] button`
    )?.focus({ preventScroll: true }))
  }

  function switchMode(next: typeof mode) {
    setFolderPath([])
    setQuery("")
    setMode(next)
    requestAnimationFrame(() => controls.current?.querySelector<HTMLElement>("[data-file-mode-focus]")?.focus({ preventScroll: true }))
  }

  const options = onOpen && !folder && mode === "view" ? (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} modal={false}><DropdownMenuTrigger asChild
      onPointerDown={event => {
        touchMenu.current = event.pointerType === "touch"
        if (touchMenu.current) event.preventDefault()
      }}
      onClick={event => {
        event.stopPropagation()
        if (touchMenu.current) {
          touchMenu.current = false
          setMenuOpen(open => !open)
        }
      }}>
      <Button type="button" size="icon" variant="ghost" aria-label="Files particle options" data-file-mode-focus
        className="nodrag nopan size-7 rounded-full [@media(pointer:coarse)]:size-11"><Ellipsis aria-hidden /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" onCloseAutoFocus={event => {
      if (transferMenuFocus.current) event.preventDefault()
      transferMenuFocus.current = false
    }}>
      <DropdownMenuItem className="[@media(pointer:coarse)]:min-h-11" onSelect={() => { transferMenuFocus.current = true; switchMode("edit") }}>Edit files</DropdownMenuItem>
      <DropdownMenuItem className="[@media(pointer:coarse)]:min-h-11" onSelect={() => { transferMenuFocus.current = true; switchMode("choose") }}>Choose files</DropdownMenuItem>
      {onDensityChange && <DashboardFileGridMenu frame={size} density={gridSize} count={tiles.length} change={onDensityChange} />}
    </DropdownMenuContent></DropdownMenu>
  ) : null

  return <div ref={controls} {...dropProps} aria-busy={uploading || undefined} className={cn("flex min-h-0 min-w-0 flex-1 flex-col rounded-lg data-[library-drag-over=true]:outline-2 data-[library-drag-over=true]:outline-primary",
      narrowChooser && "nodrag nopan nowheel overflow-y-auto overscroll-contain")}
    onKeyDown={event => {
      if (event.key === "Escape" && mode !== "view") {
        event.preventDefault()
        event.stopPropagation()
        switchMode("view")
      }
    }}>
    {onOpen && library.canUpload && <input ref={devicePicker} type="file" multiple hidden onChange={event => {
      const files = Array.from(event.currentTarget.files ?? [])
      event.currentTarget.value = ""
      if (files.length) void upload(files)
    }} />}
    {folder && <div className="nodrag nopan flex shrink-0 items-center gap-1">
      <Button data-folder-back type="button" size="icon" variant="ghost" onClick={back}
        aria-label="Back to previous view" className="size-8 shrink-0 rounded-full [@media(pointer:coarse)]:size-11"><ArrowLeft aria-hidden /></Button>
      <span className="truncate text-sm font-medium">{folder.name}</span>
    </div>}
    {onOpen && !folder && mode !== "view" &&
      <div className="nodrag nopan -mt-1 flex shrink-0 flex-wrap items-center justify-end gap-1">
        {mode === "choose" ? <Input type="search" aria-label="Search files" placeholder="Files and folders" data-file-mode-focus
          style={size.width < 200 ? { flexBasis: "100%" } : undefined}
          className="h-8 min-w-0 flex-1 px-2 text-sm [@media(pointer:coarse)]:h-11" value={query} onChange={event => setQuery(event.target.value)} /> :
          <Button aria-label="Choose files" title="Choose files" variant="ghost" size="sm" className="h-8 px-2 text-xs [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11" onClick={() => switchMode("choose")}>{size.width < 200 ? <Plus aria-hidden /> : "Choose files"}</Button>}
        {mode === "choose" && library.canUpload && <Button type="button" variant="ghost" size="icon"
          aria-label="Upload files from device" title="Upload files from device" disabled={uploading}
          className="size-8 shrink-0 rounded-full [@media(pointer:coarse)]:size-11"
          onClick={() => devicePicker.current?.click()}><Upload aria-hidden /></Button>}
        <Button variant="secondary" size="sm" data-file-mode-focus={mode === "edit" || undefined}
          className="h-8 px-2 text-xs [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11" onClick={() => switchMode("view")}>Done</Button>
      </div>}

    {mode === "choose" && filtered.length > 0 ? <ul aria-label="Choose files" className={cn("nodrag nopan nowheel", narrowChooser ? "shrink-0" : "min-h-0 flex-1 overflow-y-auto")}>
      {filtered.map(file => <li key={file.id}>
        <Button type="button" variant="ghost" size="sm" aria-pressed={ids.includes(file.id)}
          className="w-full justify-start px-2 font-normal [@media(pointer:coarse)]:min-h-11" onClick={() => toggle(file.id)}>
          <span className="size-4 shrink-0">{ids.includes(file.id) && <Check aria-hidden />}</span>
          {file.folder && <Folder aria-label="Folder" className="size-4 shrink-0 text-muted-foreground" />}
          <span className="truncate">{file.name}</span>
        </Button></li>)}
    </ul> : mode !== "choose" && tiles.length > 0 ? <DashboardFilePages short={size.height <= PARTICLE_SIZES.medium.height} options={options} reveal={reveal} entries={tiles} size={gridSize} editing={mode === "edit"}
      renderThumbnail={renderThumbnail} open={onOpen ? onOpenTile : undefined} edit={() => switchMode("edit")} move={move}
      remove={id => {
        toggle(id)
        requestAnimationFrame(() => controls.current?.querySelector<HTMLElement>("[data-file-mode-focus]")?.focus({ preventScroll: true }))
      }} /> : <div className={cn("nowheel min-h-0 overflow-y-auto overscroll-contain text-center", narrowChooser ? "shrink-0" : "flex-1")}>
      <div className="flex min-h-full flex-col items-center justify-center gap-1 py-1">
      <p role="status" className="text-sm text-muted-foreground">
        {library.loading ? "Loading files…" : library.failed && !sorted.length ? "Files unavailable" :
          folder ? "This folder is empty" : mode === "choose" ? (query ? "No matching files" : "No files available") : "No files shown"}
      </p>
      {onOpen && !folder && mode === "view" && !library.loading && <p className="text-xs text-muted-foreground">Drop files or folders here.</p>}
      {onOpen && !folder && mode === "view" && !library.loading && <Button variant="outline" size="sm" data-file-mode-focus className="nodrag nopan [@media(pointer:coarse)]:min-h-11"
        onClick={() => switchMode("choose")}>Choose files</Button>}
      </div>
    </div>}
  </div>
}
