"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { IconCloudUpload, IconWorld } from "@tabler/icons-react"
import { DocumentPreviewPlaceholder, DocumentTextSample, documentSampleType } from "./document-text-sample"
import { cn } from "@/lib/utils"
import { useDocumentPreviewUrl } from "../hooks/use-document-preview-url"
import { DocumentsLibraryTypeIcon } from "./documents-library-type-icon"
import { DocumentPdfThumbnail } from "./document-pdf-thumbnail"
import {
  isEmptyDocumentSlot,
  type LibraryItem,
} from "./documents-library-items"

export function DocumentThumbnail({
  organizationId,
  item,
  compact,
  tile = false,
}: {
  organizationId?: string
  item: LibraryItem
  tile?: boolean
  compact: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null)
  const drivePreview = Boolean(item.driveDocument)
  const sampleType = documentSampleType(item)
  const supported =
    Boolean(sampleType) || drivePreview || item.fileType === "image" || item.fileType === "pdf"
  const preview = useDocumentPreviewUrl(
    item.previewPath,
    item.previewVersion,
    visible && supported,
    { organizationId, revalidate: true, imageResponse: drivePreview },
  )
  const previewUrl = preview.url
  const onError = useCallback(() => setFailedUrl(previewUrl), [previewUrl])

  const onReady = useCallback(() => setRenderedUrl(previewUrl), [previewUrl])

  useEffect(() => {
    const root = rootRef.current
    if (!root || !supported || !item.previewPath) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: "100px" }
    )
    observer.observe(root)
    return () => observer.disconnect()
  }, [item.previewPath, supported])

  const mediaReady = previewUrl && previewUrl === renderedUrl && previewUrl !== failedUrl
  const paper = tile && !isEmptyDocumentSlot(item) && item.fileType !== "image" && !mediaReady
  const googleWorkspace = Boolean(item.coreDriveSource || item.driveDocument?.mimeType.startsWith("application/vnd.google-apps."))
  const formatIcon = <DocumentsLibraryTypeIcon type={item.fileType} googleWorkspace={googleWorkspace} />
  return (
    <div
      ref={rootRef}
      data-preview-paper={paper || undefined}
      className={cn(
        "flex size-full min-h-0 items-center justify-center overflow-hidden p-2",
        tile && !paper && "absolute inset-[10%] size-auto p-0",
        item.contentPreview && "items-start justify-start px-3 py-2",
        paper && "absolute inset-x-[18.75%] top-[15%] bottom-0 h-auto w-auto rounded-t-xl bg-card p-[5%] text-left text-[11px] leading-relaxed shadow-sm dark:bg-[#303030]",
        paper && sampleType && !preview.error && "items-start justify-start",
        compact && "relative size-full rounded-md p-0",
        compact && (item.contentPreview || sampleType) && "border border-border bg-card p-1 text-[4px] leading-[1.5] [&_table]:text-[4px] [&_table]:leading-tight"
      )}
    >
      {item.contentPreview ? (
        <div
          className={cn("line-clamp-7 w-full text-left text-xs leading-relaxed break-words whitespace-pre-line", compact && "text-[4px]")}
          data-document-text-preview
          aria-label={`${item.name} text preview`}
        >
          {item.contentPreview}
        </div>
      ) : previewUrl && previewUrl !== failedUrl ? (
        drivePreview || item.fileType === "image" ? (
          <>
            {tile && !mediaReady && <div aria-hidden="true" className="absolute inset-0 grid place-items-center">
              {formatIcon}
            </div>}
            {/* Authenticated document previews bypass the public image optimizer. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt={`${item.name} preview`}
              width={320}
              height={320}
              loading="lazy"
              className={cn("relative h-auto max-h-full w-auto max-w-full rounded-lg object-contain", tile && !mediaReady && "opacity-0")}
              onLoad={onReady}
              onError={onError}
            />
          </>
        ) : sampleType ? (
          <DocumentTextSample key={previewUrl} url={previewUrl} name={item.name} table={sampleType === "table"} />
        ) : (
          <DocumentPdfThumbnail
            key={previewUrl}
            url={previewUrl}
            name={item.name}
            onError={onError}
            onReady={onReady}
          />
        )
      ) : visible && sampleType && item.previewPath && !preview.error && !previewUrl ? (
        <DocumentPreviewPlaceholder table={item.fileType === "spreadsheet"} />
      ) : isEmptyDocumentSlot(item) ? (
        <IconCloudUpload
          className="text-muted-foreground size-5 shrink-0"
          aria-hidden
        />
      ) : /\.html?$/i.test(item.name) ? (
        <IconWorld className="size-7" aria-hidden />
      ) : (
        formatIcon
      )}
    </div>
  )
}
