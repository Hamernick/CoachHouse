import { particlePresetQuery } from "./particle-presets"
import { z } from "zod"
import { formPlaceCommandSchema, formSavePlacementCommandSchema, formUnplaceCommandSchema } from "@/features/organization-forms"
import { notePlaceCommandSchema, noteSavePlacementCommandSchema, noteUnplaceCommandSchema } from "./note-placement"
import { particleBatchSchema } from "./operation-schema"
import type { Particle, ParticleBatch, ParticleGraph, ParticleResult } from "../types"

export const PARTICLE_CREATE_TYPES = [
  "objective",
  "activity",
] as const
export function parseParticleCreateCommand(input: string): ParticleResult<{
  type: (typeof PARTICLE_CREATE_TYPES)[number]
  title: string
}> {
  const match = /^create (\w+)\s+([\s\S]+)$/i.exec(
    input.trim()
  )
  const requestedType = match?.[1]?.toLowerCase()
  const type = PARTICLE_CREATE_TYPES.find(
    (item) => item === (requestedType === "resource" ? "activity" : requestedType)
  )
  const title = match?.[2]?.trim()
  if (!type || !title || title.length > 240)
    return {
      ok: false,
      code: "invalid",
      error:
        "Use: create objective Your goal or create resource Your title (up to 240 characters). Or choose +.",
    }
  return { ok: true, value: { type, title } }
}

// The dock owns library search; only explicit create commands enter mutation parsing.
export function particleComposerSearchQuery(input: string): string | null {
  if (/^create\b/i.test(input.trimStart())) return null
  return particlePresetQuery(input) ?? input.trim()
}

/** Explicit commands/search keep their meaning when objective planning is enabled. */
export function isParticlePlanningRequest(input: string): boolean {
  return Boolean(input.trim()) && !/^create\s+(?:objective|activity|resource)(?:\s|$)/i.test(input.trimStart()) && particlePresetQuery(input) === null
}

const trustedPlacementFields = { schemaVersion: true, organizationId: true, canvasId: true } as const
export const formParticleBatchSchema = particleBatchSchema.extend({
  formPlacement: z.discriminatedUnion("action", [
    formPlaceCommandSchema.omit(trustedPlacementFields), formSavePlacementCommandSchema.omit(trustedPlacementFields),
    formUnplaceCommandSchema.omit(trustedPlacementFields),
  ]),
}).superRefine((batch, context) => {
  const intent = batch.formPlacement, op = batch.operations[0]
  let valid = batch.operations.length === 1 && !batch.requireExactRevision && intent.operationId === batch.id
  if (op?.kind === "put_particle") {
    const widget = canonicalFormWidget(op.particle)
    valid &&= Boolean(widget && widget.source!.organizationId === batch.workspaceId && widget.source!.id === intent.formId && op.particle.id === intent.placementId)
    valid &&= op.expectedRevision === null ? intent.action === "place_form_source" && intent.expectedSourceRevision === widget?.sourceRevision
      : intent.action !== "place_form_source" && intent.expectedPlacementRevision === op.expectedRevision
    valid &&= op.particle.canvasHidden ? intent.action === "unplace_form_source"
      : intent.action !== "unplace_form_source" && JSON.stringify(intent.layout) === JSON.stringify(formParticleLayout(op.particle))
  } else if (op?.kind === "remove_particle") {
    valid &&= intent.action === "unplace_form_source" && intent.placementId === op.id && intent.expectedPlacementRevision === op.expectedRevision
  } else if (op?.kind === "move_particles") {
    const position = op.positions[0]
    valid &&= op.positions.length === 1 && intent.action === "save_form_placement" && intent.placementId === position.id && intent.expectedPlacementRevision === position.expectedRevision && intent.layout.positionMode === op.mode && JSON.stringify(intent.layout.position) === JSON.stringify(position.position)
  } else valid = false
  if (!valid) context.addIssue({ code: "custom", message: "Form placement must match one exact canvas operation." })
})
export type FormParticleBatch = z.infer<typeof formParticleBatchSchema>
export type ParticleTransportBatch = ParticleBatch | FormParticleBatch | NoteParticleBatch
export function canonicalFormWidget(particle?: Particle) {
  const widget = particle?.type === "activity" ? particle.data.widget : undefined
  return widget?.kind === "form" && widget.source && widget.sourceRevision ? widget : null
}
function formParticleLayout(particle: Particle) {
  return { position: particle.position, positionMode: particle.positionMode, locked: particle.locked,
    ...(particle.width !== undefined ? { width: particle.width } : {}), ...(particle.size !== undefined ? { size: particle.size } : {}) }
}
/** Keeps the domain request inside the retained transport envelope, including the
 * source binding needed to retry an unplace after its projection disappeared. */
