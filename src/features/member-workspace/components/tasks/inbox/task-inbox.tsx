"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react"
import { Files, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TaskInboxViews } from "./task-inbox-views"
import { Trace } from "@/components/ui/trace"
import { cn } from "@/lib/utils"
import { addInboxItems, appendInboxActions, createInboxTask, inboxDropEntries, listInbox, setInboxResponse, startInboxAction, type InboxEntry, type InboxItem } from "@/lib/workspace/task-inbox-store"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"
import { ReviewFilePicker } from "./review-file-picker"
import { TaskInboxDetail } from "./task-inbox-detail"

import { TaskQueueGroup } from "./task-queue-group"
import { TaskDeck } from "./task-deck"

import { TaskCreator } from "./task-creator"

export function TaskInbox({ scope, libraryScope }: { scope: string; libraryScope: DocumentLibraryScope }) {
  const [items, setItems] = useState<InboxItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [pendingOpen, setPendingOpen] = useState(true)
  const [completedOpen, setCompletedOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [creator, setCreator] = useState<{ key: number; task?: InboxItem } | null>(null)
  const creatorKey = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [choosingFile, setChoosingFile] = useState(false)
  const section = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const detailClose = useRef<HTMLButtonElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  function openCreator(task?: InboxItem) {
    setError("")
    setCreator({ key: ++creatorKey.current, task })
  }
  function closeCreator() {
    setCreator(null)
    requestAnimationFrame(() => (detailClose.current ?? addButton.current)?.focus({ preventScroll: true }))
  }
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const dragDepth = useRef(0)
  const refresh = useCallback(async () => {
    try { setItems(await listInbox(scope)) }
    catch { setError("Tasks could not be loaded on this device.") }
    finally { setLoading(false) }
  }, [scope])
  useEffect(() => {
    void refresh()
    const updates = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("task-inbox:" + scope)
    channel.current = updates
    if (updates) updates.onmessage = event => {
      if (event.data === "added") { setPendingOpen(true); setSelected(null) }
      void refresh()
    }
    return () => { updates?.close(); channel.current = null }
  }, [scope, refresh])

  const completed = items.filter(item => item.completedAt !== null)
  const pending = items.filter(item => item.completedAt === null)
  const current = items.find(item => item.id === selected)
  const view = creator ? "creator" : current ? "detail" : "queue"
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
  }, [view])
  async function save<T,>(write: () => Promise<T>, after: (result: T) => void) {
    setBusy(true)
    setError("")
    try {
      const result = await write()
      await refresh()
      channel.current?.postMessage("changed")
      after(result)
    } catch { setError("Couldn’t save this change. Check available device storage and try again.") }
    finally { setBusy(false) }
  }
  function add(entries: InboxEntry[], target = selected) {
    if (!entries.length) return
    void save(() => target ? appendInboxActions(scope, target, entries) : addInboxItems(scope, entries), result => {
      setPendingOpen(true)
      setSelected(target ?? (result?.id as string | undefined) ?? null)
    })
  }
  function files(list: File[]) { add(inboxDropEntries(list, "")) }
  function drop(event: DragEvent) {
    event.preventDefault(); event.stopPropagation()
    dragDepth.current = 0; setDragging(false)
    if (creator) return
    add(inboxDropEntries(Array.from(event.dataTransfer.files), event.dataTransfer.getData("text/plain")))
  }
  function selectTask(item: InboxItem) {
    setSelected(item.id)
    if (!current) requestAnimationFrame(() => detailClose.current?.focus({ preventScroll: true }))
    if (!item.actions.length && !item.startedAt && item.completedAt === null) {
      void save(() => startInboxAction(scope, item.id, null), () => {})
    }
  }
  function closeTask() {
    setSelected(null)
    requestAnimationFrame(() => {
      const row = section.current?.querySelector<HTMLButtonElement>(`[data-task-row="${selected}"]`)
      const target = row ?? addButton.current
      target?.focus({ preventScroll: true })
    })
  }
  function respond(actionId: string | null, answer: string | null) {
    if (!current) return
    void save(() => setInboxResponse(scope, current.id, actionId, answer), () => {
      const done = answer !== null && current.actions.every(action => action.id === actionId || action.completedAt !== null)
      if (done) setCompletedOpen(true)
      else setPendingOpen(true)
    })
  }
  const acceptsDrop = (event: DragEvent) => event.dataTransfer.types.some(type => type === "Files" || type === "text/plain")
  return <Popover open={choosingFile} onOpenChange={setChoosingFile}><section ref={section} aria-label="My tasks"
    className={cn("pointer-events-auto relative flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-2xl border bg-background text-foreground", dragging && "bg-accent/70 ring-2 ring-inset ring-primary/40")}
    onKeyDown={event => {
      if (current && !creator && event.key === "Escape" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
        event.preventDefault()
        closeTask()
      }
    }}
    onDragOver={event => { if (acceptsDrop(event)) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy" } }}
    onDragEnter={event => { if (acceptsDrop(event)) { event.preventDefault(); dragDepth.current++; setDragging(true) } }}
    onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false) } }} onDrop={drop}>
    <input hidden type="file" multiple ref={picker} aria-label="Choose review files" onChange={event => { files(Array.from(event.target.files ?? [])); event.target.value = "" }} />
    {!creator && current && <div className="flex w-full shrink-0 justify-end">
      <Button ref={detailClose} type="button" aria-label="Close task" size="icon" variant="outline"
        className="pointer-events-auto size-7 rounded-full bg-background shadow-none" onClick={closeTask}><X /></Button>
    </div>}
    <div ref={viewport} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div data-task-panel className="relative w-full">
        {error && <p role="alert" className="px-3 py-1 text-sm text-destructive">{error}</p>}
        <TaskInboxViews view={view}>
          {creator ? <TaskCreator key={creator.key} scope={libraryScope} existing={creator.task} busy={busy} cancel={closeCreator}
            save={(details, entries, documents) => void save(() => creator.task
              ? appendInboxActions(scope, creator.task.id, entries, documents) : createInboxTask(scope, details, entries, documents), result => {
                setSelected(creator.task?.id ?? result.id)
                setPendingOpen(true)
                closeCreator()
              })} />
          : current ? <TaskDeck activeId={current.id} queue={current.completedAt === null ? pending : completed} onSelect={selectTask}>
              <TaskInboxDetail key={current.id} scope={scope} item={current} busy={busy}
                addActions={() => openCreator(current)}
                start={id => void save(() => startInboxAction(scope, current.id, id), () => {})} respond={respond} />
            </TaskDeck>
          : <div className="relative px-3 py-2">
            <PopoverAnchor asChild><Button ref={addButton} variant="ghost" size="icon" aria-label="Add" title="Add"
              className="absolute right-2 top-2 size-7 rounded-md p-0" onClick={() => openCreator()}><Plus /></Button></PopoverAnchor>
            {loading ? <p role="status" className="py-1 text-sm text-muted-foreground">Loading tasks…</p> :
              <Trace className="gap-1">
                <TaskQueueGroup items={pending} open={pendingOpen} setOpen={setPendingOpen} onSelect={selectTask} />
                {!items.length && pendingOpen && <Button type="button" variant="ghost"
                  onClick={event => { returnFocus.current = event.currentTarget; setChoosingFile(true) }}
                  className="mb-1 h-9 justify-start gap-2 rounded-lg border border-dashed text-xs text-muted-foreground">
                  <Files />{dragging ? "Release to add" : "Drop files to review or choose files"}
                </Button>}
                <TaskQueueGroup completed items={completed} open={completedOpen} setOpen={setCompletedOpen} onSelect={selectTask} />
              </Trace>}
          </div>}
        </TaskInboxViews>
      </div>
    </div>
    {choosingFile && <PopoverContent align="end" aria-label="Choose a file to review" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      onCloseAutoFocus={event => { event.preventDefault(); returnFocus.current?.focus(); returnFocus.current = null }}>
      <ReviewFilePicker scope={libraryScope} onFile={file => { files([file]); setChoosingFile(false) }}
        onUpload={() => { picker.current?.click(); setChoosingFile(false) }} />
    </PopoverContent>}
  </section></Popover>
}
