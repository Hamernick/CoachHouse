"use client"

import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import { useCallback, useContext, useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react"
import dynamic from "next/dynamic"
import { ComposerCalendarSlot } from "@/components/app-shell/calendar-composer-slot"
import { WorkspaceFilesIcon } from "@/components/workspace/workspace-files-icon"
import { FileText, FolderOpen, LayoutGrid, List, Maximize2, Search, Upload } from "lucide-react"
import { ComposerAcceleratorButton, chatComposerActionClass as actionClass, chatComposerContextClass } from "@/components/workspace/workspace-chat-loading"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { WorkComposerContext, WorkspaceChatPanels, type ComposerFileLibraryScope } from "@/components/workspace/work-composer-context"
import { WorkspaceWindowHeaderScope } from "@/components/workspace/workspace-window-header-slots"
import { WorkspaceObjectiveList } from "@/features/workspace-objectives/client"
import type { ComposerContextControl, ComposerContextItem, ComposerContextReference } from "@/lib/workspace/composer-context"
import { cn } from "@/lib/utils"
import { composerFileReference, matchesComposerFile, useComposerFileContentMatches, useComposerFileLibrary } from "./composer-file-library"
import { useObjectiveUpdates } from "../hooks/use-objective-updates"
import { restoreWorkspaceComposerSources } from "../context-actions"
import type { NewObjectiveTarget } from "../research-types"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"

const FilePreview = dynamic(() => import("@/components/organization/org-profile-card/tabs/documents-tab/components/document-preview-dialog").then(module => module.DocumentPreviewDialog))
const NotePreview = dynamic(() => import("@/features/workspace-particles/client").then(module => module.ParticleNoteDocumentDialog))

type Props = {
  attachmentPicker?: React.Ref<() => void>
  disabled: boolean
  objectiveMode: boolean
  mode: "all" | "native" | "none"
  target: NewObjectiveTarget
  search: ComposerContextControl["search"]
  attach: (file: ComposerContextItem) => string | null
  upload?: () => void
  focusMessage: () => void
}

const popoverClass = "w-[min(20rem,var(--radix-popover-content-available-width))] overflow-hidden rounded-xl p-0 shadow-lg"
const rowClass = "min-h-8 gap-2 [@media(pointer:coarse)]:min-h-11"

function ObjectivePicker({ disabled, objectiveMode, focusMessage, target }: Pick<Props, "disabled" | "objectiveMode" | "focusMessage" | "target">) {
  const work = useContext(WorkComposerContext)
  const countId = useId()
  const { count, markRead } = useObjectiveUpdates(work?.particles ?? work?.objectives, work?.viewerId, target.organizationId, target.canvasId)
  const [open, setOpen] = useState(false)
  const focusAfterClose = useRef(false)
  return <Popover open={open} onOpenChange={next => {
    if (next) markRead()
    setOpen(next)
  }}>
    <ComposerTooltip label="Objectives"><PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} aria-label="Objectives" aria-describedby={count > 0 ? countId : undefined}
        className={cn(actionClass, "group justify-start hover:bg-foreground/10 aria-expanded:bg-foreground/10")}>
        <span aria-hidden className="size-3 shrink-0 rounded-full border-[3px] border-emerald-600 dark:border-emerald-400" />
        <span className="truncate">Objectives</span>
        {count > 0 && <span id={countId} className="ms-2 grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-foreground/10 px-1 text-xs tabular-nums text-foreground group-hover:bg-foreground/15">
          {count}<span className="sr-only"> unread objective {count === 1 ? "update" : "updates"}</span>
        </span>}
      </Button>
    </PopoverTrigger></ComposerTooltip>
    <PopoverContent aria-label="Choose objective" side="bottom" align="start" className={cn(popoverClass, "flex max-h-[min(20.5rem,var(--radix-popover-content-available-height))] flex-col")}
      onSubmit={event => event.stopPropagation()}
      onCloseAutoFocus={event => {
        if (!focusAfterClose.current) return
        focusAfterClose.current = false
        event.preventDefault()
        if (document.activeElement === document.body) focusMessage()
      }}>
      <WorkspaceObjectiveList beforeCreate={() => {
        focusAfterClose.current = true
        setOpen(false)
      }} objectiveMode={objectiveMode} />
    </PopoverContent>
  </Popover>
}