export function prepareFormParticleTransport(batch: ParticleBatch, graph: ParticleGraph | null): ParticleResult<ParticleTransportBatch> {
  const find = (id: string) => graph?.particles.find(item => item.id === id)
  const affectsForm = batch.operations.some(op => op.kind === "put_particle" ? Boolean(canonicalFormWidget(op.particle) || canonicalFormWidget(find(op.particle.id)))
    : op.kind === "remove_particle" ? Boolean(canonicalFormWidget(find(op.id)))
    : op.kind === "move_particles" && op.positions.some(item => canonicalFormWidget(find(item.id))))
  if (!affectsForm) return { ok: true, value: batch }
  const invalid = { ok: false as const, code: "invalid" as const, error: "Change one form placement at a time. Edit form content in its editor." }
  if (batch.operations.length !== 1 || batch.requireExactRevision) return invalid
  const op = batch.operations[0]
  const particle = op.kind === "put_particle" ? op.particle : op.kind === "remove_particle" ? find(op.id)
    : op.kind === "move_particles" && op.positions.length === 1 ? find(op.positions[0].id) : undefined
  const widget = canonicalFormWidget(particle)
  if (!particle || !widget) return invalid
  const previous = find(particle.id)
  if (op.kind === "put_particle" && previous && JSON.stringify([particle.title, particle.description, particle.status, particle.data]) !== JSON.stringify([previous.title, previous.description, previous.status, previous.data])) return invalid
  const address = { placementId: particle.id, formId: widget.source!.id, operationId: batch.id }
  const formPlacement = op.kind === "remove_particle" || (op.kind === "put_particle" && particle.canvasHidden)
    ? { ...address, action: "unplace_form_source" as const, expectedPlacementRevision: op.expectedRevision }
    : op.kind === "put_particle" && op.expectedRevision === null
    ? { ...address, action: "place_form_source" as const, expectedSourceRevision: widget.sourceRevision!, layout: formParticleLayout(particle) }
    : { ...address, action: "save_form_placement" as const, expectedPlacementRevision: op.kind === "put_particle" ? op.expectedRevision : op.kind === "move_particles" ? op.positions[0].expectedRevision : null,
      layout: { ...formParticleLayout(particle), ...(op.kind === "move_particles" ? { position: op.positions[0].position, positionMode: op.mode } : {}) } }
  const parsed = formParticleBatchSchema.safeParse({ ...batch, formPlacement })
  return parsed.success ? { ok: true, value: parsed.data } : invalid
}

