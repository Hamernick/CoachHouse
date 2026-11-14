"use client"

import { ParticleButton as Button, ParticleInput as Input, ParticleTextarea as Textarea } from "@/components/ui/particle-ui"

import { OrganizationFormBuilder, useFormDraftPersistence, type CreateFormDraft } from "@/features/organization-forms/client"
import { formSourceContentSchema, type FormDefinition } from "@/features/organization-forms"
import { useWorkspaceEditorStatus } from "@/components/workspace/workspace-editor-status"

import { motion, useReducedMotion } from "motion/react"
import { WORKSPACE_SURFACE_MOTION } from "@/lib/workspace-canvas/surface-motion"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import PlusIcon from "lucide-react/dist/esm/icons/plus"
import LoaderCircleIcon from "lucide-react/dist/esm/icons/loader-circle"

import { ParticleSegmentedControl } from "@/components/ui/particle-ui"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"

import { ParticleCard } from "./particle-card"
import { ParticleEditorHeader, PARTICLE_EDITOR_HEADER_ACTION } from "./particle-editor-header"
import { ParticleDraftBackButton } from "./particle-draft-back-button"
import {
  buildParticlePreset,
  DEFAULT_PRESET_FIELDS,
  type ParticlePreset,
} from "../lib/particle-presets"
import type { Particle } from "../types"
import { createParticle } from "../lib/particle-registry"
import { cn } from "@/lib/utils"
import styles from "./particle-editor.module.css"

