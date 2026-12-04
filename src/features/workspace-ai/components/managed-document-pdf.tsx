"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ManagedDocumentVersion, type FileVersionAccess } from "./managed-document-version"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DocumentPdfViewer } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-pdf-viewer"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { exportManagedDocument } from "../managed-document-actions"

type Props = { organizationId: string; canvasId: string | null; runId: string; title: string }
type Preview = { url: string; revision: string; fileVersions: FileVersionAccess }

function pdfUrl(bytes: Uint8Array) {
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }))
}

export function ManagedDocumentPdf({ organizationId, canvasId, runId, title }: Props) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState("")
  const [downloading, setDownloading] = useState(false)
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const changeOpen = useCallback((value: boolean) => {
    invalidate()
    setOpen(value)
    setPreview(null)
    setError("")
    setDownloading(false)
  }, [invalidate])
  const renderError = useCallback(() => setError("This PDF could not be displayed."), [])

  useEffect(() => {
    if (!open) return
    const request = generation.current
    let url: string | undefined
    const dismiss = () => changeOpen(false)
    const hidden = () => { if (document.visibilityState === "hidden") dismiss() }
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, dismiss)
    document.addEventListener("visibilitychange", hidden)
    void exportManagedDocument({ organizationId, canvasId, runId }, "pdf").then(result => {
      if (request !== generation.current) return
      if ("error" in result) { setError(result.error); return }
      url = pdfUrl(result.bytes)
      setPreview({ url, revision: result.provenance.sourceRevision, fileVersions: result.fileVersions })
    }).catch(() => { if (request === generation.current) setError("The PDF could not be loaded.") })
    return () => {
      invalidate()
      unsubscribe()
      document.removeEventListener("visibilitychange", hidden)
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, organizationId, canvasId, runId, changeOpen, invalidate])

  async function download() {
    if (!preview || downloading) return
    const request = generation.current
    setDownloading(true)
    try {
      const result = await exportManagedDocument({ organizationId, canvasId, runId }, "pdf", preview.revision)
      if (request !== generation.current) return
      if ("error" in result) { setPreview(null); setError(result.error); return }
      const link = document.createElement("a")
      const url = pdfUrl(result.bytes)
      link.href = url
      link.download = result.filename
      document.body.append(link)
      try { link.click() }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    } catch {
      if (request === generation.current) { setPreview(null); setError("The PDF could not be downloaded.") }
    } finally { if (request === generation.current) setDownloading(false) }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Preview PDF</Button></DialogTrigger>
    <DialogContent aria-describedby={undefined} className="flex h-[min(85dvh,54rem)] max-w-3xl flex-col sm:max-w-3xl">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      {error ? <p role="alert">{error}</p> : preview ? <div className="min-h-0 flex-1">
        <DocumentPdfViewer url={preview.url} name={title} onError={renderError} />
      </div> : <p role="status">Loading PDF…</p>}
      {preview && <Button type="button" variant="outline" className="self-end" disabled={downloading} onClick={() => void download()}>
        {downloading ? "Downloading…" : "Download PDF"}
      </Button>}
      {preview?.fileVersions && <ManagedDocumentVersion key={preview.revision} organizationId={organizationId} canvasId={canvasId}
        runId={runId} revision={preview.revision} access={preview.fileVersions} format="pdf" />}
    </DialogContent>
  </Dialog>
}
