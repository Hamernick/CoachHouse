import "server-only"

import type { z } from "zod"
import { createFormVersion, formPublicationBindingSchema } from "@/features/organization-forms"
import type { FormSource } from "@/features/organization-forms"
import { FormIntakeError, runFormSource } from "@/features/organization-forms/server"
import type { ParticleGraph } from "@/features/workspace-particles"
import type { WorkspacePageSnapshot } from "../types"
import { publicationHash, WorkspaceSharingError } from "./page-projection"

type FormPublicationBinding = z.infer<typeof formPublicationBindingSchema>

/** Resolve only selected, audience-filtered form placements. The board remains
 * the geometry/CAS input; its copied form content is never publication authority. */
export async function resolvePageFormSources(input: {
  graph: ParticleGraph; organizationId: string; actorId: string; particleIds: readonly string[]
}): Promise<{ graph: ParticleGraph; bindings: FormPublicationBinding[] }> {
  const selected = new Set(input.particleIds)
  const present = new Set(input.graph.particles.map(particle => particle.id))
  if (input.particleIds.some(id => !present.has(id)))
    throw new WorkspaceSharingError("conflict", "A selected Particle was removed. Review your selection.")
  const sources = new Map<string, Promise<FormSource>>()
  try {
    const resolved = await Promise.all(input.graph.particles.map(async particle => {
      const widget = particle.type === "activity" ? particle.data.widget : undefined
      if (!selected.has(particle.id) || particle.type !== "activity" || widget?.kind !== "form" || !widget.source)
        return { particle, binding: null }
      if (widget.source.organizationId !== input.organizationId || particle.data.source)
        throw new WorkspaceSharingError("scope", "This form source is unavailable for publication.")
      const formId = widget.source.id
      let read = sources.get(formId)
      if (!read) {
        read = runFormSource(input.actorId, { action: "read_form_source", organizationId: input.organizationId, formId })
        sources.set(formId, read)
      }
      const source = await read
      const binding = formPublicationBindingSchema.parse({ placementId: particle.id, formId: source.formId, sourceRevision: source.revision })
      return { binding, particle: { ...particle, title: source.title, description: source.description,
        data: { ...particle.data, widget: { ...widget, definition: source.definition, sourceRevision: source.revision } } } }
    }))
    return { graph: { ...input.graph, particles: resolved.map(value => value.particle) },
      bindings: resolved.flatMap(value => value.binding ? [value.binding] : []) }
  } catch (error) {
    if (error instanceof WorkspaceSharingError) throw error
    if (error instanceof FormIntakeError && (error.status === 401 || error.status === 403))
      throw new WorkspaceSharingError("scope", "You no longer have permission to publish this form.")
    if (error instanceof FormIntakeError && error.status === 409)
      throw new WorkspaceSharingError("conflict", "This form changed. Review it before publishing.")
    throw new WorkspaceSharingError("unavailable", "Unable to load the saved form for publication. Try again.")
  }
}

/** Review identity includes the exact snapshot and page revision. Old publications
 * remain previews until explicitly reviewed and published with an intake binding. */
export function bindPageForms(snapshot: WorkspacePageSnapshot, pageId: string, revision: number,
  bindings: ReadonlyMap<string, FormPublicationBinding> = new Map()) {
  const versions = snapshot.items.flatMap((item) => {
    if (item.content.kind !== "form") return []
    const binding = bindings.get(item.id)
    const sourceBinding = binding ? formPublicationBindingSchema.parse(binding) : undefined
    if (sourceBinding && sourceBinding.placementId !== item.id)
      throw new WorkspaceSharingError("conflict", "This form placement changed. Review it before publishing.")
    // Keep the legacy hash/URL path byte-compatible. Migrated publications also
    // bind the opaque source revision, including ABA changes with identical text.
    const hash = publicationHash({ pageId, revision, item, ...(sourceBinding ? { sourceBinding } : {}) })
    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
    item.content.intakeVersionId = id
    const version = createFormVersion({ id, formId: sourceBinding?.formId ?? item.id, revision: revision + 1,
      title: item.title, description: item.description ?? "", definition: item.content.definition })
    // Transaction-only metadata: SQL validates and persists the private binding,
    // then strips it from immutable version JSON and public snapshots.
    return [{ ...version, ...(sourceBinding ? { sourceBinding } : {}) }]
  })
  return versions
}