const fileStatus = {
  loading: { title: "Loading files…" },
  searching: { title: "Searching file contents…", detail: "" },
  unavailable: { title: "Workspace files are unavailable", detail: "This chat can use files uploaded from your device." },
  failed: { title: "Couldn’t load workspace files", detail: "Try again to reload the file list." },
  noMatch: { title: "No matching files", detail: "Try another search or clear the search." },
  empty: { title: "No files available", detail: "Upload a file to add it to your message." },
} as const

function FileBrowserEmpty({ state, onAction, action }: {
  state: keyof typeof fileStatus
  onAction?: () => void
  action?: string
}) {
  if (state === "loading") return <div role="status" className="space-y-3 p-4">
    <span className="sr-only">{fileStatus.loading.title}</span>
    {[0, 1, 2].map(row => <div key={row} aria-hidden className="flex min-h-14 items-center gap-3 rounded-lg bg-muted/45 px-3">
      <span className="size-8 rounded-md bg-muted" />
      <span className="h-3 w-2/5 rounded-sm bg-muted" />
    </div>)}
  </div>
  const { title, detail } = fileStatus[state]
  return <div className="grid min-h-full place-items-center px-5 py-8 text-center">
    <div className="flex max-w-xs flex-col items-center gap-2">
      <span className="mb-2 grid size-12 place-items-center rounded-xl border bg-background text-muted-foreground">
        {state === "noMatch" ? <Search className="size-5" aria-hidden /> : <FolderOpen className="size-5" aria-hidden />}
      </span>
      <div role="status">
        <p className="font-medium">{title}</p>
        {action && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
      </div>
      {action && onAction && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onAction}>
        {action === "Upload file" && <Upload aria-hidden />}{action}
      </Button>}
    </div>
  </div>
}

type FilesSurface = "quick" | "browse" | "viewer" | null
type FileChoice = { id: string; title: string; updatedAt?: string | null; reference?: ComposerContextReference; source?: ComposerContextItem; item?: LibraryItem }
type FilePickerProps = Props & { surface: FilesSurface; setSurface: React.Dispatch<React.SetStateAction<FilesSurface>> }

