"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { saveDownloadBlob } from "@/lib/download-file"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { changeFundingApplicationFile, downloadFundingApplicationFile, getFundingApplicationFiles } from "../matching-actions"
import type { ResourceMatchTarget } from "../matching-types"

type Page = Extract<Awaited<ReturnType<typeof getFundingApplicationFiles>>, { files: unknown }>
type SavedFile = Page["files"][number]
type Mode = "list" | "choices"

export function FundingApplicationFiles({ target, matchId, canEdit }: { target: ResourceMatchTarget; matchId: string; canEdit: boolean }) {
  const [mode, setMode] = useState<Mode>("list")
  const [page, setPage] = useState<Page | null>(null)
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(false)
  const generation = useRef(0)
  const busy = useRef(false)

  function close() {
    generation.current++
    busy.current = false
    setPending(false)
    setPage(null)
    setMessage("")
  }
  useEffect(() => {
    const unsubscribe = subscribeWorkspaceAccessChanged(target.organizationId, close)
    const hide = () => { if (document.visibilityState === "hidden") close() }
    document.addEventListener("visibilitychange", hide)
    const invalidate = () => { generation.current++ }
    return () => { invalidate(); unsubscribe(); document.removeEventListener("visibilitychange", hide) }
  }, [target.organizationId])

  async function run(action: Mode | "attach" | "remove" | "open", ref?: SavedFile, after?: string | null) {
    if (busy.current) return
    const current = ++generation.current
    const destination = { target, matchId }
    busy.current = true
    setPending(true)
    setMessage("")
    try {
      if (action === "open" && ref) {
        const result = await downloadFundingApplicationFile({ ...destination, fileId: ref.fileId, versionId: ref.versionId })
        if (generation.current !== current) return
        if ("error" in result) throw Error(result.error)
        saveDownloadBlob(new Blob([new Uint8Array(result.bytes)], { type: result.contentType }), result.filename)
        return
      }
      if ((action === "attach" || action === "remove") && ref) {
        const changed = await changeFundingApplicationFile({ ...destination, fileId: ref.fileId, versionId: ref.versionId }, action)
        if (generation.current !== current) return
        if ("error" in changed) throw Error(changed.error)
      }
      const nextMode = action === "choices" ? "choices" : "list"
      const result = await getFundingApplicationFiles({ ...destination, after }, nextMode)
      if (generation.current !== current) return
      if ("error" in result) throw Error(result.error)
      setPage(previous => after && previous ? { ...result, files: [...previous.files, ...result.files] } : result)
      setMode(nextMode)
      if (action === "attach") setMessage("File attached.")
      if (action === "remove") setMessage("Attachment removed.")
    } catch (error) {
      if (generation.current === current) {
        setPage(null)
        setMessage(error instanceof Error ? error.message : "Application files could not be opened.")
      }
    } finally {
      if (generation.current === current) { busy.current = false; setPending(false) }
    }
  }

  return <div className="my-2 space-y-2" aria-busy={pending}>
    {!page ? <Button type="button" variant="outline" size="sm" disabled={pending}
      onClick={() => void run("list")}>Supporting files</Button> :
      <section aria-label="Supporting files" className="space-y-2 rounded-xl border p-3 text-sm">
        <h3 className="font-medium">{mode === "choices" ? "Choose a saved file version" : "Supporting files"}</h3>
        {page.files.length === 0 && <p className="text-muted-foreground">
          {mode === "choices" ? "No saved grant PDFs or presentations are available to attach." : "No files attached."}
        </p>}
        {page.files.length > 0 && <ul className="space-y-1">{page.files.map(file =>
          <li key={file.versionId} className="flex flex-wrap items-center gap-2">
            <span className="mr-auto break-words">{file.title} · {file.format.toUpperCase()} · v{file.sequence}</span>
            {mode === "choices" ? <Button type="button" size="sm" variant="outline" disabled={pending}
              onClick={() => void run("attach", file)}>Attach</Button> : <>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void run("open", file)}>Download</Button>
              {canEdit && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void run("remove", file)}>Remove</Button>}
            </>}
          </li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          {page.after && <Button type="button" size="sm" disabled={pending} variant="outline" onClick={() => void run(mode, undefined, page.after)}>Show more</Button>}
          {canEdit && <Button type="button" size="sm" disabled={pending} variant="outline"
            onClick={() => void run(mode === "choices" ? "list" : "choices")}>{mode === "choices" ? "Back to attachments" : "Attach saved file"}</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={close}>Close</Button>
        </div>
      </section>}
    {message && <p role="status" className="text-xs">{message}</p>}
  </div>
}
