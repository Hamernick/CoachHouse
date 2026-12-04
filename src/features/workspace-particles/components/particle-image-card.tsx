"use client"

import { useEffect, useRef, useState } from "react"
import { useDocumentPreviewUrl } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-preview-url"
import { getParticleDocument } from "../lib/particle-file"
import { getParticleImage, imageFileEndpoint } from "../lib/particle-image"
import { particleDocumentEndpoint, particleDocumentOriginal } from "../lib/particle-library-document"
import { ParticlePhotoView } from "./particle-photo-view"
import { ParticleActionMenu } from "./particle-action-menu"
import type { ParticleNodeData } from "./particle-node"

type ImageCardProps = { data: ParticleNodeData; selected: boolean; controls: boolean }

export function ParticleImageCard(props: ImageCardProps) {
  const particle = props.data.particle
  const image = getParticleImage(particle)
  const file = getParticleDocument(particle)
  if (!image && file?.format !== "image") return null
  const drive = file?.source?.kind === "drive" ? file.source : null
  const path = image ? imageFileEndpoint(particle.workspaceId, image.fileId)
    : drive ? `/api/integrations/google-drive/documents/${encodeURIComponent(drive.id)}/preview`
    : file ? particleDocumentEndpoint(particle.workspaceId, file) : null
  return <ImageSurface key={JSON.stringify([particle.workspaceId, path, file?.source])} {...props} path={path ?? undefined}
    drive={Boolean(drive)} width={image?.width} height={image?.height} alt={image?.alt || particle.title}
    original={file ? particleDocumentOriginal(file) : null} referenced={Boolean(file)} />
}

function ImageSurface({ data, selected, controls, path, drive, width, height, original, referenced, alt }: ImageCardProps & {
  path?: string; drive: boolean; width?: number; height?: number; original: string | null; referenced: boolean; alt: string
}) {
  const host = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [pixels, setPixels] = useState<{ width: number; height: number } | null>(null)
  const { particle } = data
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: "200px" })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  const preview = useDocumentPreviewUrl(path, undefined, visible, {
    organizationId: particle.workspaceId, imageResponse: drive, privateFile: !drive, revalidate: true,
  })
  return <ParticlePhotoView host={host} url={preview.url} title={particle.title} alt={alt}
    width={width ?? pixels?.width ?? 400} height={height ?? pixels?.height ?? 300} selected={selected}
    originalUrl={referenced ? original ?? preview.url : undefined}
    sourceError={preview.error ?? (!path ? "Image preview unavailable." : null)} retry={preview.retry}
    onDimensions={referenced ? (w, h) => {
      if (w && h) setPixels(old => old?.width === w && old.height === h ? old : { width: w, height: h })
    } : undefined}
    actions={expand => controls && <ParticleActionMenu data={data} selected={selected} onPreview={expand} />} />
}
