import { z } from "zod"
import type { Particle, ParticleGraph, ParticleOperation, ParticlePosition, ParticleResult } from "../types"
import { graphParticleKind, isCanvasGraphParticle, isCanvasParticleKind, type CanvasParticleKind } from "./canvas-particle-kinds"
import { particleContentFields } from "./particle-content-fields"
import { DEFAULT_PRESET_FIELDS, PARTICLE_PRESETS, buildParticlePreset } from "./particle-presets"
import { particleIdSchema, particleRevisionSchema, particleSchema } from "./particle-schema"
import { bindParticleFormSource } from "./particle-registry"

const kindSchema = z.custom<CanvasParticleKind>(isCanvasParticleKind)
const inputFields = z.record(z.string(), z.unknown())
const commandSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), kind: kindSchema, fields: inputFields }),
  z.strictObject({ action: z.literal("update"), kind: kindSchema, id: particleIdSchema, expectedRevision: particleRevisionSchema, fields: inputFields }),
])

// The active library owns which items can be created. Forms, notes and tables
// create independent sources through their domain services. A graph write alone
// cannot create those sources.
export function graphContentPreset(kind: CanvasParticleKind) {
  if (kind !== "image") return undefined
  return PARTICLE_PRESETS.find(preset => preset.kind === kind)
}

export function registeredParticleWrite(particle: Particle, expectedRevision: number | null): ParticleOperation {
  const checked = particleSchema.parse(particle)
  if (!isCanvasGraphParticle(checked)) throw new Error("Unknown Particle kind.")
  return { kind: "put_particle", expectedRevision, particle: checked }
}

// Accept only a workspace graph already projected for the current actor.
export function readParticleContent(graph: ParticleGraph, id: string) {
  const particle = graph.particles.find(item => item.id === id && item.workspaceId === graph.workspaceId)
  if (!particle || !isCanvasGraphParticle(particle)) return null
  const kind = graphParticleKind(particle)
  const widget = particle.type === "activity" ? particle.data.widget : undefined
  const source = widget?.kind === "form" ? bindParticleFormSource(particle)
    : widget?.kind === "notes" ? { source: widget.source, sourceRevision: widget.sourceRevision }
    : widget?.kind === "document" ? { source: widget.source ?? { fileId: widget.fileId } }
    : widget?.kind === "data_view" ? { source: { viewId: widget.viewId } } : null
  return { particle, kind, source }
}

type CreationContext = { id: string; now: string; position: ParticlePosition; positionMode: Particle["positionMode"] }

/** Prepares ordinary graph operations for the existing authenticated commit
 * transport. The caller supplies placement and keeps its existing retry receipt. */
export function prepareParticleContentMutation(
  graph: ParticleGraph,
  input: unknown,
  creation?: CreationContext,
): ParticleResult<ParticleOperation[]> {
  const command = commandSchema.safeParse(input)
  if (!command.success) return { ok: false, code: "invalid", error: "Invalid Particle content command." }
  const request = command.data
  const schema = particleContentFields(request.kind)
  if (!schema) return { ok: false, code: "unsupported", error: "Use the Particle’s registered source editor." }
  const patch = schema.safeParse(request.fields)
  if (!patch.success) return { ok: false, code: "invalid", error: patch.error.issues[0].message }

  let current: Particle
  let revision: number | null = null
  if (request.action === "update") {
    const target = readParticleContent(graph, request.id)
    if (!target || target.kind !== request.kind) return { ok: false, code: "unavailable", error: "Particle unavailable." }
    if (target.particle.revision !== request.expectedRevision) return { ok: false, code: "conflict", error: "Particle has changed." }
    current = target.particle
    revision = request.expectedRevision
  } else {
    const preset = graphContentPreset(request.kind)
    if (!preset) return { ok: false, code: "unsupported", error: "This kind is created by its source editor." }
    if (!creation) return { ok: false, code: "invalid", error: "Creation requires a placement." }
    if (graph.particles.some(item => item.id === creation.id)) return { ok: false, code: "conflict", error: "Particle ID already exists." }
    try {
      const particle = buildParticlePreset(preset, { ...creation, workspaceId: graph.workspaceId,
        title: preset.label, description: "", fields: DEFAULT_PRESET_FIELDS })
      current = { ...particle, position: creation.position, positionMode: creation.positionMode }
    } catch {
      return { ok: false, code: "invalid", error: "Invalid Particle creation context." }
    }
  }

  const checked = particleSchema.safeParse({ ...current, title: patch.data.title })
  if (!checked.success || graphParticleKind(checked.data) !== request.kind)
    return { ok: false, code: "invalid", error: "These fields do not form a valid Particle." }
  return { ok: true, value: [registeredParticleWrite(checked.data, revision)] }
}
