"use client"

import { useRef, type RefObject } from "react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import type { NoteDocument } from "../lib/particle-notes"
import { NotesEditor } from "./notes-editor"

export function ParticleNoteDocumentDialog({ note, organizationId, editable, onClose, fullScreen = false, returnFocusRef }: {
  note: NoteDocument; organizationId: string; editable: boolean; onClose: () => void; fullScreen?: boolean
  returnFocusRef?: RefObject<HTMLButtonElement | null>
}) {
  const closeRequestRef = useRef<(() => void) | null>(null)
  return <Dialog open onOpenChange={(open) => { if (!open) closeRequestRef.current?.() }}>
    <DialogContent showCloseButton={false} onCloseAutoFocus={event => {
      if (!returnFocusRef?.current) return
      event.preventDefault()
      returnFocusRef.current.focus({ preventScroll: true })
    }} className={fullScreen
      ? "inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 shadow-none sm:max-w-none"
      : "flex h-[min(720px,85dvh)] flex-col gap-0 overflow-hidden rounded-3xl p-0 shadow-none sm:max-w-[960px]"}>
      <DialogTitle className="sr-only">Notes</DialogTitle>
      <DialogDescription className="sr-only">Your workspace and personal lesson notes.</DialogDescription>
      <NotesEditor initialNote={note} organizationId={organizationId} editable={editable} onClose={onClose} closeRequestRef={closeRequestRef} />
    </DialogContent>
  </Dialog>
}
