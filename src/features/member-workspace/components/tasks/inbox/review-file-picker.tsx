"use client"

import { useEffect, useRef, useState } from "react"
import { WorkspaceFilePickerList } from "@/components/organization/org-profile-card/tabs/documents-tab/components/workspace-file-picker-list"
import { readLibraryFile } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-library-download"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { useWorkspaceFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"

export function ReviewFilePicker({ scope, onFile, onUpload }: {
  scope: DocumentLibraryScope
  onFile: (file: File) => void
  onUpload: () => void
}) {
  const library = useWorkspaceFileLibrary(scope)
  const pending = useRef<AbortController | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => () => { pending.current?.abort() }, [scope.organizationId, scope.userId])
  async function pick(item: LibraryItem) {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setReading(true)
    setError("")
    try {
      const file = await readLibraryFile(item, scope, request.signal)
      if (!request.signal.aborted) onFile(file)
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "Couldn’t read this file.")
    } finally {
      pending.current = null
      if (!request.signal.aborted) setReading(false)
    }
  }
  return <WorkspaceFilePickerList files={library.items.filter(item => !item.driveDocument || item.driveDocument.status === "available")}
    loading={library.loading} busy={reading} error={error || (library.failed ? "Some workspace files couldn’t be loaded." : "")}
    onPick={pick} onUpload={onUpload} />
}
