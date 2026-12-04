"use client"

import { ParticleInput as Input, ParticleTextarea as Textarea } from "@/components/ui/particle-ui"

import { OrganizationFormBuilder } from "@/features/organization-forms/client"
import { useId } from "react"
import { Field, FieldLabel } from "@/components/ui/field"


import { ParticleModuleNotesEditor } from "./particle-module-notes-editor"
import type { Particle } from "../types"
import { ParticleImageFields } from "./particle-image-fields"

export function ParticleWidgetFields({
  particle,
  disabled,
  onChange,
  onImagePendingChange,
}: {
  particle: Particle
  disabled: boolean
  onChange: (particle: Particle) => void
  onImagePendingChange?: (pending: boolean) => void
}) {
  const id = useId()
  if (particle.type !== "activity" || !particle.data.widget) return null
  const widget = particle.data.widget
  if (widget.kind === "data_view") return <p className="text-sm text-muted-foreground">Open this saved view to configure its source and edit permitted records.</p>
  if (widget.kind === "opportunity") return <p className="text-sm text-muted-foreground">Edit this report in Opportunities. Changes appear here automatically.</p>
  if (widget.kind === "form")
    return <OrganizationFormBuilder definition={widget.definition} disabled={disabled} onChange={definition => onChange({ ...particle, data: { ...particle.data, widget: { ...widget, definition } } })}/>
  if (widget.kind === "notes") {
    if (widget.source.kind === "organization_note") return <p className="text-sm text-muted-foreground">Open this note to edit its saved content.</p>
    if (widget.source.kind === "module")
      return (
        <ParticleModuleNotesEditor
          key={widget.source.moduleId}
          moduleId={widget.source.moduleId}
          readOnly={disabled}
        />
      )
    return (
      <Field>
        <FieldLabel htmlFor={id}>Notes</FieldLabel>
        <Textarea size="2xl"
          id={id}
          value={widget.source.content}
          disabled={disabled}
          maxLength={20_000}
          className="min-h-60 resize-y"
          onChange={(event) =>
            onChange({
              ...particle,
              data: {
                ...particle.data,
                widget: {
                  ...widget,
                  source: { kind: "workspace", content: event.target.value },
                },
              },
            })
          }
        />
      </Field>
    )
  }
  if (widget.kind === "image_placeholder")
    return (
      <p className="text-muted-foreground text-xs">
        Drop an image into this card on the canvas.
      </p>
    )
  if (widget.kind === "document")
    return (
      <p className="text-muted-foreground text-xs">
        {widget.name} · Read-only preview. Upload a new file to replace its
        contents.
      </p>
    )
  if (widget.kind === "image")
    return (
      <ParticleImageFields
        particle={particle}
        disabled={disabled}
        onChange={onChange}
        onPendingChange={onImagePendingChange}
      />
    )
  const update = (next: typeof widget) =>
    onChange({ ...particle, data: { ...particle.data, widget: next } })
  if (widget.kind !== "event") return null
  const local = widget.startsAt
    ? new Date(
        Date.parse(widget.startsAt) -
          new Date(widget.startsAt).getTimezoneOffset() * 60000
      )
        .toISOString()
        .slice(0, 16)
    : ""
  return (
    <Field>
      <FieldLabel htmlFor={id}>Starts at (your local time)</FieldLabel>
      <Input size="2xl"
        id={id}
        type="datetime-local"
        disabled={disabled}
        value={local}
        onChange={(event) => {
          const value = event.target.value
          if (value && !Number.isFinite(Date.parse(value))) return
          update({
            ...widget,
            startsAt: value ? new Date(value).toISOString() : null,
          })
        }}
      />
    </Field>
  )
}
