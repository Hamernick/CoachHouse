"use client"

import { useEffect } from "react"
import { z } from "zod"
import { noteDocumentSchema } from "../lib/particle-notes"
import { NOTES_CHANGED_EVENT } from "@/lib/modules/notes-events"
import { type DocumentListReader, documentLibraryUrl, useDocumentLibraryRead, type DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"

const responseSchema = z.object({ notes: z.array(noteDocumentSchema) })
async function readNotes(readList: DocumentListReader, scope: DocumentLibraryScope) {
  return readList(documentLibraryUrl("/api/account/workspace-notes", scope), responseSchema.parse)
}

export function useNoteDocuments(scope: DocumentLibraryScope) {
  const library = useDocumentLibraryRead(scope, readNotes)
  const reload = library.refresh
  useEffect(() => {
    window.addEventListener(NOTES_CHANGED_EVENT, reload)
    return () => window.removeEventListener(NOTES_CHANGED_EVENT, reload)
  }, [reload])
  return { notes: library.data?.notes ?? [], error: library.error, loading: library.loading, reload }
}
