import { beforeEach, describe, expect, it, vi } from "vitest"
import { organizationFormLifecycleFixture, formFixtureId as id } from "../fixtures/organization-form-lifecycle"
import { formSourceCommandSchema } from "@/features/organization-forms/lib/form-source"
import { runFormSource } from "@/features/organization-forms/server/source-service"
import { runFormRecovery } from "@/features/organization-forms/server/recovery-service"
import { handleFormIntake } from "@/features/organization-forms/server/intake-route"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), auth: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), binding: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: mocks.auth } }) }))
vi.mock("@/lib/feature-flags", () => ({ publicSharingEnabled: true }))

const f = organizationFormLifecycleFixture()
const actorId = f.actors.creatorId
const source = f.standalone.source
const placement = f.shared.placements[1]
const { revision, layout, ...address } = placement
const savePlacement = formSourceCommandSchema.parse({ ...address, action: "save_form_placement", operationId: id(70), expectedPlacementRevision: revision, layout })
const unplace = formSourceCommandSchema.parse({ ...address, action: "unplace_form_source", operationId: id(71), expectedPlacementRevision: revision })
const reads = [
  { command: f.directory.command, value: f.directory.empty },
  { command: f.directory.command, value: f.directory.accessible },
  { command: formSourceCommandSchema.parse({ action: "read_form_source", organizationId: f.actors.organizationId, formId: source.formId }), value: source },
  { command: formSourceCommandSchema.parse({ action: "form_source_entry", organizationId: f.actors.organizationId, formId: source.formId }), value: { formId: source.formId, title: source.title, canManageInvitations: true } },
  { command: formSourceCommandSchema.parse({ action: "form_source_directory", organizationId: f.actors.organizationId, formId: source.formId }), value: { forms: [{ formId: source.formId, title: source.title }], next: null } },
  { command: formSourceCommandSchema.parse({ ...address, action: "read_form_placement" }), value: placement },
]
const writes = [
  { command: f.standalone.create, value: f.standalone.created },
  { command: f.stale.command, value: { formId: source.formId, operationId: id(42), revision: "c".repeat(64) } },
  { command: f.shared.place, value: f.shared.placed },
  { command: savePlacement, value: { ...f.shared.placed, operationId: id(70), revision: revision + 1 } },
  { command: unplace, value: { ...f.shared.placed, operationId: id(71), revision: revision + 1, removed: true } },
]
const httpWrites = writes.filter(({ command }) => command.action !== "create_form_source")
const request = (input: unknown) => new Request("https://example.org/api/public/forms/intake", {
  method: "POST", headers: { origin: "https://example.org", "content-type": "application/json" }, body: JSON.stringify(input),
})
beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ data: { user: { id: actorId } }, error: null })
  mocks.from.mockReturnValue({ select: mocks.select })
  mocks.select.mockReturnValue({ eq: mocks.eq })
  mocks.eq.mockReturnValue({ maybeSingle: mocks.binding })
  mocks.binding.mockResolvedValue({ data: { form_id: f.legacy.source.formId }, error: null })
})

