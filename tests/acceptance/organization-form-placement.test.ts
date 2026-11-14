import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "../../src/lib/supabase"
const projection = vi.hoisted(() => ({ admin: vi.fn(), rpc: vi.fn() }))
const creation = vi.hoisted(() => ({ actor: vi.fn(), source: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: projection.admin }))
vi.mock("@/app/(dashboard)/my-organization/_lib/workspace-actions-support", () => ({ resolveActor: creation.actor, canEditWorkspaceLayout: async () => true }))
vi.mock("@/features/workspace-particles/server", () => ({ projectParticleGraphAudience: async (graph: unknown) => graph }))
vi.mock("@/features/organization-forms/server", async () => ({
  runFormSource: creation.source,
  FormIntakeError: (await import("../../src/features/organization-forms/server/intake-error")).FormIntakeError,
}))
import { readWorkspaceBoardForProjection } from "../../src/lib/organization/particle-board-read"
import { writeWorkspaceParticleBatch } from "../../src/app/(dashboard)/my-organization/_lib/workspace-particle-write"
import { createWorkspaceFormSourceAction } from "../../src/app/(dashboard)/my-organization/_lib/workspace-particle-actions"
import { FormIntakeError } from "../../src/features/organization-forms/server/intake-error"
import { sendFormCommand, IntakeRequestError } from "../../src/features/organization-forms/hooks/intake-client"
import { particleWidgetSchema } from "../../src/features/workspace-particles/lib/particle-widget-schema"
import { prepareFormParticleTransport, formParticleBatchSchema } from "../../src/features/workspace-particles/lib/particle-command"
import { createParticle } from "../../src/features/workspace-particles/lib/particle-registry"
import { emptyParticleGraph } from "../../src/features/workspace-particles/lib/graph-validation"
import { organizationFormLifecycleFixture, formFixtureId } from "../fixtures/organization-form-lifecycle"

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  projection.rpc.mockReset(); projection.admin.mockReset().mockReturnValue({ rpc: projection.rpc })
  creation.actor.mockReset(); creation.source.mockReset()
})