export function canonicalNoteWidget(particle?: Particle) {
  const widget = particle?.type === "activity" ? particle.data.widget : undefined
  return widget?.kind === "notes" && widget.source.kind === "organization_note" && widget.sourceRevision ? { ...widget, source: widget.source, sourceRevision: widget.sourceRevision } : null
}
export const noteParticleBatchSchema = particleBatchSchema.extend({
  notePlacement: z.discriminatedUnion("action", [notePlaceCommandSchema.omit(trustedPlacementFields),
    noteSavePlacementCommandSchema.omit(trustedPlacementFields), noteUnplaceCommandSchema.omit(trustedPlacementFields)]),
}).superRefine((batch, context) => {
  const intent = batch.notePlacement, op = batch.operations[0]
  let valid = batch.operations.length === 1 && !batch.requireExactRevision && intent.operationId === batch.id && intent.noteId !== intent.placementId
  if (op?.kind === "put_particle") {
    const widget = canonicalNoteWidget(op.particle)
    valid &&= Boolean(widget && op.particle.workspaceId === batch.workspaceId && widget.source.organizationId === batch.workspaceId && widget.source.noteId === intent.noteId && op.particle.id === intent.placementId)
    valid &&= op.expectedRevision === null ? intent.action === "place_note_source" && intent.expectedSourceRevision === widget?.sourceRevision
      : intent.action !== "place_note_source" && intent.expectedPlacementRevision === op.expectedRevision
    valid &&= op.particle.canvasHidden ? intent.action === "unplace_note_source"
      : intent.action !== "unplace_note_source" && JSON.stringify(intent.layout) === JSON.stringify(formParticleLayout(op.particle))
  } else if (op?.kind === "remove_particle") {
    valid &&= intent.action === "unplace_note_source" && intent.placementId === op.id && intent.expectedPlacementRevision === op.expectedRevision
  } else if (op?.kind === "move_particles") {
    const position = op.positions[0]
    valid &&= op.positions.length === 1 && intent.action === "save_note_placement" && intent.placementId === position.id && intent.expectedPlacementRevision === position.expectedRevision && intent.layout.positionMode === op.mode && JSON.stringify(intent.layout.position) === JSON.stringify(position.position)
  } else valid = false
  if (!valid) context.addIssue({ code: "custom", message: "Note placement must match one exact canvas operation." })
})
export type NoteParticleBatch = z.infer<typeof noteParticleBatchSchema>

/** Keep the exact source binding in the retry envelope, including after unlink. */
export function prepareNoteParticleTransport(batch: ParticleBatch, graph: ParticleGraph | null): ParticleResult<ParticleTransportBatch> {
  const find = (id: string) => graph?.particles.find(item => item.id === id)
  const affectsNote = batch.operations.some(op => op.kind === "put_particle" ? Boolean(canonicalNoteWidget(op.particle) || canonicalNoteWidget(find(op.particle.id)))
    : op.kind === "remove_particle" ? Boolean(canonicalNoteWidget(find(op.id)))
    : op.kind === "move_particles" && op.positions.some(item => canonicalNoteWidget(find(item.id))))
  if (!affectsNote) return prepareFormParticleTransport(batch, graph)
  const invalid = { ok: false as const, code: "invalid" as const, error: "Change one note placement at a time. Edit note content in its editor." }
  if (batch.operations.length !== 1 || batch.requireExactRevision) return invalid
  const op = batch.operations[0]
  const particle = op.kind === "put_particle" ? op.particle : op.kind === "remove_particle" ? find(op.id)
    : op.kind === "move_particles" && op.positions.length === 1 ? find(op.positions[0].id) : undefined
  const widget = canonicalNoteWidget(particle)
  if (!particle || !widget) return invalid
  const previous = find(particle.id)
  if (op.kind === "put_particle" && previous && JSON.stringify([particle.title, particle.description, particle.status, particle.data]) !== JSON.stringify([previous.title, previous.description, previous.status, previous.data])) return invalid
  const address = { placementId: particle.id, noteId: widget.source.noteId, operationId: batch.id }
  const notePlacement = op.kind === "remove_particle" || (op.kind === "put_particle" && particle.canvasHidden)
    ? { ...address, action: "unplace_note_source" as const, expectedPlacementRevision: op.expectedRevision }
    : op.kind === "put_particle" && op.expectedRevision === null
    ? { ...address, action: "place_note_source" as const, expectedSourceRevision: widget.sourceRevision!, layout: formParticleLayout(particle) }
    : { ...address, action: "save_note_placement" as const, expectedPlacementRevision: op.kind === "put_particle" ? op.expectedRevision : op.kind === "move_particles" ? op.positions[0].expectedRevision : null,
      layout: { ...formParticleLayout(particle), ...(op.kind === "move_particles" ? { position: op.positions[0].position, positionMode: op.mode } : {}) } }
  const parsed = noteParticleBatchSchema.safeParse({ ...batch, notePlacement })
  return parsed.success ? { ok: true, value: parsed.data } : invalid
}
