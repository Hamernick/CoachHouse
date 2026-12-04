import { beforeEach, describe, expect, it, vi } from "vitest"
import { organizationFormLifecycleFixture, formFixtureId as id } from "../fixtures/organization-form-lifecycle"
import { pageChoice } from "@/features/workspace-sharing/lib/page-editor"
import { formVersionSchema } from "@/features/organization-forms/lib/form-version"
import { workspacePageSnapshotSchema } from "@/features/workspace-sharing/lib/page-schema"
import { bindPageForms, resolvePageFormSources } from "@/features/workspace-sharing/server/page-form-publication"
import { reviewWorkspacePage, writeWorkspacePage } from "@/features/workspace-sharing/server/page-service"
import { FormIntakeError } from "@/features/organization-forms/server"
import { createParticle, emptyParticleGraph } from "@/features/workspace-particles"

const mocks = vi.hoisted(() => ({ source: vi.fn(), actor: vi.fn(), page: vi.fn(), sources: vi.fn(), rpc: vi.fn() }))
vi.mock("@/features/organization-forms/server", async () => ({
  ...await vi.importActual<typeof import("@/features/organization-forms/server")>("@/features/organization-forms/server"), runFormSource: mocks.source,
}))
vi.mock("@/features/workspace-sharing/server/page-context", async () => ({
  ...await vi.importActual<typeof import("@/features/workspace-sharing/server/page-context")>("@/features/workspace-sharing/server/page-context"),
  loadPageActor: mocks.actor, loadSavedPage: mocks.page, loadSavedPageSources: mocks.sources,
}))
vi.mock("@/features/workspace-sharing/server/page-canvas-access", () => ({ assertPageCanvasManagement: vi.fn(async () => {}) }))
vi.mock("@/features/workspace-sharing/server/page-asset-sources", () => ({ resolvePageImageSources: vi.fn(async () => new Map()) }))
vi.mock("@/features/workspace-sharing/server/page-document-sources", () => ({ resolvePageDocumentSources: vi.fn(async () => new Map()) }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
vi.mock("@/lib/feature-flags", () => ({ publicSharingEnabled: true }))

const f = organizationFormLifecycleFixture()
const snapshot = (placements = [f.shared.placements[0]]) => workspacePageSnapshotSchema.parse({
  version: 1, brand: { name: "Synthetic organization", organizationSlug: "synthetic-organization" },
  title: "Volunteer", description: "Choose your availability",
  items: placements.map(placement => ({ id: placement.placementId, title: f.shared.source.title,
    description: f.shared.source.description, content: { kind: "form", definition: structuredClone(f.shared.source.definition) } })),
})
const bindings = (sourceRevision = f.shared.source.revision) => new Map(f.shared.placements.map(placement => [placement.placementId,
  { placementId: placement.placementId, formId: placement.formId, sourceRevision }]))

const now = "2026-11-01T12:00:00Z"
function sourceGraph() {
  return { ...emptyParticleGraph(f.actors.organizationId), revision: Math.max(...f.shared.placements.map(placement => placement.revision)), particles: f.shared.placements.map(placement => {
    const base = createParticle("activity", { id: placement.placementId, workspaceId: f.actors.organizationId, now })
    if (base.type !== "activity") throw new Error("Expected activity fixture")
    return { ...base, title: "Old copied title", position: placement.layout.position, revision: placement.revision,
      data: { ...base.data, widget: { kind: "form" as const, definition: structuredClone(f.shared.source.definition),
        source: f.standalone.reference, sourceRevision: "0".repeat(64) } } }
  }) }
}
const actor = { orgId: f.actors.organizationId, actorId: f.actors.creatorId, supabase: {} }
const reviewInput = { pageId: id(90), expectedRevision: 0,
  draft: { title: "Volunteer", description: "", particleIds: f.shared.placements.map(placement => placement.placementId) } }
const command = { ...reviewInput, operationId: id(91), intent: "publish" as const }
beforeEach(() => {
  vi.resetAllMocks()
  mocks.source.mockResolvedValue(f.shared.source)
  mocks.actor.mockResolvedValue(actor)
  mocks.page.mockResolvedValue(null)
  const graph = sourceGraph()
  mocks.sources.mockResolvedValue({ graph, canonicalGraph: graph, profile: { name: "Synthetic organization" }, public_slug: "synthetic-organization", updated_at: now })
  mocks.rpc.mockImplementation(async (_name: string, args: Record<string, unknown>) => ({ data: { replayed: false, page: {
    id: id(90), org_id: f.actors.organizationId, canvas_id: null, link_id: id(92), revision: 1,
    title: reviewInput.draft.title, description: "", particle_ids: reviewInput.draft.particleIds,
    visibility: "public", published_snapshot: args.p_snapshot, published_at: now, created_at: now, updated_at: now,
    last_operation_id: command.operationId, last_operation_actor: actor.actorId, last_operation_hash: "a".repeat(64),
  } }, error: null }))
})

// Pure projection proof. Canonical source authorization, locked revision checks,
// persistence and historical intake continuity require integrated P01 SQL.
describe("independent form publication identity", () => {
  it("retains the legacy identity/hash path when no migrated binding is supplied", () => {
    const legacy = snapshot([f.legacy.placement])
    const repeated = structuredClone(legacy)
    const result = bindPageForms(legacy, id(90), 2)
    expect(result).toEqual(bindPageForms(repeated, id(90), 2, new Map()))
    expect(result[0].formId).toBe(f.legacy.source.formId)
    expect(result[0]).not.toHaveProperty("sourceBinding")
    expect(formVersionSchema.safeParse(result[0]).success).toBe(true)
  })

  it("publishes two placements of one form with separate version identities", () => {
    const page = snapshot(f.shared.placements)
    const result = bindPageForms(page, id(90), 2, bindings())
    expect(result.map(version => version.formId)).toEqual([f.shared.source.formId, f.shared.source.formId])
    expect(new Set(result.map(version => version.id)).size).toBe(2)
    for (const [index, version] of result.entries()) {
      expect(version.sourceBinding).toEqual(bindings().get(page.items[index].id))
      expect(page.items[index].content).toMatchObject({ intakeVersionId: version.id })
      expect(version.definition.questions.map(question => question.id)).toEqual(f.shared.source.definition.questions.map(question => question.id))
      const { sourceBinding, ...publicVersion } = version
      expect(sourceBinding).toBeDefined()
      expect(formVersionSchema.safeParse(publicVersion).success).toBe(true)
    }
    expect(workspacePageSnapshotSchema.safeParse(page).success).toBe(true)
    expect(JSON.stringify(page)).not.toContain("sourceBinding")
    expect(JSON.stringify(page)).not.toContain("sourceRevision")
  })

  it("invalidates review/version identity when the source token changes with identical content", () => {
    const original = bindPageForms(snapshot(), id(90), 2, bindings())[0]
    const changed = bindPageForms(snapshot(), id(90), 2, bindings("b".repeat(64)))[0]
    expect(changed.id).not.toBe(original.id)
    expect(changed.definition).toEqual(original.definition)
    expect(changed.formId).toBe(original.formId)
  })

  it("rejects foreign placement bindings and malformed source revisions", () => {
    const placement = f.shared.placements[0]
    const wrongPlacement = new Map([[placement.placementId, { placementId: id(999), formId: placement.formId, sourceRevision: f.shared.source.revision }]])
    expect(() => bindPageForms(snapshot(), id(90), 2, wrongPlacement)).toThrow(/placement changed/)
    expect(() => bindPageForms(snapshot(), id(90), 2, bindings("invalid"))).toThrow()
  })

  it("keeps prepared immutable questions independent of later source draft edits", () => {
    const page = snapshot()
    const prepared = bindPageForms(page, id(90), 2, bindings())[0]
    const retained = structuredClone(prepared)
    if (page.items[0].content.kind !== "form") throw new Error("Expected form fixture")
    page.items[0].content.definition.questions[0].label = "Later private edit"
    expect(prepared).toEqual(retained)
    expect(prepared.definition.questions[0].label).toBe("Your name")
  })
})

describe("selected canonical publication sources", () => {
  const resolve = (graph = sourceGraph(), particleIds = reviewInput.draft.particleIds) => resolvePageFormSources({
    graph, particleIds, organizationId: actor.orgId, actorId: actor.actorId,
  })
  it("reviews the canonical questions when a linked placement still has an empty form", async () => {
    const graph = sourceGraph()
    const placement = graph.particles[0]
    placement.data.widget.definition = { questions: [] }
    expect(pageChoice(placement)).toMatchObject({ isForm: true, reason: null })
    const { graph: reviewed } = await resolve(graph, [placement.id])
    const form = reviewed.particles.find(item => item.id === placement.id)
    expect(form?.type === "activity" && form.data.widget?.kind === "form" && form.data.widget.definition)
      .toEqual(f.shared.source.definition)
    const { source: _source, sourceRevision: _revision, ...inline } = placement.data.widget
    expect(pageChoice({ ...placement, data: { ...placement.data, widget: inline } }).reason)
      .toBe("Add at least one question.")
  })
  it("hydrates canonical content without mutating board CAS or placement geometry", async () => {
    const graph = sourceGraph(), original = structuredClone(graph)
    const result = await resolve(graph)
    expect(mocks.source).toHaveBeenCalledExactlyOnceWith(actor.actorId, { action: "read_form_source", organizationId: actor.orgId, formId: f.shared.source.formId })
    expect(graph).toEqual(original)
    expect(result.graph.particles.map(particle => particle.title)).toEqual([f.shared.source.title, f.shared.source.title])
    expect(result.graph.particles.map(particle => [particle.id, particle.revision, particle.position])).toEqual(original.particles.map(particle => [particle.id, particle.revision, particle.position]))
    expect(result.bindings).toEqual([...bindings().values()])
  })
  it("reads only selected forms and leaves other copied content untouched", async () => {
    const graph = sourceGraph()
    graph.particles[1].data.widget.source = { ...f.standalone.reference, id: id(999) }
    const result = await resolve(graph, [graph.particles[0].id])
    expect(mocks.source).toHaveBeenCalledTimes(1)
    expect(result.graph.particles[1]).toEqual(graph.particles[1])
    expect(result.bindings).toHaveLength(1)
  })
  it("refuses foreign sources and missing placements before source disclosure", async () => {
    const graph = sourceGraph()
    graph.particles[0].data.widget.source = { ...f.standalone.reference, organizationId: f.actors.foreignOrganizationId }
    expect(pageChoice(graph.particles[0]).reason).toBe("This form belongs to a different organization.")
    await expect(resolve(graph, [graph.particles[0].id])).rejects.toMatchObject({ code: "scope" })
    expect(mocks.source).not.toHaveBeenCalled()
    await expect(resolve(sourceGraph(), [id(999)])).rejects.toMatchObject({ code: "conflict" })
    expect(mocks.source).not.toHaveBeenCalled()
  })
  it("never falls back to copied form content after revoked or unavailable source reads", async () => {
    mocks.source.mockRejectedValueOnce(new FormIntakeError(403, "Private source detail"))
    await expect(resolve()).rejects.toMatchObject({ code: "scope", message: "You no longer have permission to publish this form." })
    mocks.source.mockRejectedValue(new Error("Private transport detail"))
    await expect(resolve()).rejects.toMatchObject({ code: "unavailable", message: "Unable to load the saved form for publication. Try again." })
  })
})

describe("reviewed source binding through the existing publication service", () => {
  it("sends private canonical bindings to the commit while preserving board CAS and public snapshots", async () => {
    const saved = await mocks.sources()
    const review = await reviewWorkspacePage(reviewInput)
    expect(mocks.source).toHaveBeenCalledTimes(2) // One canonical read per review pass, despite two placements.
    const result = await writeWorkspacePage({ ...command, reviewToken: review.reviewToken })
    expect(result.page.publishedSnapshot?.items.map(item => item.id)).toEqual(reviewInput.draft.particleIds)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    const [rpc, args] = mocks.rpc.mock.calls[0]
    expect(rpc).toBe("commit_workspace_page")
    expect(args.p_expected_graph).toBe(saved.canonicalGraph)
    expect(args.p_form_versions.map((version: { sourceBinding: unknown }) => version.sourceBinding)).toEqual([...bindings().values()])
    expect(JSON.stringify(args.p_snapshot)).not.toContain("sourceBinding")
    expect(JSON.stringify(args.p_snapshot)).not.toContain("sourceRevision")
  })
  it("rejects an old review after same-content source revision changes", async () => {
    const review = await reviewWorkspacePage(reviewInput)
    mocks.source.mockResolvedValue({ ...f.shared.source, revision: "b".repeat(64) })
    await expect(writeWorkspacePage({ ...command, reviewToken: review.reviewToken })).rejects.toMatchObject({ code: "conflict" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("rechecks source revision and permissions after asset preparation", async () => {
    mocks.source.mockResolvedValueOnce(f.shared.source).mockResolvedValue({ ...f.shared.source, revision: "b".repeat(64) })
    await expect(reviewWorkspacePage(reviewInput)).rejects.toMatchObject({ code: "conflict" })
    mocks.source.mockResolvedValueOnce(f.shared.source).mockRejectedValue(new FormIntakeError(403, "Revoked"))
    await expect(reviewWorkspacePage(reviewInput)).rejects.toMatchObject({ code: "scope" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