describe("form source transport and placement projections", () => {
  it("binds one server form ID to actor/organization/operation across lost-reply retries", async () => {
    const f = organizationFormLifecycleFixture()
    const input = { organizationId: f.actors.organizationId, operationId: "a5000000-0000-4000-8000-000000000090", content: f.partialEdit.before }
    const actor = { user: { id: f.actors.creatorId }, activeOrg: { orgId: f.actors.organizationId, role: "owner" }, supabase: {} }
    creation.actor.mockResolvedValue(actor)
    creation.source.mockRejectedValueOnce(new FormIntakeError(503, "Unknown", true)).mockImplementation(async (_actor, command) => ({ formId: command.formId, operationId: command.operationId, revision: "a".repeat(64) }))
    expect(await createWorkspaceFormSourceAction(input)).toMatchObject({ ok: false, code: "unavailable" })
    expect(await createWorkspaceFormSourceAction(input)).toMatchObject({ ok: true })
    expect(creation.source.mock.calls[0]).toEqual(creation.source.mock.calls[1])
    expect(creation.source.mock.calls[1][0]).toBe(f.actors.creatorId)
    const command = creation.source.mock.calls[1][1]
    expect(command.formId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/)
    expect(command).not.toHaveProperty("originCanvasId")
    await createWorkspaceFormSourceAction({ ...input, content: { ...input.content, title: "Changed payload" } })
    expect(creation.source.mock.calls[2][1].formId).toBe(command.formId)
    // The canonical writer now sees the same operation/identity and must reject
    // altered payload reuse; ingress never allocates another form to escape it.
    creation.actor.mockResolvedValue({ ...actor, user: { id: f.actors.editorId } })
    await createWorkspaceFormSourceAction(input)
    expect(creation.source.mock.calls[3][1].formId).not.toBe(command.formId)
  })

  it("rejects browser source identity injection and workspace switching before dispatch", async () => {
    const f = organizationFormLifecycleFixture(), input = { organizationId: f.actors.organizationId, operationId: "a5000000-0000-4000-8000-000000000090", content: f.partialEdit.before }
    expect(await createWorkspaceFormSourceAction({ ...input, formId: f.standalone.source.formId })).toMatchObject({ ok: false, code: "invalid" })
    creation.actor.mockResolvedValue({ user: { id: f.actors.creatorId }, activeOrg: { orgId: f.actors.foreignOrganizationId, role: "owner" }, supabase: {} })
    expect(await createWorkspaceFormSourceAction(input)).toMatchObject({ ok: false, code: "scope" })
    expect(creation.source).not.toHaveBeenCalled()
  })

  it("preserves the exact source-save operation after a lost reply", async () => {
    const f = organizationFormLifecycleFixture(), fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError("Connection closed after commit"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ value: { formId: f.standalone.source.formId, operationId: "operationId" in f.stale.command ? f.stale.command.operationId : "", revision: f.stale.currentSource.revision } })))
    vi.stubGlobal("fetch", fetch)
    await expect(sendFormCommand(f.stale.command)).rejects.toMatchObject({ uncertain: true, status: 503 })
    await sendFormCommand(f.stale.command)
    expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(f.stale.command)
  })

  it("treats missing/malformed create and placement replies as unknown writes", async () => {
    const f = organizationFormLifecycleFixture()
    for (const command of [f.standalone.create, f.shared.place]) {
      for (const response of [() => Promise.reject(new Error("Timeout")), () => Promise.resolve(new Response("not json")), () => Promise.resolve(new Response(JSON.stringify({})))]) {
        vi.stubGlobal("fetch", vi.fn(response))
        await expect(sendFormCommand(command)).rejects.toMatchObject({ uncertain: true })
      }
    }
  })

  it.each([401, 403, 409])("keeps authenticated HTTP %s on its existing certain recovery path", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Review access or saved content", uncertain: false }), { status })))
    await expect(sendFormCommand(organizationFormLifecycleFixture().stale.command)).rejects.toMatchObject({ status, uncertain: false })
  })

  it("does not describe an unavailable read as an uncertain mutation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")))
    const f = organizationFormLifecycleFixture()
    await expect(sendFormCommand({ action: "read_form_source", organizationId: f.actors.organizationId, formId: f.standalone.source.formId })).rejects.toEqual(new IntakeRequestError("Unable to confirm. Retry the same request.", false))
  })

  it("retains legacy form widgets and binds migrated projections to a separate source token", () => {
    const f = organizationFormLifecycleFixture(), legacy = { kind: "form", definition: f.legacy.source.definition }
    expect(particleWidgetSchema.parse(legacy)).toEqual(legacy)
    const migrated = { ...legacy, source: f.standalone.reference, sourceRevision: f.standalone.source.revision }
    expect(particleWidgetSchema.parse(migrated)).toEqual(migrated)
    expect(particleWidgetSchema.safeParse({ ...legacy, source: migrated.source }).success).toBe(false)
    expect(particleWidgetSchema.safeParse({ ...legacy, sourceRevision: migrated.sourceRevision }).success).toBe(false)
    expect(particleWidgetSchema.safeParse({ ...migrated, sourceRevision: 3 }).success).toBe(false)
    expect(particleWidgetSchema.safeParse({ ...migrated, source: { ...migrated.source, kind: "workspace_note" } }).success).toBe(false)
  })

  it("reads the actor-bound canonical projection even when raw board reads would succeed", async () => {
    const f = organizationFormLifecycleFixture(), raw = { from: vi.fn() }, state = { particleGraph: { source: "canonical" } }
    projection.rpc.mockResolvedValue({ data: { state }, error: null })
    const result = await readWorkspaceBoardForProjection(raw as unknown as SupabaseClient<Database>, f.actors.organizationId, f.actors.creatorId)
    expect(result).toEqual({ data: { state }, error: null })
    expect(projection.admin).toHaveBeenCalledWith({ actorId: f.actors.creatorId, requestTimeoutMs: 10000 })
    expect(projection.rpc).toHaveBeenCalledWith("read_workspace_canvas_projection", { p_org_id: f.actors.organizationId, p_actor_id: f.actors.creatorId })
    expect(raw.from).not.toHaveBeenCalled()
  })

  it("never falls back to stale board bytes after denial, invalid projection or unavailable authority", async () => {
    const f = organizationFormLifecycleFixture(), raw = { from: vi.fn() }
    for (const reply of [{ data: null, error: { code: "42501", message: "Revoked" } }, { data: {}, error: null }, { data: { state: null }, error: null }]) {
      projection.rpc.mockResolvedValue(reply)
      const result = await readWorkspaceBoardForProjection(raw as unknown as SupabaseClient<Database>, f.actors.organizationId, f.actors.revokedId)
      expect(result.data).toBeNull(); expect(result.error).toBeTruthy()
    }
    projection.admin.mockImplementation(() => { throw new Error("Missing server credentials") })
    expect((await readWorkspaceBoardForProjection(raw as unknown as SupabaseClient<Database>, f.actors.organizationId, f.actors.creatorId)).error).toBeTruthy()
    expect(raw.from).not.toHaveBeenCalled()
  })
})


