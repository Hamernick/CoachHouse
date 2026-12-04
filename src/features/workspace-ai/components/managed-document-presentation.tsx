"use client"

import { useEffect, useRef, useState } from "react"
import { ManagedDocumentVersion, type FileVersionAccess } from "./managed-document-version"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { exportManagedDocument } from "../managed-document-actions"

type Props = { organizationId: string; canvasId: string | null; runId: string; title: string }
type Preview = { slides: { heading: string; lines: string[] }[]; revision: string; fileVersions: FileVersionAccess }

export function ManagedDocumentPresentation({ organizationId, canvasId, runId, title }: Props) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [slide, setSlide] = useState(0)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const generation = useRef(0)
  function close() {
    generation.current++
    setOpen(false)
    setPreview(null)
    setPending(false)
    setSlide(0)
    setError("")
  }
  useEffect(() => {
    if (!open) return
    const request = ++generation.current
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, close)
    const hide = () => { if (document.visibilityState === "hidden") close() }
    document.addEventListener("visibilitychange", hide)
    void exportManagedDocument({ organizationId, canvasId, runId }, "pptx").then(result => {
      if (request !== generation.current) return
      if ("error" in result) setError(result.error)
      else setPreview({ slides: result.slides, revision: result.provenance.sourceRevision, fileVersions: result.fileVersions })
    }).catch(() => { if (request === generation.current) setError("The presentation could not be opened.") })
    const invalidate = () => { generation.current++ }
    return () => { invalidate(); unsubscribe(); document.removeEventListener("visibilitychange", hide) }
  }, [open, organizationId, canvasId, runId])

  async function download() {
    if (!preview || pending) return
    const request = generation.current
    setPending(true)
    try {
      const result = await exportManagedDocument({ organizationId, canvasId, runId }, "pptx", preview.revision)
      if (request !== generation.current) return
      if ("error" in result) { setPreview(null); setError(result.error); return }
      const url = URL.createObjectURL(new Blob([new Uint8Array(result.bytes)], { type: result.provenance.contentType }))
      const link = document.createElement("a")
      link.href = url
      link.download = result.filename
      document.body.append(link)
      try { link.click() } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    } catch { if (request === generation.current) { setPreview(null); setError("The presentation could not be downloaded.") } }
    finally { if (request === generation.current) setPending(false) }
  }

  const page = preview?.slides[slide]
  return <Dialog open={open} onOpenChange={value => value ? setOpen(true) : close()}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Preview slides</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!error && !page && <p role="status">Preparing slides…</p>}
      {preview && page && <>
        <article aria-label={`Slide ${slide + 1}`} className="aspect-video overflow-auto whitespace-pre-line rounded-xl border bg-card p-5 text-card-foreground">
          <h3 className="text-lg font-semibold">{page.heading}</h3>
          <p className="mt-3 text-sm">{page.lines.join("\n")}</p>
        </article>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={slide === 0} onClick={() => setSlide(slide - 1)}>Previous</Button>
          <span aria-live="polite" className="text-xs tabular-nums">{slide + 1} of {preview.slides.length}</span>
          <Button type="button" variant="outline" size="sm" disabled={slide + 1 >= preview.slides.length} onClick={() => setSlide(slide + 1)}>Next</Button>
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={download}>{pending ? "Downloading…" : "Download PPTX"}</Button>
        </div>
      </>}
      {preview?.fileVersions && <ManagedDocumentVersion key={preview.revision} organizationId={organizationId} canvasId={canvasId}
        runId={runId} revision={preview.revision} access={preview.fileVersions} format="pptx" />}
    </DialogContent>
  </Dialog>
}
