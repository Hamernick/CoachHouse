import { afterEach, describe, expect, it, vi } from "vitest"
import { sendFormCommand, IntakeRequestError } from "../../src/features/organization-forms/hooks/intake-client"
import { particleWidgetSchema } from "../../src/features/workspace-particles/lib/particle-widget-schema"
import { organizationFormLifecycleFixture } from "../fixtures/organization-form-lifecycle"

afterEach(() => vi.unstubAllGlobals())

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
})
