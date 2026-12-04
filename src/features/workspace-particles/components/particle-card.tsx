"use client"

import { ParticleButton as Button } from "@/components/ui/particle-ui"

import type { ComponentProps, ReactNode } from "react"
import { resolvedParticleSize } from "../lib/particle-size"
import { particleIcon } from "./particle-preset-icons"
import { ParticleActionMenu } from "./particle-action-menu"
import { ParticleDocumentCard } from "./particle-document-card"
import { getParticleDocument } from "../lib/particle-file"
import { ParticleImageCard } from "./particle-image-card"
import { ParticleImagePlaceholder } from "./particle-image-placeholder"
import { getParticleImage, isImagePlaceholder } from "../lib/particle-image"
import { ParticleFrame, ParticleHeader, ParticleBody } from "./particle-frame"
import { PARTICLE_PREVIEWS } from "./particle-preview"

import { ParticleSurfaceContext } from "./particle-surface"
import { ParticleFormHeader } from "./particle-form-header"

import type { ParticleNodeData } from "./particle-node"

export function ParticleCard(props: ComponentProps<typeof ParticleCardContent>) {
  return <ParticleSurfaceContext.Provider value={props.data.particle}><ParticleCardContent {...props} /></ParticleSurfaceContext.Provider>
}

function ParticleCardContent({
  data,
  selected = false,
  controls = true,
  canvasCaption = false,
  headerAction,
  onNotesDraftChange,
  editorFields,
}: {
  data: ParticleNodeData
  /** Preset configuration shares the card surface; never shown on canvas. */
  editorFields?: ReactNode
  selected?: boolean
  controls?: boolean
  canvasCaption?: boolean
  headerAction?: ReactNode
  onNotesDraftChange?: (content: string) => void
}) {
  const { particle, editable, onOpen, onEdit } = data
  if (isImagePlaceholder(particle))
    return (
      <ParticleImagePlaceholder
        editorFields={editorFields}
        data={data}
        selected={selected}
        controls={controls}
      />
    )
  const document = getParticleDocument(particle)
  if (getParticleImage(particle) || document?.format === "image")
    return (
      <ParticleImageCard data={data} selected={selected} controls={controls} />
    )
  if (document)
    return (
      <ParticleDocumentCard
        data={data}
        selected={selected}
        controls={controls}
      />
    )
  const Icon = particleIcon(particle)
  const Preview = PARTICLE_PREVIEWS[particle.type]
  const open = (calendarEntryId?: string) =>
    onOpen(particle.id, { calendarEntryId })
  const widget = particle.type === "activity" ? particle.data.widget : undefined
  const form = widget?.kind === "form" ? widget : null
  const size = resolvedParticleSize(particle)
  const compactForm = form && canvasCaption && !data.expanded && (size === "small" || size === "medium")
  const editFormAction = form && (!editable || form.definition.questions.length > 0) && (
    <Button color="secondary" type="button" variant="ghost" size="md"
      className="nodrag nopan h-7 rounded-full px-2 text-xs [@media(pointer:coarse)]:min-h-11"
      onClick={() => open()}>
      {editable ? "Edit" : "View"}
    </Button>
  )
  const formHeader = form && (
    <ParticleFormHeader
      hideTitle={canvasCaption}
      count={form.definition.questions.length}
      title={editorFields ? "Form" : particle.title}
      actions={((editorFields || data.expanded) && headerAction) || editFormAction}
    />
  )
  return (
    <ParticleFrame selected={selected} flush={canvasCaption ? undefined : false} className="bg-muted">
      {controls && <ParticleActionMenu data={data} selected={selected} />}
      {form ? !compactForm && formHeader : canvasCaption ? (data.expanded && <div className="flex justify-end px-2">{headerAction}</div>) : <ParticleHeader
        title={particle.title}
        action={headerAction}
        icon={<Icon className="size-4" />}
      />}
      <ParticleBody scrollLabel={compactForm ? particle.title : undefined}>
        {compactForm && formHeader}
        {editorFields}
        {!(form && editorFields) && <Preview
          particle={particle}
          objectiveProgress={data.objectiveProgress}
          expanded={data.expanded}
          editable={editable}
          onEdit={onEdit}
          onOpen={open}
          onNotesDraftChange={onNotesDraftChange}
        />}
      </ParticleBody>
    </ParticleFrame>
  )
}
