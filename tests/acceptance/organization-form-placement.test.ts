import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "../../src/lib/supabase"
const projection = vi.hoisted(() => ({ admin: vi.fn(), rpc: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: projection.admin }))
import { readWorkspaceBoardForProjection } from "../../src/lib/organization/particle-board-read"
import { sendFormCommand, IntakeRequestError } from "../../src/features/organization-forms/hooks/intake-client"
import { particleWidgetSchema } from "../../src/features/workspace-particles/lib/particle-widget-schema"
import { organizationFormLifecycleFixture } from "../fixtures/organization-form-lifecycle"

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => { projection.rpc.mockReset(); projection.admin.mockReset().mockReturnValue({ rpc: projection.rpc }) })

describe("form source transport and placement projections", () => {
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
