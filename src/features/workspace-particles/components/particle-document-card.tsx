"use client"

import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { ParticleButton as Button, ParticleButtonLink } from "@/components/ui/particle-ui"

import dynamic from "next/dynamic"
import { useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { getParticleDocument } from "../lib/particle-file"
import { useParticleFileUrl } from "../hooks/use-particle-file-url"
import { ParticleActionMenu } from "./particle-action-menu"
import { SavedParticleEmailDraft } from "./saved-particle-email-draft"
import { ParticleFrame, ParticleBody } from "./particle-frame"
import { particleDrivePreviewUrl } from "../lib/particle-drive-preview"
import { ParticleDrivePreview } from "./particle-drive-preview"
import { ParticleFileViewer } from "./particle-file-viewer"
import { useParticleSurface } from "./particle-surface"
import type { ParticleNodeData } from "./particle-node"

const Preview = dynamic(
  () =>
    import("./particle-document-preview").then(
      (module) => module.ParticleDocumentPreview
    ),
  {
    ssr: false,
    loading: () => (
      <Skeleton
        className="size-full motion-reduce:animate-none"
        role="status"
        aria-label="Loading preview"
      />
    ),
  }
)
export function ParticleDocumentCard({
  data,
  selected,
  controls,
}: {
  data: ParticleNodeData
  selected: boolean
  controls: boolean
}) {
  const file = getParticleDocument(data.particle)
  if (!file) return null
  return (
    <DocumentSurface
      key={`${data.particle.workspaceId}:${file.fileId ?? JSON.stringify(file.source)}`}
      data={data}
      selected={selected}
      controls={controls}
      file={file}
    />
  )
}
function DocumentSurface({
  data,
  selected,
  controls,
  file,
}: {
  data: ParticleNodeData
  selected: boolean
  controls: boolean
  file: NonNullable<ReturnType<typeof getParticleDocument>>
}) {
  const [pdfPage, setPdfPage] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const [driveRefresh, setDriveRefresh] = useState(0)
  const drivePreviewUrl = particleDrivePreviewUrl(file)
  const preview = useParticleFileUrl(data.particle.workspaceId, file, expanded)
  const surface = useParticleSurface()
  const content = (full: boolean) =>
    drivePreviewUrl ? (
      full ? (
        <ParticleDrivePreview key={driveRefresh} url={drivePreviewUrl} name={file.name} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-center text-sm">
          <Button color="secondary" variant="outline" size="md" className="nodrag nopan h-11 rounded-full sm:h-8" onClick={() => setExpanded(true)}>
            Preview file
          </Button>
          <ParticleButtonLink color="secondary" variant="ghost" size="md" className="nodrag nopan h-11 rounded-full sm:h-8" href={preview.url ?? undefined} target="_blank" rel="noopener noreferrer">Open original</ParticleButtonLink>
        </div>
      )
    ) : preview.error ? (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto overscroll-contain p-2 text-xs"
      >
        <p>{preview.error}</p>
        <Button color="secondary" variant="outline" size="md" onClick={preview.retry}>
          Retry preview
        </Button>
      </div>
    ) : file.particleKind === "email" ? (
      preview.detail ? <div className="nodrag nopan nowheel h-full overflow-auto">
        <SavedParticleEmailDraft title={preview.detail.title ?? file.name} html={preview.detail.contentHtml ?? ""}
          recipients={preview.detail.emailRecipients} />
      </div> : <Skeleton className="size-full" role="status" aria-label="Loading email draft" />
    ) : preview.url ? (
        <Preview
          key={preview.url}
          file={file}
          url={preview.url}
          text={preview.text}
          expanded={full}
          pdfPage={pdfPage}
          onPdfPageChange={setPdfPage}
          retry={preview.retry}
        />
    ) : (
      <Skeleton
        className="size-full motion-reduce:animate-none"
        role="status"
        aria-label="Loading file preview"
      />
    )
  return (
    <ParticleFrame selected={selected} flush>
      {controls && (
        <ParticleActionMenu
          data={data}
          selected={selected}
          onPreview={() => setExpanded(true)}
        />
      )}
      {file.particleKind === "email" ? <ParticleBody>
        <section ref={preview.ref} aria-label="Saved email">
          {content(false)}
          {preview.detail && preview.url && <ParticleButtonLink color="secondary" variant="ghost" size="md" href={preview.url}>Open draft</ParticleButtonLink>}
        </section>
      </ParticleBody> : <figure
        className="particle-file-figure"
        ref={preview.ref}
        {...surface()}
      >
        <div className={`particle-file-preview nopan nowheel bg-muted/30 h-72 overflow-hidden ${WORKSPACE_PARTICLE_CHROME.insetCorner}`}>
          {preview.active && !expanded ? (
            content(false)
          ) : (
            <Skeleton className="size-full animate-none" />
          )}
        </div>
        <figcaption
          {...surface()}
          className="truncate px-3 py-2 text-sm font-medium"
          title={data.particle.title}
        >
          {data.particle.title}
        </figcaption>
      </figure>}
      <ParticleFileViewer
        open={expanded}
        onOpenChange={setExpanded}
        title={data.particle.title}
        url={preview.url}
        origin={preview.ref}
        onRefresh={drivePreviewUrl ? () => setDriveRefresh((value) => value + 1) : undefined}
      >
        {expanded ? content(true) : null}
      </ParticleFileViewer>
    </ParticleFrame>
  )
}
