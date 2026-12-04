"use client"

import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { useState, type ReactNode, type RefObject } from "react"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { Skeleton } from "@/components/ui/skeleton"
import { ParticleFileViewer } from "./particle-file-viewer"
import { ParticleFrame } from "./particle-frame"
import { ParticlePhotoMedia } from "./particle-photo-media"
import { useParticleSurface } from "./particle-surface"
import { PARTICLE_CAPTION_HEIGHT } from "../lib/particle-assignment-geometry"

export function ParticlePhotoView({ host, url, title, alt, width, height, selected, sourceError, retry, actions, onDimensions, originalUrl }: {
  host: RefObject<HTMLElement | null>
  url: string | null
  title: string
  alt: string
  width: number
  height: number
  selected: boolean
  originalUrl?: string | null
  sourceError: string | null
  retry: () => void
  actions: (preview: () => void) => ReactNode
  onDimensions?: (width: number, height: number) => void
}) {
  const surface = useParticleSurface()
  const [preview, setPreview] = useState(false)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const error = sourceError ?? (url && failedUrl === url ? "Image unavailable. Try loading it again." : null)
  return (
    <ParticleFrame selected={selected} flush>
      {actions(() => setPreview(true))}
      <figure className="particle-file-figure" ref={host} {...surface()}>
        <div
          className={`particle-file-preview bg-muted relative overflow-hidden ${WORKSPACE_PARTICLE_CHROME.insetCorner}`}
          style={{
            aspectRatio: width / height,
          }}
        >
          {(!url || loadedUrl !== url) && !error && (
            <Skeleton
              className="absolute inset-0 motion-reduce:animate-none"
              aria-label="Loading image"
            />
          )}
          {url && !error ? (
            <ParticlePhotoMedia
              draggable={false}
              className="h-full w-full object-contain"
              src={url}
              alt={alt}
              width={width}
              height={height}
              onLoad={event => { setLoadedUrl(url); onDimensions?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight) }}
              onError={() =>
                setFailedUrl(url)
              }
            />
          ) : (
            <div
              className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-center text-xs"
              role="status"
            >
              <span>{error ?? "Loading image…"}</span>
              {error && (
                <Button color="secondary"
                  type="button"
                  variant="outline"
                  size="md"
                  className="nodrag nopan"
                  onClick={() => { setFailedUrl(null); retry() }}
                >
                  Retry image
                </Button>
              )}
            </div>
          )}
        </div>
        <figcaption
          {...surface()}
          className="truncate px-3 text-sm font-medium"
          style={{
            height: PARTICLE_CAPTION_HEIGHT,
            lineHeight: `${PARTICLE_CAPTION_HEIGHT}px`,
          }}
          title={title}
        >
          {title}
        </figcaption>
      </figure>
      <ParticleFileViewer
        open={preview}
        onOpenChange={setPreview}
        title={title}
        origin={host}
        url={originalUrl}
      >
        {url && !error ? (
          <ParticlePhotoMedia
            src={url}
            alt={alt}
            width={width}
            height={height}
            className="h-full w-full object-contain p-3"
          />
        ) : (
          <p className="text-sm">{error ?? "Loading image…"}</p>
        )}
      </ParticleFileViewer>
    </ParticleFrame>
  )
}