// Controlled adapter proof only. SQL owns actual ACL/CAS/persistence/replay.
describe("independent source HTTP and service boundaries", () => {
  it.each([...reads, ...httpWrites])("dispatches $command.action with session authority and exact request identity", async ({ command, value }) => {
    mocks.rpc.mockResolvedValue({ data: value, error: null })
    const result = await handleFormIntake(request(command))
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ value })
    expect(result.headers.get("cache-control")).toContain("no-store")
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("organization_form_source_command", { p_actor_id: actorId, p_command: command })
  })

  it("accepts trusted server-bound creation but refuses browser-assigned source IDs", async () => {
    expect((await handleFormIntake(request(f.standalone.create))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValue({ data: f.standalone.created })
    expect(await runFormSource(actorId, f.standalone.create)).toEqual(f.standalone.created)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("organization_form_source_command", { p_actor_id: actorId, p_command: f.standalone.create })
  })

  it.each(writes)("keeps $command.action unknown after a lost reply and reuses the exact command", async ({ command, value }) => {
    const original = structuredClone(command)
    mocks.rpc.mockRejectedValueOnce(new Error("private transport detail")).mockResolvedValueOnce({ data: value })
    await expect(runFormSource(actorId, command)).rejects.toMatchObject({ status: 503, message: "Unable to confirm. Retry the same request.", uncertain: true })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(await runFormSource(actorId, command)).toEqual(value)
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0])
    expect(command).toEqual(original)
  })

  it.each(httpWrites)("retains HTTP uncertainty for $command.action transport failures", async ({ command }) => {
    mocks.rpc.mockRejectedValue(new Error("private transport detail"))
    const result = await handleFormIntake(request(command))
    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ error: "Unable to confirm. Retry the same request.", uncertain: true })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it.each(writes)("rejects malformed and foreign $command.action receipts", async ({ command, value }) => {
    for (const data of [{ success: true }, { ...value, formId: id(900) }, { ...value, operationId: id(901) }]) {
      mocks.rpc.mockResolvedValue({ data })
      await expect(runFormSource(actorId, command)).rejects.toMatchObject({ status: 503, uncertain: true })
    }
  })

  it.each(["organizationId", "canvasId", "placementId"])("rejects a placement receipt with another %s", async key => {
    mocks.rpc.mockResolvedValue({ data: { ...f.shared.placed, [key]: id(900) } })
    await expect(runFormSource(actorId, f.shared.place)).rejects.toMatchObject({ status: 503, uncertain: true })
  })

  it.each([["42501", 403], ["PT409", 409], ["40001", 409], ["23505", 409], ["22023", 400]] as const)("preserves %s as a confirmed refusal without replaying", async (code, status) => {
    mocks.rpc.mockResolvedValue({ error: { code, message: "private source detail" } })
    const result = await handleFormIntake(request(f.shared.place))
    expect(result.status).toBe(status)
    expect(await result.json()).toMatchObject({ uncertain: false })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it("requires authentication and rejects authority injection before dispatch", async () => {
    for (const command of [f.standalone.create, f.shared.place, unplace]) {
      const result = await handleFormIntake(request({ ...command, actorId: id(900) }))
      expect(result.status).toBe(400)
    }
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.auth.mockResolvedValue({ data: { user: null } })
    expect((await handleFormIntake(request(f.shared.place))).status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("fails read responses closed without presenting them as uncertain writes", async () => {
    mocks.rpc.mockResolvedValue({ data: { ...source, formId: id(900) } })
    await expect(runFormSource(actorId, reads[0].command)).rejects.toMatchObject({ status: 503, uncertain: false })
    mocks.rpc.mockRejectedValue(new Error("transport"))
    expect(await (await handleFormIntake(request(reads[3].command))).json()).toMatchObject({ uncertain: false })
  })

  it("validates direct caller commands before the canonical writer", async () => {
    await expect(runFormSource(actorId, { ...f.standalone.create, schemaVersion: 99 } as never)).rejects.toMatchObject({ status: 400, uncertain: false })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe("immutable version source resolution", () => {
  const read = { action: "read_form_source" as const, versionId: f.legacy.version.id }
  const save = { action: "save_form_source" as const, versionId: read.versionId, operationId: id(80), expectedRevision: source.revision, content: { title: source.title, description: source.description, definition: source.definition } }
  it.each([false, true])("binds legacy version targets after authorization (write=%s)", async write => {
    const value = write ? { formId: f.legacy.source.formId, operationId: save.operationId, revision: source.revision } : f.legacy.source
    mocks.rpc.mockResolvedValue({ data: value })
    expect(await runFormSource(actorId, write ? save : read)).toEqual(value)
    expect(mocks.from).toHaveBeenCalledWith("organization_form_versions")
    expect(mocks.select).toHaveBeenCalledWith("form_id")
    expect(mocks.eq).toHaveBeenCalledWith("id", read.versionId)
    expect(mocks.rpc.mock.invocationCallOrder[0]).toBeLessThan(mocks.from.mock.invocationCallOrder[0])
  })
  it("does not confirm a version-target save from another form's receipt", async () => {
    mocks.rpc.mockResolvedValue({ data: { formId: source.formId, operationId: save.operationId, revision: source.revision } })
    await expect(runFormSource(actorId, save)).rejects.toMatchObject({ status: 503, uncertain: true })
  })
  it.each([{ data: null }, { error: { message: "private binding error" } }])("retains uncertainty when post-write binding cannot be confirmed", async binding => {
    mocks.rpc.mockResolvedValue({ data: { formId: f.legacy.source.formId, operationId: save.operationId, revision: source.revision } })
    mocks.binding.mockResolvedValue(binding)
    await expect(runFormSource(actorId, save)).rejects.toMatchObject({ status: 503, uncertain: true })
  })
  it("never queries an immutable binding after source access is denied", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } })
    await expect(runFormSource(actorId, read)).rejects.toMatchObject({ status: 403, uncertain: false })
    expect(mocks.from).not.toHaveBeenCalled()
  })
})

describe("source recovery receipt continuity", () => {
  const command = { action: "recover_form" as const, organizationId: f.actors.organizationId, formId: source.formId, operationId: id(81), expectedRevision: 1 }
  const receipt = { formId: command.formId, operationId: command.operationId, revision: 2 }
  it("returns only the exact recovery receipt", async () => {
    mocks.rpc.mockResolvedValue({ data: receipt })
    expect(await runFormRecovery(actorId, command)).toEqual(receipt)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("organization_form_recovery", { p_actor_id: actorId, p_command: command })
  })
  it.each([{ ...receipt, formId: id(900) }, { ...receipt, operationId: id(900) }, null])("preserves unknown recovery for invalid or foreign receipts", async data => {
    mocks.rpc.mockResolvedValue({ data })
    await expect(runFormRecovery(actorId, command)).rejects.toMatchObject({ status: 503, uncertain: true })
  })
  it("preserves transport uncertainty and business conflict semantics", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("transport"))
    await expect(runFormRecovery(actorId, command)).rejects.toMatchObject({ status: 503, uncertain: true })
    mocks.rpc.mockResolvedValue({ error: { code: "PT409" } })
    await expect(runFormRecovery(actorId, command)).rejects.toMatchObject({ status: 409, uncertain: false })
  })
})
