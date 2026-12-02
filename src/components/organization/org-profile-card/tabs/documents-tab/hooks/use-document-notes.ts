"use client"

import { useEffect, useState } from "react"
import { listDocumentNotesAction } from "@/app/actions/module-notes"
import type { ModuleNoteIndexEntry } from "@/lib/modules/notes-index"

export function useDocumentNotes(userId: string, orgId: string, initialNotes?: ModuleNoteIndexEntry[]) {
  const [loadedNotes, setLoadedNotes] = useState<ModuleNoteIndexEntry[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (initialNotes !== undefined) return
    let active = true
    void listDocumentNotesAction(userId, orgId).then(
      (notes) => { if (active) setLoadedNotes(notes) },
      () => { if (active) setFailed(true) }
    )
    return () => { active = false }
  }, [userId, orgId, initialNotes, attempt])

  return {
    notes: initialNotes ?? loadedNotes,
    failed,
    retry: () => {
      setFailed(false)
      setAttempt((value) => value + 1)
    },
  }
}
