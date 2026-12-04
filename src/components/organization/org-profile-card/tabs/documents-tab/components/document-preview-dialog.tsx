"use client"

import { useCanvasDocumentSource } from "@/components/workspace/workspace-canvas-source-context"

import { useCallback, useEffect, useState, type RefObject } from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"

import { useDocumentPreviewUrl } from "../hooks/use-document-preview-url"
import type { LibraryItem } from "./documents-library-items"
import { DocumentPdfViewer } from "./document-pdf-viewer"

function DocumentTextPreview({ url }: { url: string }) {
  const [text, setText] = useState<string>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal })
        if (!response.ok || !response.body) throw new Error("Preview unavailable")
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let content = "", remaining = 1_000_000
        try {
          while (remaining > 0) {
            const { done, value } = await reader.read()
            if (done) break
            content += decoder.decode(value.subarray(0, remaining), { stream: true })
            remaining -= value.byteLength
          }
        } finally { await reader.cancel().catch(() => undefined) }
        if (!controller.signal.aborted) setText(content + decoder.decode() + (remaining <= 0 ? "\n\nPreview truncated. Showing the first 1 MB." : ""))
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
    })()
    return () => controller.abort()
  }, [url])
  if (error) return <p role="alert" className="p-4 text-sm">This preview could not be displayed.</p>
  if (text === undefined) return <Skeleton className="size-full" aria-label="Loading document preview" />
  return <pre className="size-full overflow-auto whitespace-pre-wrap break-words p-4 text-sm">{text}</pre>
}

export function DocumentPreviewContent({ item, organizationId, fullScreen, embedded = false }: {
  item: LibraryItem; organizationId?: string; fullScreen: boolean; embedded?: boolean
}) {
  useCanvasDocumentSource("file", item.uploadedFile?.id)
  const driveThumbnail = Boolean(item.driveDocument)
  const preview = useDocumentPreviewUrl(
    item.previewPath,
    item.previewVersion,
    true,
    { organizationId, imageResponse: driveThumbnail, revalidate: true },
  )
  const originalUrl = preview.url ? (item.driveDocument?.webViewLink ?? preview.url) : null
  const mime = item.uploadedFile?.mimeType ??
    (item.row?.source === "upload" ? item.row.document?.mime : item.row?.source === "policy" ? item.row.policy.document?.mime : null)
  const textPreview = fullScreen && mime?.startsWith("text/")
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const onPreviewError = useCallback(
    () => setFailedUrl(preview.url),
    [preview.url]
  )
  const error =
    preview.error ||
    (preview.url && preview.url === failedUrl
      ? "This preview could not be displayed."
      : null)
  return (
    <>
      {!embedded && <DialogHeader className="pr-10">
        <DialogTitle className="break-words">{preview.error ? "Document preview" : item.name}</DialogTitle>
        <DialogDescription>
          {driveThumbnail ? "Google Drive thumbnail preview" : "Document preview"}
        </DialogDescription>
      </DialogHeader>}
      <div className={cn("bg-muted/40 flex min-h-0 items-center justify-center overflow-hidden rounded-lg", fullScreen ? "flex-1" : "h-[65dvh]")}>
        {error ? (
          <div className={cn("flex flex-col items-center gap-2", embedded ? "max-h-full overflow-y-auto overscroll-contain p-2" : "p-4")}>
            <p role="alert" className="text-sm">
              {error}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setFailedUrl(null)
                preview.retry()
              }}
            >
              Retry preview
            </Button>
          </div>
        ) : !preview.url ? (
          <Skeleton
            className="size-full"
            aria-label="Loading document preview"
          />
        ) : driveThumbnail || item.fileType === "image" ? (
          // Private signed files bypass the public image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.url}
            alt={item.name}
            width={1200}
            height={1200}
            className="size-full object-contain"
            onError={() => setFailedUrl(preview.url)}
          />
        ) : textPreview ? (
          <DocumentTextPreview key={preview.url} url={preview.url} />
        ) : !fullScreen || item.fileType === "pdf" ? (
          <DocumentPdfViewer
            key={preview.url}
            compact={embedded}
            url={preview.url}
            name={item.name}
            onError={onPreviewError}
          />
        ) : <p className="p-4 text-sm text-muted-foreground">{embedded ? "Preview unavailable for this file type." : "Open the original to view this file type."}</p>}
      </div>
      {!embedded && originalUrl ? (
        <div className="flex justify-end">
          <Button variant="outline" asChild>
            <a href={originalUrl} target="_blank" rel="noopener noreferrer">
              Open original
            </a>
          </Button>
        </div>
      ) : null}
    </>
  )
}

export function DocumentPreviewDialog({
  item,
  organizationId,
  onClose,
  returnFocusRef,
  fullScreen = false,
}: {
  item: LibraryItem | null
  organizationId?: string
  onClose: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
  fullScreen?: boolean
}) {
  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent

        className={fullScreen
          ? "inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col rounded-none border-0 p-4 sm:max-w-none sm:p-6"
          : "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl"}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current?.focus({ preventScroll: true })
        }}
      >
        {item ? (
          <DocumentPreviewContent
            key={`${item.id}:${item.previewVersion}`}
            item={item}
            organizationId={organizationId}
            fullScreen={fullScreen}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
