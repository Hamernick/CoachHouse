"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { saveDownloadBlob } from "@/lib/download-file"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import {
  listSavedDocumentPdfVersions, listSavedDocumentPptxVersions,
  openSavedDocumentPdfVersion, openSavedDocumentPptxVersion,
  saveManagedDocumentPdfVersion, saveManagedDocumentPptxVersion,
} from "../managed-document-actions"

export type FileVersionAccess = "read" | "edit" | null
type Props = {
  organizationId: string
  canvasId: string | null
  runId: string
  revision: string
  access: Exclude<FileVersionAccess, null>
  openLabel?: string
  format: "pdf" | "pptx"
}

const actions = {
  pdf: { save: saveManagedDocumentPdfVersion, list: listSavedDocumentPdfVersions, open: openSavedDocumentPdfVersion },
  pptx: { save: saveManagedDocumentPptxVersion, list: listSavedDocumentPptxVersions, open: openSavedDocumentPptxVersion },
}

export function ManagedDocumentVersion({ organizationId, canvasId, runId, revision, access, format, openLabel = "Download latest saved version" }: Props) {
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const [message, setMessage] = useState("")
  const active = useRef(false)
  const inFlight = useRef(false)

  useEffect(() => {
    active.current = true
    const invalidate = () => { active.current = false }
    const onHidden = () => { if (document.visibilityState === "hidden") invalidate() }
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, invalidate)
    document.addEventListener("visibilitychange", onHidden)
    return () => { invalidate(); unsubscribe(); document.removeEventListener("visibilitychange", onHidden) }
  }, [organizationId])

  async function handle(action: "save" | "open") {
    if (!active.current || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setMessage("")
    try {
      const file = actions[format]
      if (action === "save") {
        const result = await file.save({ organizationId, canvasId, runId, expectedSourceRevision: revision })
        if (!active.current) return
        if ("error" in result) { setMessage(result.error); return }
        setSaved(true)
        setMessage("Private version saved.")
      } else {
        const result = await file.list({ organizationId, sectionId: "chat-document-" + runId, limit: 1 })
        if (!active.current) return
        if ("error" in result) { setMessage(result.error); return }
        const latest = result.versions[0]
        if (!latest) { setMessage("No private version has been saved."); return }
        const opened = await file.open({ organizationId, fileId: latest.fileId, versionId: latest.versionId })
        if (!active.current) return
        if ("error" in opened) { setMessage(opened.error); return }
        saveDownloadBlob(new Blob([new Uint8Array(opened.bytes)], { type: opened.version.contentType }), opened.filename)
      }
    } catch {
      if (active.current) setMessage("The private version could not be confirmed. Try again.")
    } finally {
      inFlight.current = false
      if (active.current) setPending(false)
    }
  }

  return <div className="flex flex-wrap items-center gap-2 border-t pt-3">
    {access === "edit" && <Button type="button" size="sm" variant="outline" disabled={pending || saved}
      onClick={() => void handle("save")}>Save private version</Button>}
    <Button type="button" size="sm" variant="ghost" disabled={pending}
      onClick={() => void handle("open")}>{openLabel}</Button>
    <span role="status" className="text-sm text-muted-foreground">{message}</span>
  </div>
}

// The native section's history remains reachable after deleting the chat.
export function SavedPrivateFileDownload({ organizationId, sectionId, format }: {
  organizationId: string
  sectionId: string
  format: Props["format"]
}) {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let current = true
    setAvailable(false)
    void actions[format].list({ organizationId, sectionId, limit: 1 }).then(result => {
      if (current && "versions" in result && result.versions.length) setAvailable(true)
    }).catch(() => {})
    return () => { current = false }
  }, [organizationId, sectionId, format])
  if (!available) return null
  return <ManagedDocumentVersion organizationId={organizationId} canvasId={null} runId={sectionId.slice("chat-document-".length)}
    revision="" access="read" format={format} openLabel={`Download latest saved ${format.toUpperCase()}`} />
}