function FileUpdated({ updatedAt }: { updatedAt?: string | null }) {
  const date = updatedAt ? new Date(updatedAt) : null
  if (!date || !Number.isFinite(date.getTime())) return null
  return <time dateTime={updatedAt ?? undefined} className="block truncate text-xs text-muted-foreground">
    Updated {date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
  </time>
}

function FilesPicker(props: Props) {
  const scope = useContext(WorkComposerContext)?.fileLibraryScope
  const [surface, setSurface] = useState<FilesSurface>(null)
  const picker = { ...props, surface, setSurface }
  return scope ? <WorkspaceWindowHeaderScope active={surface !== null}>
    <DocumentsFilesPicker {...picker} scope={scope} />
  </WorkspaceWindowHeaderScope> : <FilesPickerContent {...picker} />
}

function DocumentsFilesPicker({ scope, ...props }: FilePickerProps & { scope: ComposerFileLibraryScope }) {
  const library = useComposerFileLibrary(scope)
  const scopeKey = JSON.stringify([scope.userId, scope.organizationId, props.target.canvasId])
  return <FilesPickerContent key={scopeKey} {...props} library={library} scopeKey={scopeKey} libraryOrganizationId={scope.organizationId} openDocuments={scope.openDocuments} />
}

function FilesPickerContent({ attachmentPicker, disabled, mode, target, search, attach, upload, focusMessage, surface, setSurface, library, scopeKey = "", libraryOrganizationId, openDocuments }: FilePickerProps & {
  library?: ReturnType<typeof useComposerFileLibrary>
  scopeKey?: string
  libraryOrganizationId?: string
  openDocuments?: () => void
}) {
  const navigation = useContext(WorkspaceChatPanels)?.documents
  const [query, setQuery] = useState("")
  const [grid, setGrid] = useState(false)
  const [selectionError, setSelectionError] = useState("")
  const [retry, setRetry] = useState(0)
  const [preview, setPreview] = useState<LibraryItem | null>(null)
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [result, setResult] = useState<{ search: Props["search"]; mode: Props["mode"]; query: string; files: ComposerContextItem[]; failed: boolean }>()
  const trigger = useRef<HTMLButtonElement>(null)
  const browserSearch = useRef<HTMLInputElement>(null)
  const closeAction = useRef<"browse" | "attach" | "documents" | "viewer" | null>(null)
  const quickList = useRef<HTMLUListElement>(null)
  const selection = useRef<symbol | null>(null)
  const live = useRef({ surface, disabled, mode, attach, library })
  live.current = { surface, disabled, mode, attach, library }
  useEffect(() => () => { selection.current = null }, [])
  const enabled = !library && surface !== null && mode !== "none"
  const syncedLibrary = Boolean(library)
  const term = query.trim()
  const queryText = term.toLocaleLowerCase().replace(/\s+/g, " ")
  const { hits, searching } = useComposerFileContentMatches(target, scopeKey, queryText,
    (surface === "quick" || surface === "browse") && queryText.length >= 3 && Boolean(library?.items.some(item => item.uploadedFile)))

  useEffect(() => {
    if (!enabled) return
    let active = true
    const timer = setTimeout(() => {
      void search(term).then(response => {
        if (!active) return
        const files = response.items.filter(item => item.available && item.group === "Documents" &&
          (item.id.startsWith("document:") || (mode === "all" && item.id.startsWith("file:"))))
        setResult({ search, mode, query: term, files, failed: response.unavailable.includes("Documents") })
      }).catch(() => { if (active) setResult({ search, mode, query: term, files: [], failed: true }) })
    }, term ? 150 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [enabled, mode, retry, search, term])

  const current = enabled && result?.search === search && result.mode === mode && result.query === term ? result : null
  const files: FileChoice[] = library
    ? library.items.filter(item => matchesComposerFile(item, queryText, hits))
      .map(item => ({ id: item.id, title: item.name, updatedAt: item.updatedAt, reference: composerFileReference(item), item }))
    : (current?.files ?? []).map(source => ({ id: source.id, title: source.title, source }))
  const browsing = syncedLibrary || mode !== "none"
  const state = !browsing ? "unavailable" :
    (library ? library.loading : !current) ? "loading" : searching ? "searching" :
    (library ? library.failed : current?.failed) ? "failed" : term ? "noMatch" : "empty"
  function closeFiles() {
    selection.current = null
    setCheckingId(null)
    setSurface(null)
  }
  function uploadFile() {
    upload?.()
    closeFiles()
  }
  function retrySearch() {
    library?.refresh()
    setResult(undefined)
    setRetry(value => value + 1)
    browserSearch.current?.focus()
  }
  function addSource(source: ComposerContextItem) {
    const error = live.current.attach(source)
    if (error) { setSelectionError(error); return }
    closeAction.current = "attach"
    closeFiles()
  }
  function openLibrary() {
    if (!openDocuments) return
    closeAction.current = "documents"
    closeFiles()
    openDocuments()
  }
  function unavailable() {
    if (live.current.surface === "quick") setSelectionError("This file can’t be added to this chat.")
    else openLibrary()
  }
  function openPreview(item?: LibraryItem) {
    if (!item) return
    if (item.href && !item.previewPath) {
      try {
        const address = new URL(item.href, window.location.origin)
        if (address.protocol !== "https:" && (address.protocol !== "http:" || address.origin !== window.location.origin))
          throw new Error("Invalid document address")
        window.location.assign(address.href)
        closeFiles()
      } catch {
        setSelectionError("This file could not be opened.")
      }
      return
    }
    selection.current = null
    setCheckingId(null)
    closeAction.current = "viewer"
    setPreview(item)
    setSurface("viewer")
  }
  function closePreview() {
    setPreview(null)
    closeFiles()
  }
  function navigateQuickFiles(event: KeyboardEvent<HTMLElement>) {
    const searchFocused = event.target instanceof HTMLInputElement
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && !(searchFocused && event.key === "Enter")) return
    const buttons = Array.from(quickList.current?.querySelectorAll<HTMLButtonElement>("[data-file-context]:enabled") ?? [])
    if (!buttons.length) return
    const current = buttons.findIndex(button => button === event.target)
    if (current < 0 && !searchFocused) return
    event.preventDefault()
    if (event.key === "Enter") { buttons[0].click(); return }
    const next = current < 0 ? (event.key === "ArrowDown" ? 0 : buttons.length - 1) :
      (current + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
    buttons[next].focus()
  }
  async function choose(file: FileChoice) {
    if (disabled || checkingId === file.id) return
    if (file.source) { addSource(file.source); return }
    const reference = file.reference
    if (!reference || mode === "none" || (mode === "native" && !reference.id.startsWith("document:"))) {
      unavailable()
      return
    }
    const request = Symbol()
    selection.current = request
    setCheckingId(file.id)
    setSelectionError("")
    try {
      const [authorized] = await restoreWorkspaceComposerSources(target, [reference])
      if (selection.current !== request || !live.current.surface || live.current.disabled || live.current.mode !== mode || document.hidden) return
      const row = live.current.library?.items.find(item => item.id === file.id)
      if (!row || row.updatedAt !== file.updatedAt) {
        setSelectionError("This file changed. Select it again.")
        return
      }
      if (authorized) addSource({ ...authorized, group: "Documents", available: true })
      else unavailable()
    } catch {
      if (selection.current === request) setSelectionError("Could not check this file. Try again.")
    } finally {
      if (selection.current === request) {
        selection.current = null
        setCheckingId(null)
      }
    }
  }
  function changeQuery(value: string) {
    setSelectionError("")
    setQuery(value.slice(0, 160))
  }

  function openQuick() {
    closeAction.current = null
    selection.current = null
    setCheckingId(null)
    setResult(undefined)
    changeQuery("")
    setSurface("quick")
  }
  useImperativeHandle(attachmentPicker, () => openQuick)
  const register = navigation?.register
  const registerFiles = useCallback((node: HTMLButtonElement | null) => {
    trigger.current = node
    register?.(node)
  }, [register])
  return <>
    <Popover open={surface === "quick"} onOpenChange={open => {
      if (open) openQuick()
      else if (surface === "quick") closeFiles()
    }}>
      <ComposerTooltip label="Files">
      {openDocuments ? <PopoverAnchor asChild>
        <Button ref={registerFiles} id={navigation?.buttonId} type="button" variant="ghost" size="sm"
          aria-expanded={navigation?.expanded} aria-controls={navigation?.expanded ? navigation.panelId : undefined}
          data-setup-guide-tab="documents" className={cn(actionClass, navigation && "shrink-0")} onClick={navigation?.toggle ?? openDocuments}>
          <WorkspaceFilesIcon active={navigation?.expanded} /> Files
        </Button>
      </PopoverAnchor> : <PopoverTrigger asChild>
        <Button ref={trigger} type="button" variant="ghost" size="sm" disabled={disabled} className={actionClass}>
          <WorkspaceFilesIcon active={surface === "quick"} /> Files
        </Button>
      </PopoverTrigger>}
      </ComposerTooltip>
      <PopoverContent aria-label="Choose file" side="bottom" align="start" className={popoverClass}
        onCloseAutoFocus={event => {
          const action = closeAction.current
          if (!action) {
            if (openDocuments) { event.preventDefault(); trigger.current?.focus({ preventScroll: true }) }
            return
          }
          event.preventDefault()
          if (action === "browse" || action === "viewer") return
          closeAction.current = null
          if (action === "attach" && document.activeElement === document.body) focusMessage()
        }}>
        <div onKeyDown={navigateQuickFiles}>
          {browsing && <div className="relative border-b">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search workspace files" placeholder="Search workspace files…" value={query}
              className="h-10 rounded-none border-0 ps-9 shadow-none focus-visible:ring-inset"
              onChange={event => changeQuery(event.target.value)} />
          </div>}
          <ul ref={quickList} aria-label="Files" className="max-h-[300px] overflow-y-auto overscroll-contain p-1">
            {!files.length && <li><p role="status" className="px-3 py-4 text-sm text-muted-foreground">{fileStatus[state].title}</p></li>}
            {files.map(file => <li key={file.id} className="group/file flex min-w-0 items-center rounded-lg focus-within:bg-accent hover:bg-accent">
              <Button type="button" variant="ghost" size="sm" data-file-context
                className={cn(rowClass, "h-auto min-w-0 flex-1 justify-start whitespace-normal py-1.5 text-left font-normal")}
                disabled={checkingId === file.id} aria-busy={checkingId === file.id}
                onClick={() => void choose(file)}><FileText aria-hidden className="text-muted-foreground" /><span className="min-w-0 flex-1">
                  <span className="block truncate">{file.title}</span>
                  <FileUpdated updatedAt={file.updatedAt} />
                </span>
              </Button>
              {file.item && (file.item.href || file.item.note || file.item.previewPath) && <Button
                type="button" variant="ghost" size="icon" className="size-8 shrink-0 touch-manipulation [@media(pointer:coarse)]:size-11"
                aria-label={`Open ${file.title} full screen`} title="Open full screen" onClick={() => openPreview(file.item)}>
                <Maximize2 aria-hidden />
              </Button>}
            </li>)}
          </ul>
        </div>
        {selectionError && <p role="alert" className="px-3 pb-2 text-sm text-destructive">{selectionError}</p>}
        {(browsing || upload) && <div className="flex justify-between gap-1 border-t p-1">
          {browsing && <Button type="button" variant="ghost" size="sm" onClick={() => {
            closeAction.current = "browse"
            setSurface("browse")
          }}><FolderOpen aria-hidden /> Browse all</Button>}
          {upload && <Button type="button" variant="ghost" size="sm" onClick={uploadFile}>Upload file</Button>}
        </div>}
      </PopoverContent>
    </Popover>
    <Dialog open={surface === "browse"} onOpenChange={open => { if (!open) closeFiles() }}>
      <DialogContent aria-describedby={undefined}
        className="grid h-[min(78dvh,34rem)] grid-rows-[auto_auto_minmax(0,1fr)] gap-4 overflow-hidden rounded-2xl p-4 sm:max-w-3xl sm:p-6"
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (closeAction.current === "attach") {
            if (document.activeElement === document.body) focusMessage()
          } else if (closeAction.current !== "documents") trigger.current?.focus({ preventScroll: true })
          closeAction.current = null
        }}>
        <DialogTitle className="pr-8 text-xl tracking-tight">Workspace files</DialogTitle>
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input ref={browserSearch} type="search" aria-label="Search workspace files" placeholder="Search workspace files…" value={query}
              className="h-10 rounded-lg bg-muted/40 ps-9"
              onChange={event => changeQuery(event.target.value)} />
          </div>
          <Button type="button" variant="outline" size="icon" aria-label="Grid view" aria-pressed={grid}
            title={grid ? "Switch to list view" : "Switch to grid view"}
            className="size-10 shrink-0 rounded-lg bg-muted/40 [@media(pointer:coarse)]:size-11"
            onClick={() => setGrid(value => !value)}>{grid ? <List aria-hidden /> : <LayoutGrid aria-hidden />}</Button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain rounded-xl border bg-muted/20">
          {selectionError && <p role="alert" className="pb-2 text-sm text-destructive">{selectionError}</p>}
          {!files.length ? <FileBrowserEmpty state={state}
            action={state === "noMatch" ? "Clear search" : state === "failed" ? "Retry" :
              (state === "empty" || state === "unavailable") && upload ? "Upload file" : undefined}
            onAction={state === "noMatch" ? () => {
              changeQuery("")
              browserSearch.current?.focus()
            } : state === "failed" ? retrySearch : uploadFile} /> :
            <ul className={cn("p-2", grid ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "divide-y")}>
              {files.map(file => <li className="min-w-0" key={file.id}>
                <Button type="button" variant="ghost" title={file.title}
                  disabled={checkingId === file.id} aria-busy={checkingId === file.id}
                  className={cn("h-auto min-h-14 w-full min-w-0 justify-start gap-3 whitespace-normal rounded-lg px-3 text-left",
                    grid && "min-h-28 flex-col items-start gap-2 border bg-background py-3")}
                  onClick={() => void choose(file)}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                    <FileText aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 break-words">{file.title}</span>
                    <FileUpdated updatedAt={file.updatedAt} />
                  </span>
                </Button>
              </li>)}
            </ul>}
        </div>
      </DialogContent>
    </Dialog>
    {surface === "viewer" && (preview?.note
      ? <NotePreview note={preview.note} organizationId={libraryOrganizationId ?? target.organizationId} editable={false} fullScreen onClose={closePreview} returnFocusRef={trigger} />
      : <FilePreview item={preview} organizationId={libraryOrganizationId} fullScreen onClose={closePreview} returnFocusRef={trigger} />)}
  </>
}

export function ComposerContextBar(props: Props) {
  const panels = useContext(WorkspaceChatPanels)
  return <div className={chatComposerContextClass} data-composer-context-bar>
    <ObjectivePicker target={props.target} disabled={props.disabled} objectiveMode={props.objectiveMode} focusMessage={props.focusMessage} />
    <FilesPicker {...props} />
    <ComposerAcceleratorButton panels={panels} />
    <ComposerCalendarSlot />
  </div>
}
