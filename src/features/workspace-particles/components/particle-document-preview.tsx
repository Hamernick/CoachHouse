"use client"

import { ParticleButton as Button, ParticleButtonLink } from "@/components/ui/particle-ui"

import { useCallback, useState } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { motion, useReducedMotion } from "motion/react"
import { WorkspaceFileTable } from "@/components/workspace/workspace-file-table"

import { Skeleton } from "@/components/ui/skeleton"
import { DocumentPdfViewer } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-pdf-viewer"
import { useParticleDocumentContent } from "../hooks/use-particle-document-content"
import type { ParticleDocument } from "../lib/particle-file"
import { boundedDocumentText } from "../lib/particle-document-content"

export function ParticleDocumentPreview({
  file,
  url,
  expanded,
  retry,
  pdfPage,
  onPdfPageChange,
  text,
}: {
  file: ParticleDocument
  url: string
  expanded: boolean
  pdfPage: number
  onPdfPageChange: (page: number) => void
  retry: () => void
  text?: string | null
}) {
  const loaded = useParticleDocumentContent(url, file.format)
  const content =
    file.format === "roadmap" && text !== null && text !== undefined
      ? boundedDocumentText(text)
      : loaded.content
  const error = loaded.error
  const [pdfFailed, setPdfFailed] = useState(false)
  const reduced = useReducedMotion()
  const onPdfError = useCallback(() => setPdfFailed(true), [])
  const failure = error || (pdfFailed ? "This PDF could not be displayed." : null)
  if (failure)
    return (
      <div
        role="alert"
        className={expanded ? "flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs" : "flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-center text-xs"}
      >
        <p>{failure}</p>
        <Button color="secondary" variant="outline" size="md" onClick={retry}>
          Retry preview
        </Button>
        <ParticleButtonLink color="secondary" variant="ghost" size="md" href={url} target="_blank" rel="noopener noreferrer">
            Open original
          </ParticleButtonLink>
      </div>
    )
  if (file.format === "pdf")
    return (
      <DocumentPdfViewer
        url={url}
        name={file.name}
        onError={onPdfError}
        compact={!expanded}
        rasterSize={expanded ? 1600 : 640}
        currentPage={pdfPage}
        onPageChange={onPdfPageChange}
      />
    )
  if (file.format === "link")
    return (
      <div className={expanded ? "flex h-full flex-col items-center justify-center gap-3 p-5 text-center text-sm" : "flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-center text-sm"}>
        <p>{file.name}</p>
        <ParticleButtonLink color="secondary" variant="outline" size="md" href={url} target="_blank" rel="noopener noreferrer">
            Open original
          </ParticleButtonLink>
      </div>
    )
  if (file.format === "doc")
    return (
      <div className={expanded ? "flex h-full flex-col items-center justify-center gap-3 p-5 text-center text-sm" : "flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-center text-sm"}>
        <p>Save this Word document as .docx or PDF for an inline preview.</p>
        <ParticleButtonLink color="secondary" variant="outline" size="md" href={url} target="_blank" rel="noopener noreferrer">
            Open original
          </ParticleButtonLink>
      </div>
    )
  if (!content)
    return (
      <Skeleton
        className="size-full min-h-0 motion-reduce:animate-none"
        role="status"
        aria-label="Loading file preview"
      />
    )
  const textPreview =
    content.kind === "text"
      ? expanded
        ? content.text
        : content.text.slice(0, 3000)
      : ""
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduced ? 0 : 0.12 }}
      className="flex h-full min-h-0 flex-col overflow-y-auto"
    >
      <div
        className={`flex-1 overflow-auto overscroll-contain ${expanded ? "min-h-0 p-5 sm:p-8" : "min-h-12 p-2"}`}
      >
        {content.kind === "table" ? (
          <WorkspaceFileTable key={url} rows={content.rows} title={file.name} compact={!expanded}/>
        ) : file.format === "md" || file.format === "roadmap" ? (
          <div className="prose prose-sm dark:prose-invert mx-auto max-w-3xl [overflow-wrap:anywhere] break-words">
            <Markdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => (
                  <span className="text-muted-foreground">
                    [{alt || "Image"}]
                  </span>
                ),
                a: ({ children, href }) => (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                ),
              }}
            >
              {textPreview || "Empty document."}
            </Markdown>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl text-sm leading-relaxed break-words whitespace-pre-wrap">
            {textPreview || "Empty document."}
          </div>
        )}
      </div>
      {(content.truncated || file.format === "docx") && (
        <p className="text-muted-foreground shrink-0 px-4 py-2 text-xs">
          {content.truncated
            ? "Preview shortened. Open the original for the full file."
            : "Text preview · Open the original for Word formatting."}
        </p>
      )}
    </motion.div>
  )
}
