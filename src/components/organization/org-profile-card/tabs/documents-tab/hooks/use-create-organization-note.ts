"use client"

import { useEffect, useRef, useState } from "react"
import { useWorkspaceWindowHeaderActive } from "@/components/workspace/workspace-window-header-slots"
import { createOrganizationNote, NoteSaveError, type NoteDocument } from "@/features/workspace-particles/client"
import { notifyNotesChanged } from "@/lib/modules/notes-events"
import type { DocumentLibraryScope } from "./use-document-library-read"

const retryDelays = [350, 1000]
const operationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function useCreateOrganizationNote({ organizationId, userId }: DocumentLibraryScope, canCreate: boolean) {
  const enabled = useWorkspaceWindowHeaderActive() && canCreate
  const recoveryKey = `workspace:note-create:${userId}:${organizationId}`
  const [note, setNote] = useState<NoteDocument | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<string | null>(null)
  const request = useRef<Promise<NoteDocument> | null>(null)
  const createRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let running = false
    let resumeOnReconnect = true
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    try {
      const saved = sessionStorage.getItem(recoveryKey)
      if (!pending.current && saved && operationPattern.test(saved)) pending.current = saved
    } catch { /* The in-memory operation works without browser storage. */ }

    async function attempt(operationId: string, retryIndex: number) {
      // A server action already in flight cannot be canceled. Reuse it if
      // this same Documents scope becomes active again before it settles.
      const flight = request.current ?? createOrganizationNote(organizationId, operationId, userId)
      request.current = flight
      try {
        const savedNote = await flight
        if (disposed) return

        pending.current = null
        try {
          if (sessionStorage.getItem(recoveryKey) === operationId) sessionStorage.removeItem(recoveryKey)
        } catch { /* The confirmed source is still available in Documents. */ }
        setNote(savedNote)
        notifyNotesChanged()
      } catch (failure) {
        if (disposed) return
        const retryable = failure instanceof NoteSaveError && failure.retryable
        const delay = retryDelays[retryIndex]
        if (retryable && delay !== undefined) {
          retryTimer = setTimeout(() => void attempt(operationId, retryIndex + 1), delay)
          return
        }
        resumeOnReconnect = retryable
        setError(retryable || !(failure instanceof NoteSaveError) ? "Unable to confirm note creation." : failure.message)
      } finally {
        if (request.current === flight) request.current = null
      }

      running = false
      setCreating(false)
    }

    function start(allowNew: boolean) {
      if (disposed || running || (!allowNew && !pending.current)) return
      const operationId = pending.current ?? crypto.randomUUID()
      pending.current = operationId
      running = true
      setCreating(true)
      setError(null)
      try { sessionStorage.setItem(recoveryKey, operationId) } catch { /* Optional recovery pointer. */ }
      void attempt(operationId, 0)
    }

    const resume = () => {
      if (resumeOnReconnect) start(false)
    }
    const resumeTimer = setTimeout(resume, 0)
    createRef.current = () => start(true)
    window.addEventListener("online", resume)
    return () => {
      disposed = true
      clearTimeout(resumeTimer)
      clearTimeout(retryTimer)
      window.removeEventListener("online", resume)
      createRef.current = null
    }
  }, [enabled, organizationId, recoveryKey, userId])

  return { note, creating: enabled && creating, error: enabled ? error : null, create: () => createRef.current?.(), close: () => setNote(null) }
}
