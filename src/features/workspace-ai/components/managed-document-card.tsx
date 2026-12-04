"use client"

import { useEffect, useRef, useState } from "react"
import { ReplyAction, ReplyActions } from "./reply-actions"
import { ManagedDocumentPresentation } from "./managed-document-presentation"
import { ManagedDocumentPdf } from "./managed-document-pdf"
import SaveIcon from "lucide-react/dist/esm/icons/save"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import { Button } from "@/components/ui/button"
import { getWorkspaceRoadmapDrawerPath } from "@/lib/workspace/routes"
import { exportManagedDocument, readManagedDocument, saveManagedDocument } from "../managed-document-actions"
import type { ManagedDocumentDraft } from "../lib/managed-document-draft"

type Props = { draft: ManagedDocumentDraft; organizationId: string; canvasId: string | null; runId: string; disabled: boolean }

export function ManagedDocumentCard({ draft, organizationId, canvasId, runId, disabled }: Props) {
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)
  const [pending, setPending] = useState<"check" | "save" | "export" | null>("check")
  const [error, setError] = useState("")
  const current = useRef(false)
  const scope = { organizationId, canvasId, runId }
  useEffect(() => {
    current.current = true
    let checking = true
    void readManagedDocument({ organizationId, canvasId, runId }).then(result => {
      if (!checking) return
      if ("document" in result) setSaved(result.document)
    }).catch(() => {}).finally(() => { if (checking) setPending(null) })
    return () => { checking = false; current.current = false }
  }, [organizationId, canvasId, runId])

  async function save() {
    setPending("save"); setError("")
    try {
      const result = await saveManagedDocument(scope)
      if (!current.current) return
      if ("document" in result) setSaved(result.document)
      else setError(result.error)
    } catch { if (current.current) setError("Save could not be confirmed. Retry to recover the same document.") }
    finally { if (current.current) setPending(null) }
  }

  async function download() {
    setPending("export"); setError("")
    try {
      const result = await exportManagedDocument(scope)
      if (!current.current) return
      if ("error" in result) { setError(result.error); return }
      const link = document.createElement("a")
      const url = URL.createObjectURL(new Blob([result.content], { type: "text/html;charset=utf-8" }))
      link.href = url
      link.download = result.filename
      document.body.append(link)
      try { link.click() }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    } catch { if (current.current) setError("The document could not be downloaded. Try again.") }
    finally { if (current.current) setPending(null) }
  }

  return <><section aria-label={saved?.title ?? draft.title} aria-busy={Boolean(pending)} className="space-y-3 rounded-xl border bg-background p-3 text-sm">
    <strong className="block break-words">{saved?.title ?? draft.title}</strong>
    {!saved && <p className="whitespace-pre-wrap break-words">{draft.body}</p>}
    {saved && (
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm" className="touch-manipulation [@media(pointer:coarse)]:min-h-[var(--workspace-chat-touch-target,44px)]">
          <a href={getWorkspaceRoadmapDrawerPath(saved.id)}>Open document</a>
        </Button>
        <ManagedDocumentPdf key={[organizationId, canvasId, runId].join("/")} {...scope} title={saved.title} />
        <ManagedDocumentPresentation key={["slides", organizationId, canvasId, runId].join("/")} {...scope} title={saved.title} />
        <Button type="button" variant="ghost" size="sm"
          disabled={Boolean(pending)} onClick={() => void download()}>
          {pending === "export" && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
          Download HTML
        </Button>
      </div>
    )}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
  <ReplyActions text={saved ? saved.title : [draft.title, draft.body].join("\n\n")}>
    {!saved && <ReplyAction label="Save document" disabled={disabled || Boolean(pending)} onClick={() => void save()}>
      {pending ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <SaveIcon aria-hidden />}
    </ReplyAction>}
  </ReplyActions></>
}