describe("canonical form placement dispatch", () => {
  function fixture() {
    const f = organizationFormLifecycleFixture(), graph = emptyParticleGraph(f.actors.organizationId)
    const item = createParticle("activity", { id: f.shared.placements[0].placementId, workspaceId: graph.workspaceId, title: f.standalone.source.title, now: "2026-11-01T12:00:00Z" })
    if (item.type !== "activity") throw new Error("Fixture")
    item.data.widget = { kind: "form", definition: f.standalone.source.definition, source: f.standalone.reference, sourceRevision: f.standalone.source.revision }
    graph.particles = [item]
    return { f, graph, item, base: { id: formFixtureId(95), workspaceId: graph.workspaceId, baseRevision: 0, requireExactRevision: false } }
  }
  it("maps create/move/unplace to separate domain revisions and refuses mixed operations", () => {
    const { graph, item, base, f } = fixture()
    const add = prepareFormParticleTransport({ ...base, operations: [{ kind: "put_particle", particle: item, expectedRevision: null }] }, graph)
    expect(add).toMatchObject({ ok: true, value: { formPlacement: { action: "place_form_source", formId: f.standalone.source.formId, expectedSourceRevision: f.standalone.source.revision } } })
    const move = { kind: "move_particles" as const, mode: "manual" as const, positions: [{ id: item.id, expectedRevision: 0, position: { x: 200, y: 300 } }] }
    expect(prepareFormParticleTransport({ ...base, operations: [move] }, graph)).toMatchObject({ ok: true, value: { formPlacement: { action: "save_form_placement", expectedPlacementRevision: 0, layout: { position: { x: 200, y: 300 } } } } })
    const remove = prepareFormParticleTransport({ ...base, operations: [{ kind: "remove_particle", id: item.id, expectedRevision: 0 }] }, graph)
    expect(remove).toMatchObject({ ok: true, value: { formPlacement: { action: "unplace_form_source", formId: f.standalone.source.formId, placementId: item.id, expectedPlacementRevision: 0 } } })
    expect(prepareFormParticleTransport({ ...base, operations: [move, { kind: "set_root", id: null, expectedId: null }] }, graph)).toMatchObject({ ok: false, code: "invalid" })
    if (!remove.ok || !("formPlacement" in remove.value)) throw new Error("Expected envelope")
    expect(formParticleBatchSchema.safeParse({ ...remove.value, formPlacement: { ...remove.value.formPlacement, placementId: formFixtureId(999) } }).success).toBe(false)
    expect(formParticleBatchSchema.safeParse({ ...remove.value, formPlacement: { ...remove.value.formPlacement, operationId: formFixtureId(999) } }).success).toBe(false)
    expect(formParticleBatchSchema.safeParse({ ...remove.value, formPlacement: { ...remove.value.formPlacement, organizationId: f.actors.foreignOrganizationId } }).success).toBe(false)
  })
  it("dispatches exact unplace retry with its retained source identity after projection disappears", async () => {
    const { f, graph, item, base } = fixture()
    const request = prepareFormParticleTransport({ ...base, operations: [{ kind: "remove_particle", id: item.id, expectedRevision: 0 }] }, graph)
    if (!request.ok) throw new Error("Expected request")
    const client = { rpc: projection.rpc }
    creation.actor.mockResolvedValue({ user: { id: f.actors.creatorId }, activeOrg: { orgId: graph.workspaceId, role: "owner" }, supabase: client })
    creation.source.mockRejectedValueOnce(new FormIntakeError(503, "Unknown", true)).mockResolvedValue({})
    const empty = { ...graph, revision: 1, particles: [] }
    projection.rpc.mockResolvedValue({ data: { state: { particleGraph: empty } }, error: null })
    expect(await writeWorkspaceParticleBatch(request.value)).toMatchObject({ ok: false, code: "unavailable" })
    expect(await writeWorkspaceParticleBatch(request.value)).toMatchObject({ ok: true, value: { graph: empty, inverse: [] } })
    expect(creation.source.mock.calls[0]).toEqual(creation.source.mock.calls[1])
    expect(creation.source.mock.calls[1]).toEqual([f.actors.creatorId, expect.objectContaining({ organizationId: graph.workspaceId, canvasId: null, operationId: base.id, formId: f.standalone.source.formId })])
    creation.actor.mockResolvedValue({ user: { id: f.actors.creatorId }, activeOrg: { orgId: f.actors.foreignOrganizationId, role: "owner" }, supabase: client })
    expect(await writeWorkspaceParticleBatch(request.value)).toMatchObject({ ok: false, code: "scope" })
    expect(creation.source).toHaveBeenCalledTimes(2)
  })
})
