import { describe, expect, it } from "vitest"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import { particleSchema } from "@/features/workspace-particles/lib/particle-schema"
import { noteParticleBatchSchema, prepareNoteParticleTransport } from "@/features/workspace-particles/lib/particle-command"
import type { Particle, ParticleBatch, ParticleGraph } from "@/features/workspace-particles/types"

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const org = id(1), noteId = id(2), placementId = id(3), revision = "a".repeat(64)
function note(): Particle {
  const item = createParticle("activity", { workspaceId: org, id: placementId, title: "Note", now: "2026-11-15T12:00:00.000Z" })
  if (item.type !== "activity") throw new Error("Expected activity")
  return particleSchema.parse({ ...item, data: { ...item.data, widget: { kind: "notes", source: { schemaVersion: 1, kind: "organization_note", organizationId: org, noteId }, sourceRevision: revision } } })
}
const graph = (particles: Particle[]): ParticleGraph => ({ schemaVersion: 1, workspaceId: org, revision: 4, minimumBaseRevision: 0, rootId: null, particles, connections: [], receipts: [] })
const batch = (operations: ParticleBatch["operations"]): ParticleBatch => ({ id: id(4), workspaceId: org, baseRevision: 4, requireExactRevision: false, operations })
const put = (particle = note(), expectedRevision: number | null = null) => batch([{ kind: "put_particle", particle, expectedRevision }])

describe("native note placement transport", () => {
  it("binds Add to the canonical source and keeps placement identity separate", () => {
    const result = prepareNoteParticleTransport(put(), graph([]))
    expect(result).toMatchObject({ ok: true, value: { notePlacement: { action: "place_note_source", noteId, placementId, operationId: id(4), expectedSourceRevision: revision } } })
    expect(JSON.stringify(result)).not.toMatch(/"body"|"html"|"content"/)
    expect(result.ok && noteParticleBatchSchema.safeParse(result.value).success).toBe(true)
  })
  it("retains the exact unlink binding after the projection disappears", () => {
    const result = prepareNoteParticleTransport(batch([{ kind: "remove_particle", id: placementId, expectedRevision: 0 }]), graph([note()]))
    expect(result).toMatchObject({ ok: true, value: { notePlacement: { action: "unplace_note_source", noteId, placementId, expectedPlacementRevision: 0 } } })
    expect(result.ok && noteParticleBatchSchema.safeParse(JSON.parse(JSON.stringify(result.value))).success).toBe(true)
  })
  it("routes existing Remove canvasHidden and layout changes without saving content", () => {
    expect(prepareNoteParticleTransport(put({ ...note(), canvasHidden: true }, 0), graph([note()]))).toMatchObject({ ok: true, value: { notePlacement: { action: "unplace_note_source" } } })
    expect(prepareNoteParticleTransport(batch([{ kind: "move_particles", mode: "manual", positions: [{ id: placementId, expectedRevision: 0, position: { x: 400, y: 200 } }] }]), graph([note()]))).toMatchObject({ ok: true, value: { notePlacement: { action: "save_note_placement", expectedPlacementRevision: 0, layout: { position: { x: 400, y: 200 } } } } })
  })
  it("rejects foreign identities, injected bodies, retargeting and invented history", () => {
    const valid = prepareNoteParticleTransport(put(), graph([]))
    if (!valid.ok || !("notePlacement" in valid.value)) throw new Error("Expected placement")
    for (const notePlacement of [{ ...valid.value.notePlacement, noteId: id(5) }, { ...valid.value.notePlacement, placementId: noteId }, { ...valid.value.notePlacement, operationId: id(6) }, { ...valid.value.notePlacement, body: { content: "Copied" } }]) {
      expect(noteParticleBatchSchema.safeParse({ ...valid.value, notePlacement }).success).toBe(false)
    }
    const native = note()
    if (native.type !== "activity") throw new Error("Expected activity")
    expect(particleSchema.safeParse({ ...native, data: { ...native.data, widget: { kind: "notes", source: { schemaVersion: 1, kind: "organization_note", organizationId: org, noteId, content: "Copied" }, sourceRevision: revision } } }).success).toBe(false)
    expect(prepareNoteParticleTransport({ ...put(), requireExactRevision: true }, graph([])).ok).toBe(false)
    expect(prepareNoteParticleTransport(put({ ...native, title: "Overwrite source title" }, 0), graph([native])).ok).toBe(false)
    expect(prepareNoteParticleTransport(put({ ...native, workspaceId: id(7) }), graph([])).ok).toBe(false)
  })
  it("rejects mixed operations instead of routing native mutations through generic graph writes", () => {
    const operations = [...put().operations, { kind: "remove_particle" as const, id: id(8), expectedRevision: 0 }]
    expect(prepareNoteParticleTransport(batch(operations), graph([]))).toMatchObject({ ok: false, code: "invalid" })
  })
  it("preserves the existing generic legacy note transport", () => {
    const legacy = note()
    if (legacy.type !== "activity") throw new Error("Expected activity")
    legacy.data.widget = { kind: "notes", source: { kind: "workspace", content: "Existing legacy note" } }
    const request = put(legacy)
    expect(prepareNoteParticleTransport(request, graph([]))).toEqual({ ok: true, value: request })
  })
})
