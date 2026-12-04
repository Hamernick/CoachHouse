import { useEffect, useState } from "react"
import { DocumentsLibraryTypeIcon } from "./documents-library-type-icon"
import type { LibraryItem } from "./documents-library-items"

export function DocumentPreviewPlaceholder({ table }: { table: boolean }) {
  return <div aria-hidden="true" className="w-full motion-safe:animate-pulse">
    {table ? <div className="grid grid-cols-3 gap-px bg-foreground/10 p-px">
      {Array.from({length: 15}, (_, i) => <span key={i} className="h-3 bg-card" />)}
    </div> : <div className="space-y-2">{["w-4/5", "w-full", "w-2/3", "w-5/6"].map(width =>
      <div key={width} className={`h-1.5 rounded-full bg-foreground/10 ${width}`} />)}</div>}
  </div>
}

export function documentSampleType(item: LibraryItem) {
  if (item.driveDocument || !item.previewPath) return null
  const name = item.uploadedFile?.name ?? item.name
  const mime = item.uploadedFile?.mimeType ?? (item.row?.source === "upload" ? item.row.document?.mime : item.row?.source === "policy" ? item.row.policy.document?.mime : "")
  if (/\.(csv|tsv)$/i.test(name) || /^(text\/csv|text\/tab-separated-values)$/i.test(mime ?? "")) return "table"
  return /\.(txt|md|markdown)$/i.test(name) || /^text\/(plain|markdown)$/i.test(mime ?? "") ? "text" : null
}

export function DocumentTextSample({ url, table, name }: { url: string; table: boolean; name: string }) {
  const [sample, setSample] = useState<string | string[][] | null>()
  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)
    let mounted = true
    async function load() {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store", headers: { Range: "bytes=0-8191" } })
      if (!response.ok || !response.body) throw new Error("Preview unavailable")
      const bytes = new Uint8Array(8192)
      let size = 0
      const reader = response.body.getReader()
      try {
        while (size < bytes.length) {
          const { done, value } = await reader.read()
          if (done) break
          const part = value.subarray(0, bytes.length - size)
          bytes.set(part, size)
          size += part.length
        }
      } finally { await reader.cancel().catch(() => undefined) }
      const text = new TextDecoder().decode(bytes.subarray(0, size))
      if (!table) return text.slice(0, 800)
      const { parse } = await import("papaparse")
      return parse<string[]>(text, { preview: 6, skipEmptyLines: true }).data.map(row => row.slice(0, 4))
    }
    void load().then(value => { if (mounted) setSample(value) }, () => { if (mounted) setSample(null) })
      .finally(() => clearTimeout(timeout))
    return () => { mounted = false; clearTimeout(timeout); controller.abort() }
  }, [url, table])
  if (sample === undefined) return <DocumentPreviewPlaceholder table={table} />
  if (!sample?.length) return <span className="m-auto"><DocumentsLibraryTypeIcon type={table ? "spreadsheet" : "document"} /></span>
  if (typeof sample === "string") return <span data-document-text-preview className="block whitespace-pre-wrap break-words">{sample}</span>
  return <table aria-label={`${name} table preview`} className="w-full table-fixed border-collapse text-[9px] leading-4">
    <tbody>{sample.map((row, index) => <tr key={index} className="first:bg-muted first:font-semibold">
      {row.map((cell, column) => <td key={column} className="truncate border border-foreground/15 px-1">{cell}</td>)}
    </tr>)}</tbody>
  </table>
}
