import { projectPlanParticle } from "@/features/workspace-particles/lib/plan-particle"
import { particleInspectionProps } from "@/features/workspace-particles/components/particle-surface"
import { updateRoadmapSection } from "@/lib/roadmap/mutations"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { buildDocumentsRoadmapSections } from "@/components/organization/org-profile-card/tabs/documents-tab/data"
import { createLibraryDocumentParticle, savedEmailReference } from "@/features/workspace-particles/lib/particle-library-document"
import { registeredParticleWrite } from "@/features/workspace-particles/lib/particle-content-operations"
import { documentParticleKind } from "@/features/workspace-particles/lib/canvas-particle-kinds"
import { describe, expect, it } from "vitest"
import { describeCanvasParticleKind, getCanvasParticleCatalog } from "@/features/workspace-particles/lib/canvas-particle-catalog"
import { canvasPresetDimensions, PARTICLE_SIZE_NAMES } from "@/lib/workspace-canvas/particle-presets"
import { CANVAS_PARTICLE_KINDS, canvasParticleBodiesForKind } from "@/features/workspace-particles/lib/canvas-particle-kinds"
import { prepareParticleContentMutation, readParticleContent } from "@/features/workspace-particles/lib/particle-content-operations"
import { prepareAuthorizedParticleMutation } from "@/features/workspace-particles/lib/authorized-mutation"
import { ID, NOW, WORKSPACE, batch, graph, particle } from "./fixtures/particle-fixtures"