export function ParticlePresetEditor({
  preset,
  workspaceId,
  disabled,
  pending,
  error,
  onRetry,
  onBack,
  onAdd,
  backLabel,
  onSaveForm,
  unconfirmedPlacement = false,
  onPlacementReview,
}: {
  onSaveForm?: CreateFormDraft
  unconfirmedPlacement?: boolean
  onPlacementReview?: () => Promise<boolean>
  backLabel?: string
  preset: ParticlePreset
  workspaceId: string
  disabled: boolean
  pending: boolean
  error: string | null
  onRetry: () => void
  onBack: () => void
  onAdd: (particle: Particle) => Promise<boolean>
}) {
  const reducedMotion = useReducedMotion()
  const [identity] = useState(() => ({
    id: crypto.randomUUID(),
    now: new Date().toISOString(),
  }))
  const initialTitle = preset.id === "form" ? "" : preset.label
  const [title, setTitle] = useState(initialTitle)
  const needsFormName = preset.id === "form" && !title.trim()
  const [description, setDescription] = useState("")
  const [fields, setFields] = useState(DEFAULT_PRESET_FIELDS)
  const [form, setForm] = useState<FormDefinition>({ questions: [] })
  const [formPreview, setFormPreview] = useState(false)
  const formSave = useFormDraftPersistence(workspaceId, onSaveForm)
  const independentForm = preset.id === "form" && Boolean(onSaveForm)
  const savedForm = independentForm && formSave.source
  const formContent = { title, description, definition: form }
  const parsedFormContent = formSourceContentSchema.safeParse(formContent)
  const formSaved = Boolean(savedForm && parsedFormContent.success && JSON.stringify(parsedFormContent.data) === JSON.stringify({ title: savedForm.title, description: savedForm.description, definition: savedForm.definition }))
  const [previewEdit, setPreviewEdit] = useState<{
    baseline: Particle
    particle: Particle
  } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const submitting = useRef(false)
  const titleInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    titleInput.current?.focus({ preventScroll: true })
  }, [])
  const id = useId()
  const dirty = independentForm ? !formSaved && Boolean(title || description || form.questions.length) :
    previewEdit !== null ||
    form.questions.length > 0 ||
    title !== initialTitle ||
    Boolean(description) ||
    JSON.stringify(fields) !== JSON.stringify(DEFAULT_PRESET_FIELDS)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  const result = useMemo(() => {
    try {
      return {
        particle: buildParticlePreset(preset, {
          ...identity,
          workspaceId,
          title: preset.id === "form" && !title.trim() ? preset.label : title,
          description,
          fields,
          form,
        }),
        error: null,
      }
    } catch (error) {
      return {
        particle: null,
        error:
          error instanceof Error && !error.message.startsWith("[")
            ? error.message
            : "Check the required fields and values.",
      }
    }
  }, [preset, identity, workspaceId, title, description, fields, form])
  // Keep the same card and input tree mounted through temporarily invalid edits.
  const emptyPreview = useMemo(() => {
    const input = { ...identity, workspaceId, title: preset.label, description: "", fields: DEFAULT_PRESET_FIELDS }
    try {
      return buildParticlePreset(preset, input)
    } catch {
      return createParticle(preset.type, input)
    }
  }, [preset, identity, workspaceId])
  const previewParticle =
    previewEdit?.baseline === result.particle
      ? previewEdit.particle
      : result.particle ?? emptyPreview
  const submit = async (retry = false) => {
    if (submitting.current || (disabled && !retry) || pending || (independentForm && (!formSaved || formSave.locked))) return
    if (needsFormName) {
      setMessage("Name this form before adding it.")
      return
    }
    if (!result.particle) {
      setMessage(result.error)
      return
    }
    if (previewParticle.type === "activity" && previewParticle.data.widget?.kind === "event" && !previewParticle.data.widget.startsAt) {
      setMessage("Choose a date and time to add this event to the calendar.")
      return
    }
    submitting.current = true
    setAdding(true)
    setMessage(null)
    try {
      const prepared = savedForm && previewParticle.type === "activity"
        ? { ...previewParticle, data: { ...previewParticle.data, widget: { kind: "form" as const, definition: savedForm.definition, source: { schemaVersion: 1 as const, kind: "workspace_form" as const, organizationId: workspaceId, id: savedForm.formId }, sourceRevision: savedForm.revision } } }
        : previewParticle
      if (await onAdd(prepared)) onBack()
      else setMessage("Not confirmed yet. Your draft is still here.")
    } catch {
      setMessage("Unable to add this Particle. Your draft is still here.")
    } finally {
      submitting.current = false
      setAdding(false)
    }
  }
  const busy = pending || adding || (independentForm && formSave.pending)
  const formLocked = independentForm && formSave.locked
  useWorkspaceEditorStatus({
    label: title || preset.label,
    dirty,
    draft: independentForm ? !formSaved : true,
    pending: busy,
    error: Boolean(message || (independentForm && formSave.error)),
  })
  const editorFields = (
    <FieldGroup id={`${id}-fields`} className={cn(styles.fields, styles.presetFields, preset.id === "form" && styles.formFields)}>
      {preset.id === "form" && formPreview ? (
        <div className="flex flex-col gap-2 py-3">
          <h3 className="text-lg font-semibold break-words">{title || "Untitled form"}</h3>
          {description && <p className="text-muted-foreground text-sm whitespace-pre-wrap">{description}</p>}
        </div>
      ) : <>
      <Field>
        <FieldLabel className={preset.id === "form" ? undefined : "sr-only"} htmlFor={`${id}-title`}>{preset.id === "form" ? "Form name" : "Title"}</FieldLabel>
        <Input size="2xl"
          id={`${id}-title`}
          ref={titleInput}
          className={styles.titleInput}
          placeholder={preset.id === "form" ? "Name this form..." : "Name this Particle…"}
          required={preset.id === "form"}
          value={title}
          maxLength={240}
          disabled={disabled || busy || formLocked || Boolean(error)}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <Collapsible className={styles.optionalDetails}>
        <CollapsibleTrigger asChild>
          <Button color="secondary" type="button" variant="ghost" size="md" className={styles.detailTrigger}>
            {description ? "Edit description" : "Add description"}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className={styles.descriptionContent}>
          <Field className={styles.description}>
            <FieldLabel className="sr-only" htmlFor={`${id}-description`}>Description</FieldLabel>
            <Textarea size="2xl"
              id={`${id}-description`}
              value={description}
              placeholder="Add context, details, or a brief…"
              maxLength={10000}
              disabled={disabled || busy || formLocked || Boolean(error)}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
        </CollapsibleContent>
      </Collapsible>
      </>}
      {preset.fields.map((field) => (
        <Field key={field.key} className={field.input === "textarea" ? styles.longProperty : styles.property}>
          <FieldLabel htmlFor={`${id}-${field.key}`}>
            {field.label}
          </FieldLabel>
          {field.input === "textarea" ? (
            <Textarea size="2xl"
              id={`${id}-${field.key}`}
              value={fields[field.key]}
              maxLength={10000}
              disabled={disabled || busy || formLocked || Boolean(error)}
              onChange={(event) =>
                setFields({ ...fields, [field.key]: event.target.value })
              }
            />
          ) : (
            <Input size="2xl"
              id={`${id}-${field.key}`}
              type={field.input ?? "text"}
              step="any"
              value={fields[field.key]}
              maxLength={240}
              disabled={disabled || busy || formLocked || Boolean(error)}
              onChange={(event) =>
                setFields({ ...fields, [field.key]: event.target.value })
              }
            />
          )}
        </Field>
      ))}
      {preset.id === "form" && <OrganizationFormBuilder preview={formPreview} onPreviewChange={setFormPreview} showPreviewControl={false} definition={form} disabled={disabled || busy || formLocked || Boolean(error)} onChange={setForm}/>}
      {preset.id === "message" && (
        <p className="text-muted-foreground text-xs">
          Saved as an email draft. Nothing will be sent.
        </p>
      )}
      {preset.id === "poll" && (
        <p className="text-muted-foreground text-xs">
          Record a decision here. Public voting is not connected.
        </p>
      )}
      {result.error && <p role="status" className="text-muted-foreground text-sm">{result.error}</p>}
    </FieldGroup>
  )
  return (
    <motion.form
      id={`${id}-form`}
      initial={{ opacity: reducedMotion ? 1 : 0 }}
      animate={{ opacity: 1 }}
      transition={
        reducedMotion ? { duration: 0 } : WORKSPACE_SURFACE_MOTION.enterOpacity
      }
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className={cn("nodrag nopan nowheel", styles.editor)}
      aria-label={`Configure ${preset.label}`}

    >
      <ParticleEditorHeader title={preset.label} leading={
        <ParticleDraftBackButton label={backLabel} dirty={dirty} pending={busy || (independentForm && formSave.retry)} onBack={onBack} />
      } actions={
        <Button color="primary" uniform
          type="submit"
          form={`${id}-form`}
          size="lg"
          className={PARTICLE_EDITOR_HEADER_ACTION}
          aria-label={busy ? "Adding to canvas" : "Add to canvas"}
          title="Add to canvas"
          disabled={disabled || busy || !result.particle || needsFormName || (independentForm && (!formSaved || formSave.locked))}
        >
          {busy ? <LoaderCircleIcon className="motion-safe:animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
        </Button>
      } />
      <ScrollArea
        className={styles.presetSurface}
        contentClassName={styles.presetLayout}
        viewportClassName="overscroll-contain"
        aria-label={`${preset.label} configuration`}
      >
        <div className={styles.preview} aria-label={`${preset.label} editor`}>
          <ParticleCard
            editorFields={editorFields}
            headerAction={preset.id === "form" ? (
              <ParticleSegmentedControl size="sm" pill value={formPreview ? "preview" : "edit"} onChange={value => setFormPreview(value === "preview")} aria-label="Form mode" className="particle-ui nodrag nopan [@media(pointer:coarse)]:[&_button]:min-h-11">
                <ParticleSegmentedControl.Option value="edit" aria-controls={`${id}-fields`}>Edit</ParticleSegmentedControl.Option>
                <ParticleSegmentedControl.Option value="preview" aria-controls={`${id}-fields`}>Preview</ParticleSegmentedControl.Option>
              </ParticleSegmentedControl>
            ) : undefined}
            controls={false}
            data={{
              particle: previewParticle,
              editable: !disabled && !busy && !error && Boolean(result.particle),
              onEdit: (particle) => {
                if (result.particle)
                  setPreviewEdit({ baseline: result.particle, particle })
              },
              onOpen: () => document.getElementById(`${id}-fields`)?.querySelector<HTMLElement>(preset.id === "form" ? 'section[aria-label="Form questions"] button' : "input,textarea")?.focus(),
            }}
          />
        </div>
      </ScrollArea>
      {independentForm && <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <Button color="primary" size="lg" type="button" disabled={disabled || busy || formSave.conflict || Boolean(formSave.review) || formSaved} onClick={() => void formSave.save(formContent)}>{formSave.retry ? "Retry save" : formSave.pending ? "Saving…" : "Save form"}</Button>
        {error && !unconfirmedPlacement && onPlacementReview && savedForm && <Button color="secondary" size="lg" type="button" disabled={busy} onClick={() => { void onPlacementReview().then(ok => { if (ok) void formSave.reviewSaved() }) }}>Review saved form</Button>}
        {formSaved && <p role="status" className="text-muted-foreground text-sm">Form saved. Add it to this canvas when ready.</p>}
        {formSave.error && <p role="alert" className="text-destructive text-sm">{formSave.error}</p>}
        {formSave.conflict && savedForm && <Button color="secondary" size="lg" type="button" disabled={busy} onClick={() => void formSave.reviewSaved()}>Review saved form</Button>}
        {formSave.review && <section aria-label="Saved form review" className="w-full space-y-2">
          <h3 className="text-sm font-medium">Saved: {formSave.review.title}</h3>
          <p className="whitespace-pre-wrap text-sm">{formSave.review.description}</p>
          <OrganizationFormBuilder definition={formSave.review.definition} disabled onChange={() => {}} />
          <Button color="secondary" size="lg" type="button" onClick={formSave.acceptReview}>Keep my draft</Button>
          <Button color="secondary" size="lg" type="button" onClick={() => { const saved = formSave.review!; setTitle(saved.title); setDescription(saved.description); setForm(saved.definition); formSave.acceptReview() }}>Use saved form</Button>
        </section>}
      </div>}
      <div role="status" className={cn(styles.feedback, "text-muted-foreground px-4 pb-3")}>
        {error ?? message}
        {error && (
          <Button color="secondary" size="lg"
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (result.particle) void submit(true)
              else onRetry()
            }}
          >
            {independentForm ? "Retry Add" : "Retry save"}
          </Button>
        )}
      </div>
    </motion.form>
  )
}
