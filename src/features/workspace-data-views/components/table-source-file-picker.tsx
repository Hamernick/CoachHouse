"use client"

import { useEffect, useRef, useState } from "react"
import { isLibrarySpreadsheet, type LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { WorkspaceFilePickerList } from "@/components/organization/org-profile-card/tabs/documents-tab/components/workspace-file-picker-list"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"
import { useWorkspaceFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"
import { SPREADSHEET_MAX_BYTES } from "@/lib/workspace/spreadsheet-file"

export default function TableSourceFilePicker({ scope, onFile, onUpload }: {
  scope: DocumentLibraryScope
  onFile: (file: File) => void
  onUpload: () => void
}) {
  const library = useWorkspaceFileLibrary(scope)
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => () => request.current?.abort(), [scope])

  async function pick(item: LibraryItem) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError("")
    try {
      const { readLibraryFile } = await import("@/components/organization/org-profile-card/tabs/documents-tab/components/document-library-download")
      const file = await readLibraryFile(item, scope, controller.signal, SPREADSHEET_MAX_BYTES)
      if (!controller.signal.aborted) onFile(file)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Couldn’t read the file.")
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <WorkspaceFilePickerList files={library.items.filter(isLibrarySpreadsheet)} busy={busy} loading={library.loading}
    error={error || (library.failed ? "Some workspace files couldn’t be loaded." : "")} onPick={pick} onUpload={onUpload} />
}
