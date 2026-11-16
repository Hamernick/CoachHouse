"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { useSupabaseClient } from "@/hooks/use-supabase-client"
import { nativeTableViewDirectorySchema, type NativeTableViewDirectory } from "../lib/schema"
import { runDataViewCommand } from "../source-actions"
import { WorkspaceDataViewsPanel } from "./workspace-data-views-panel"

/** Reopen saved views, never create a replacement table/view or require canvas. */
export function NativeSavedViews({ organizationId, onDirtyChange }: {
  organizationId: string; onDirtyChange?: (dirty: boolean) => void
}) {
  const client = useSupabaseClient()
  const [actorId, setActorId] = useState<string | null>()
  const currentActor = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    let active = true, generation = 0
    const update = (id: string | null) => { currentActor.current = id; setActorId(id) }
    const auth = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      generation++; update(session?.user.id ?? null)
    })
    const initial = generation
    // The initial request cannot restore an actor superseded by an auth event.
    void client.auth.getUser().then(({ data, error }) => {
      if (active && generation === initial) update(error ? null : data.user?.id ?? null)
    }).catch(() => { if (active && generation === initial) update(null) })
    return () => { active = false; currentActor.current = undefined; auth.data.subscription.unsubscribe() }
  }, [client])
  if (!actorId) return <p role="status" className="text-muted-foreground text-sm">{actorId === undefined ? "Loading saved tables…" : "Sign in to open saved tables."}</p>
  return <NativeSavedViewsForActor key={`${organizationId}:${actorId}`} organizationId={organizationId.toLowerCase()} actorId={actorId}
    currentActor={currentActor} onDirtyChange={onDirtyChange} />
}

function NativeSavedViewsForActor({ organizationId, actorId, currentActor, onDirtyChange }: {
  organizationId: string; actorId: string; currentActor: RefObject<string | null | undefined>; onDirtyChange?: (dirty: boolean) => void
}) {
  const [directory, setDirectory] = useState<NativeTableViewDirectory | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [history, setHistory] = useState<(string | null)[]>([null])
  const [pending, setPending] = useState(false)
  const [editorBusy, setEditorBusy] = useState(false)
  const [error, setError] = useState("")
  const request = useRef<object | null>(null)
  const cursor = useRef<string | null>(null)
  const returnFocus = useRef<string | null>(null)
  const load = useCallback(async (after: string | null) => {
    if (request.current || currentActor.current !== actorId) return
    const ticket = {}; request.current = ticket
    const current = () => request.current === ticket && currentActor.current === actorId
    setPending(true); setDirectory(null); setError("")
    try {
      const result = await runDataViewCommand({ action: "native_table_views", organizationId, cursor: after })
      if (!current()) return
      if (!result.ok) {
        setError(result.error)
        if (result.code === "denied") setSelected(null)
        return
      }
      const parsed = nativeTableViewDirectorySchema.safeParse(result.data)
      if (!parsed.success || parsed.data.organizationId !== organizationId || parsed.data.actorId !== actorId ||
        (after !== null && parsed.data.views.some(view => view.viewId <= after))) {
        if (parsed.success && (parsed.data.organizationId !== organizationId || parsed.data.actorId !== actorId)) setSelected(null)
        setError("Saved tables could not be confirmed. Reload to try again.")
        return
      }
      setDirectory(parsed.data)
    } catch {
      if (current()) setError("Unable to load saved tables. Try again.")
    } finally {
      if (current()) { request.current = null; setPending(false) }
    }
  }, [organizationId, actorId, currentActor])
  useEffect(() => {
    void load(null)
    const refresh = () => { if (document.visibilityState !== "hidden") void load(cursor.current) }
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => { request.current = null; window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh) }
  }, [load])
  useEffect(() => { onDirtyChange?.(editorBusy); return () => onDirtyChange?.(false) }, [editorBusy, onDirtyChange])
  function navigate(next: (string | null)[]) {
    if (editorBusy || pending) return
    cursor.current = next.at(-1) ?? null; setHistory(next); void load(cursor.current)
  }
  return <section aria-label="Saved tables" className="flex min-w-0 flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="min-w-0 flex-1">Saved tables</strong>
      {!selected && <Button size="lg" color="primary" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending}
        ref={element => { if (element && returnFocus.current === "new") { element.focus(); returnFocus.current = null } }}
        onClick={() => { if (!pending) { setCreating(true); setSelected(crypto.randomUUID()) } }}>New table</Button>}
      <Button size="lg" color="primary" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending || editorBusy} onClick={() => void load(cursor.current)}>Refresh saved tables</Button>
    </div>
    {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    {selected ? <>
      <Button size="lg" color="primary" variant="ghost" className="h-auto min-h-11 max-w-full self-start whitespace-normal" disabled={editorBusy} onClick={() => {
        if (editorBusy) return
        returnFocus.current = creating ? "new" : selected
        setSelected(null)
        if (creating) { setCreating(false); cursor.current = null; setHistory([null]); void load(null) }
      }}>All saved tables</Button>
      <WorkspaceDataViewsPanel key={selected} organizationId={organizationId} viewId={selected} onDirtyChange={setEditorBusy}
        creationMode={creating ? "native-table" : undefined} onCancelCreate={creating ? () => {
          returnFocus.current = "new"; setSelected(null); setCreating(false)
        } : undefined} />
    </> : <>
      {pending && <p role="status" className="text-muted-foreground text-sm">Loading saved tables…</p>}
      {directory && <>
        <div className="flex flex-col gap-2">{directory.views.map(view => <Button key={view.viewId} size="lg" color="primary" variant="outline"
          ref={element => { if (element && returnFocus.current === view.viewId) { element.focus(); returnFocus.current = null } }}
          className="h-auto min-h-11 min-w-0 justify-start whitespace-normal text-left" onClick={() => {
            if (editorBusy || pending) return
            setSelected(view.viewId)
          }}><span className="min-w-0 break-words">{view.name}<span className="text-muted-foreground block text-xs">{view.tableName}</span></span></Button>)}</div>
        {directory.views.length === 0 && <p role="status" className="text-muted-foreground text-sm">No saved tables on this page.</p>}
        {(history.length > 1 || directory.nextCursor) && <div className="flex flex-wrap gap-2">
          <Button size="lg" color="primary" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending || history.length === 1} onClick={() => navigate(history.slice(0, -1))}>Previous saved tables</Button>
          <Button size="lg" color="primary" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={pending || !directory.nextCursor} onClick={() => { if (directory.nextCursor) navigate([...history, directory.nextCursor]) }}>Next saved tables</Button>
        </div>}
      </>}
    </>}
  </section>
}
