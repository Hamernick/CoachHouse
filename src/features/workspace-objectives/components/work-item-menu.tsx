"use client"

import { useRef, useState } from "react"
import Ellipsis from "lucide-react/dist/esm/icons/ellipsis"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"

export type WorkItemActions = {
  rename: (title: string) => Promise<boolean>
  duplicate: () => Promise<boolean>
  destinations: { id: string | null; name: string }[]
  move: (id: string | null) => Promise<boolean>
  remove: () => Promise<boolean>
}

export function WorkItemMenu({ title, actions, rename, pending }: {
  title: string; actions: WorkItemActions; rename: () => void; pending: boolean
}) {
  const [moving, setMoving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const transferringFocus = useRef(false)
  async function run(action: () => Promise<boolean>, message: string) {
    setBusy(true); setError("")
    try { if (await action()) { setConfirm(false); setMoving(false) } else setError(message) }
    catch (cause) { setError(cause instanceof Error ? cause.message : message) }
    finally { setBusy(false) }
  }
  return <>
    <DropdownMenu><DropdownMenuTrigger asChild>
      <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0 rounded-md text-muted-foreground [@media(pointer:coarse)]:size-11"
        disabled={pending || busy} aria-label={`Options for ${title}`}><Ellipsis aria-hidden /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" onCloseAutoFocus={event => {
      if (transferringFocus.current) event.preventDefault()
      transferringFocus.current = false
    }}>
      <DropdownMenuItem onSelect={() => { transferringFocus.current = true; rename() }}>Rename</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void run(actions.duplicate, "Could not duplicate this item.")}>Duplicate</DropdownMenuItem>
      <DropdownMenuItem disabled={!actions.destinations.length} onSelect={() => { transferringFocus.current = true; setError(""); setMoving(true) }}>Move to workspace…</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => { transferringFocus.current = true; setError(""); setConfirm(true) }}>Delete</DropdownMenuItem>
    </DropdownMenuContent></DropdownMenu>
    {error && !confirm && !moving && <span role="alert" className="text-xs text-destructive">{error}</span>}
    <AlertDialog open={moving} onOpenChange={next => { if (!busy) setMoving(next) }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Move “{title}”</AlertDialogTitle>
        <AlertDialogDescription>Choose a destination. Only the objective moves. Its plans and connections are removed. Linked particles stay here.</AlertDialogDescription>
      </AlertDialogHeader>
      <div className="grid max-h-64 gap-1 overflow-y-auto">{actions.destinations.map(workspace =>
        <Button key={workspace.id ?? "default"} variant="ghost" className="justify-start" disabled={busy}
          onClick={() => void run(() => actions.move(workspace.id), "Could not move this objective.")}>{workspace.name}</Button>)}</div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={confirm} onOpenChange={next => { if (!busy) setConfirm(next) }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete work item?</AlertDialogTitle>
        <AlertDialogDescription>Delete “{title}” and its plans? Linked cards, documents, and files will be kept.</AlertDialogDescription>
      </AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); void run(actions.remove, "Could not delete this item.") }}>Delete</AlertDialogAction>
      </AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </>
}
