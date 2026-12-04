"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { noteEditorHtml } from "@/lib/modules/note-content"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { executeNoteSourceAction } from "../note-source-actions"
import type { NoteSourceResult } from "../lib/note-source"

type Page = NoteSourceResult<"versions">
type Version = NoteSourceResult<"version">

export function NoteVersionHistory({ organizationId, noteId }: { organizationId: string; noteId: string }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<Page | null>(null)
  const [chosen, setChosen] = useState<{ number: number; value: Version } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const epoch = useRef(0)
  const clear = useCallback(() => {
    ++epoch.current
    setOpen(false)
    setPage(null)
    setChosen(null)
    setPending(false)
    setError("")
  }, [])
  useEffect(() => {
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, clear)
    const hidden = () => { if (document.hidden) clear() }
    document.addEventListener("visibilitychange", hidden)
    return () => { ++epoch.current; unsubscribe(); document.removeEventListener("visibilitychange", hidden) }
  }, [organizationId, clear])

  function failed(ticket: number) {
    if (ticket !== epoch.current) return
    setPage(null)
    setChosen(null)
    setError("Version history is unavailable. Reopen it to check access.")
  }
  async function load(beforeVersion?: number) {
    const ticket = ++epoch.current
    setPending(true)
    setError("")
    try {
      const result = await executeNoteSourceAction({ action: "versions", organizationId, noteId, ...(beforeVersion ? { beforeVersion } : {}) })
      if (ticket !== epoch.current) return
      if (!result.ok) { failed(ticket); return }
      setPage(previous => beforeVersion && previous ? { ...result.value, versions: [...previous.versions, ...result.value.versions] } : result.value)
    } catch { failed(ticket) }
    finally { if (ticket === epoch.current) setPending(false) }
  }
  async function read(entry: Page["versions"][number]) {
    const ticket = ++epoch.current
    setPending(true)
    setError("")
    setChosen(null)
    try {
      const result = await executeNoteSourceAction({ action: "version", organizationId, noteId, revision: entry.revision })
      if (ticket !== epoch.current) return
      if (result.ok) setChosen({ number: entry.version, value: result.value })
      else failed(ticket)
    } catch { failed(ticket) }
    finally { if (ticket === epoch.current) setPending(false) }
  }

  return <Dialog open={open} onOpenChange={next => {
    if (!next) { clear(); return }
    setOpen(true); void load()
  }}>
    <DialogTrigger asChild><Button variant="ghost" size="sm">Version history</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-auto" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>Note version history</DialogTitle></DialogHeader>
      {page && <ul aria-label="Saved note versions" className="grid gap-1">
        {page.versions.map(entry => <li key={entry.revision}><Button size="sm" variant="outline"
          aria-pressed={chosen?.number === entry.version} disabled={pending} onClick={() => void read(entry)}>
          Version {entry.version} · <time dateTime={entry.updatedAt}>{new Date(entry.updatedAt).toLocaleString()}</time>
        </Button></li>)}
      </ul>}
      {page && !page.versions.length && <p>No earlier versions.</p>}
      {page?.next && <Button variant="outline" disabled={pending} onClick={() => void load(page.next!)}>Load older versions</Button>}
      {pending && <p role="status">Loading version history…</p>}
      {error && <p role="alert">{error}</p>}
      {chosen && <article aria-label={"Version " + chosen.number + " content"} className="prose dark:prose-invert break-words"
        dangerouslySetInnerHTML={{ __html: noteEditorHtml(chosen.value.body) }} />}
    </DialogContent>
  </Dialog>
}