describe("public canvas Particle catalog", () => {
  it("publishes serializable definitions for every registered kind and its actual sources", () => {
    const catalog = JSON.parse(JSON.stringify(getCanvasParticleCatalog())) as ReturnType<typeof getCanvasParticleCatalog>
    expect(catalog.kinds.map(entry => entry.kind)).toEqual(CANVAS_PARTICLE_KINDS)
    for (const entry of catalog.kinds) {
      expect(entry.sources.map(source => source.body)).toEqual(canvasParticleBodiesForKind(entry.kind))
      for (const source of entry.sources) {
        const sizing = source.sizing
        expect(sizing.mode).toBe("grid")
        expect(sizing.supportedSizes).toContain(sizing.defaultSize)
        for (const size of sizing.supportedSizes) {
          expect(PARTICLE_SIZE_NAMES).toContain(size)
          expect(sizing.dimensions[size]).toMatchObject(canvasPresetDimensions(size))
        }
        expect(source.content.owner).toBeTruthy()
      }
    }
    expect(catalog.kinds).toHaveLength(15)
    expect(catalog.kinds.flatMap(entry => entry.presets.map(preset => preset.id)).sort()).toEqual(["data_view", "form", "image", "notes"])
  })

  it("preserves the email kind through saving, editing and opening the file on the canvas", () => {
    const id = "chat-document-" + ID(1)
    const created = updateRoadmapSection({}, id, { particleKind: "email", title: "Hello", content: "<p>Draft</p>" })
    const edited = updateRoadmapSection(created.nextProfile, id, { title: "New subject" })
    const sections = buildDocumentsRoadmapSections({ canAccessRoadmapDocuments: true, roadmapSections: resolveRoadmapSections(edited.nextProfile) })
    const section = sections.find(candidate => candidate.id === id)
    expect(section?.title).toBe("New subject")
    expect(documentParticleKind({ row: { source: "roadmap", section } })).toBe("email")
    expect(documentParticleKind({ row: { source: "roadmap", section: {} } })).toBe("document")
  })

  it("round trips a source-backed Email through the shared Board writer", async () => {
    const sectionId = "chat-document-" + ID(5)
    const email = createLibraryDocumentParticle(WORKSPACE, savedEmailReference(sectionId, "Friday orientation"), ID(5), NOW)
    const request = { input: batch(2, [registeredParticleWrite(email, null)]), workspaceId: WORKSPACE, now: NOW }
    expect((await prepareAuthorizedParticleMutation({ ...request, canEdit: false })).ok).toBe(false)
    const allowed = await prepareAuthorizedParticleMutation({ ...request, canEdit: true })
    if (!allowed.ok) throw Error(allowed.error)
    const restored = JSON.parse(JSON.stringify(allowed.value(undefined).graph))
    expect(readParticleContent(restored, email.id)).toMatchObject({
      kind: "email", source: { source: { kind: "roadmap", sectionId } },
    })
  })

  it("keeps source references and Work items as summaries when no draft Particle is available", () => {
    const item = { title: "Budget", description: "Existing budget" }
    expect(projectPlanParticle({ ...item, kind: "data_view" })).toBeNull()
    expect(projectPlanParticle({ ...item, kind: "form" })).toBeNull()
    expect(projectPlanParticle({ ...item, kind: "reference", budgetRows: [], questions: [] })).toBeNull()
    expect(projectPlanParticle({ ...item, kind: "note" })).toEqual({ kind: "notes", content: item.description })
  })

  it("exposes the same public kind on the frame and in the registry for an alternate storage kind", () => {
    const record = particle(1, "people")
    if (record.type !== "people") throw Error("Expected a people record")
    record.data.presentation = "person"
    record.data.personIds = [ID(2)]
    expect(particleInspectionProps(record)).toMatchObject({
      "data-particle-kind": "person", "data-particle-storage-type": "people",
    })
  })

  it.each(["activity", "decision", "calendar", "people", "metric", "workflow", "finance"] as const)("rejects direct creation of a standalone %s in the Board writer", async type => {
    const input = batch(2, [{ kind: "put_particle", particle: particle(1, type), expectedRevision: null }])
    const result = await prepareAuthorizedParticleMutation({ input, workspaceId: WORKSPACE, now: NOW, canEdit: true })
    if (!result.ok) throw Error(result.error)
    expect(() => result.value(undefined)).toThrow("removed")
  })

  it("creates a real objective in Work without a canvas placement", async () => {
    const input = batch(2, [{ kind: "put_particle", particle: particle(1, "objective"), expectedRevision: null }])
    const result = await prepareAuthorizedParticleMutation({ input, workspaceId: WORKSPACE, now: NOW, canEdit: true })
    if (!result.ok) throw Error(result.error)
    const saved = result.value(undefined).graph
    expect(saved.particles[0]).toMatchObject({ type: "objective", canvasHidden: true, canvasPinned: false })
    expect(readParticleContent(saved, ID(1))).toBeNull()
  })

  it("creates and edits a discovered kind through the existing revision-checked writer", async () => {
    const definition = describeCanvasParticleKind("image").sources[0]
    expect(definition.content.actions).toEqual(expect.arrayContaining(["create", "read", "update"]))
    const empty = graph([])
    const create = prepareParticleContentMutation(empty, {
      action: "create", kind: "image", fields: { title: "Annual funding" },
    }, { id: ID(1), now: NOW, position: { x: 12, y: 36 }, positionMode: "manual" })
    if (!create.ok) throw Error(create.error)
    const initialBatch = batch(2, create.value)
    const request = { input: initialBatch, workspaceId: WORKSPACE, now: NOW }
    const denied = await prepareAuthorizedParticleMutation({ ...request, canEdit: false })
    expect(denied.ok).toBe(false)
    const allowed = await prepareAuthorizedParticleMutation({ ...request, canEdit: true })
    if (!allowed.ok) throw Error(allowed.error)
    const saved = allowed.value(undefined).graph
    const original = readParticleContent(saved, ID(1))
    if (!original) throw Error("Missing saved Particle")
    const update = { action: "update", kind: original.kind, id: ID(1), expectedRevision: original.particle.revision, fields: { title: "New image" } }
    const change = prepareParticleContentMutation(saved, update)
    if (!change.ok) throw Error(change.error)
    const write = await prepareAuthorizedParticleMutation({ ...request, input: batch(3, change.value, saved.revision), canEdit: true })
    if (!write.ok) throw Error(write.error)
    const updated = write.value(JSON.parse(JSON.stringify(saved))).graph
    expect(readParticleContent(updated, ID(1))?.particle).toMatchObject({
      title: "New image", position: { x: 12, y: 36 },
    })
    expect(prepareParticleContentMutation(updated, update)).toMatchObject({ ok: false, code: "conflict" })
  })
})
