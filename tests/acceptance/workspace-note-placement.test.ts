import { beforeEach, describe, expect, it, vi } from "vitest"
import { notePlacementCommandSchema, parseNotePlacementResult } from "@/features/workspace-particles/lib/note-placement"
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), admin: vi.fn(), actor: vi.fn(), persist: vi.fn(), projection: vi.fn(), prepare: vi.fn(), audience: vi.fn(), canvas: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: mocks.admin }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/app/(dashboard)/my-organization/_lib/workspace-actions-support", () => ({ resolveActor: mocks.actor, canEditWorkspaceLayout: async () => true }))
vi.mock("@/app/(dashboard)/my-organization/_lib/workspace-board-state-write", () => ({ persistWorkspaceBoardState: mocks.persist }))
vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout", () => ({ buildDefaultBoardState: () => ({}) }))
vi.mock("@/lib/organization/particle-board-read", () => ({ readWorkspaceBoardForProjection: mocks.projection }))
vi.mock("@/lib/organization/workspace-canvas-access", () => ({ assertWorkspaceCanvasAccess: mocks.canvas }))
vi.mock("@/features/workspace-management", () => ({ selectWorkspaceState: (state: unknown) => state, workspaceIdSchema: { safeParse: () => ({ success: true }) } }))
vi.mock("@/actions/roadmap-calendar-helpers", () => ({ resolveCalendarAccess: vi.fn() }))
vi.mock("@/features/organization-forms/server", () => ({ runFormSource: vi.fn(), FormIntakeError: class extends Error {} }))
vi.mock("@/features/workspace-particles", () => ({
  prepareAuthorizedParticleMutation: mocks.prepare, readParticleGraph: (graph: unknown) => ({ ok: true, value: graph }), particleCalendarChanged: () => false,
  formParticleBatchSchema: {}, noteParticleBatchSchema: {}, ParticleMutationError: class extends Error { constructor(public code: string, message: string) { super(message) } },
}))
vi.mock("@/features/workspace-particles/server", () => ({
  assertParticleSourceReferenceAccess: vi.fn(), assertParticleAudienceMutation: vi.fn(), projectParticleGraphAudience: mocks.audience,
  runNotePlacement: vi.fn(), NoteSourceError: class extends Error {},
}))
import { runNotePlacement } from "@/features/workspace-particles/server/note-placement-service"
import { writeWorkspaceParticleBatch } from "@/app/(dashboard)/my-organization/_lib/workspace-particle-write"

const address = { schemaVersion: 1 as const, organizationId: "11111111-1111-4111-8111-111111111111",
  canvasId: null, noteId: "22222222-2222-4222-8222-222222222222", placementId: "33333333-3333-4333-8333-333333333333" }
const command = { ...address, action: "place_note_source" as const, operationId: "44444444-4444-4444-8444-444444444444",
  expectedSourceRevision: "a".repeat(64), layout: { position: { x: 0, y: 0 }, positionMode: "managed" as const, locked: false } }
const receipt = { ...address, operationId: command.operationId, revision: 0 }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.admin.mockReturnValue({ rpc: mocks.rpc })
  mocks.rpc.mockResolvedValue({ data: receipt, error: null })
})
describe("independent note placement boundary", () => {
  it("retains exact identity and rejects copied content, rights and deletion", () => {
    expect(notePlacementCommandSchema.parse(command)).toEqual(command)
    for (const change of [{ body: { content: "copied" } }, { canEdit: true }, { action: "delete_note_source" },
      { placementId: command.noteId }, { expectedSourceRevision: "old" }, { layout: { ...command.layout, width: 10 } }])
      expect(notePlacementCommandSchema.safeParse({ ...command, ...change }).success).toBe(false)
  })
  it("unlink confirms only placement removal with its exact CAS and operation", () => {
    const unlink = { ...address, action: "unplace_note_source" as const, operationId: command.operationId, expectedPlacementRevision: 2 }
    expect(notePlacementCommandSchema.parse(unlink)).toEqual(unlink)
    expect(parseNotePlacementResult(unlink, { ...receipt, revision: 3, removed: true }).removed).toBe(true)
    expect(() => parseNotePlacementResult(unlink, receipt)).toThrow()
    expect(notePlacementCommandSchema.safeParse({ ...unlink, deleteSource: true }).success).toBe(false)
  })
  it("accepts only the exact placement receipt, including explicit default canvas", () => {
    expect(parseNotePlacementResult(command, receipt)).toEqual(receipt)
    for (const field of ["organizationId", "noteId", "placementId", "operationId", "canvasId"])
      expect(() => parseNotePlacementResult(command, { ...receipt, [field]: "55555555-5555-4555-8555-555555555555" })).toThrow()
    expect(() => parseNotePlacementResult(command, { ...receipt, body: {} })).toThrow()
  })
  it("reads current source revision separately from historical placement receipts", () => {
    const read = { ...address, action: "read_note_placement" as const }
    const value = { ...address, revision: 2, layout: command.layout, sourceRevision: "b".repeat(64) }
    expect(parseNotePlacementResult(read, value)).toEqual(value)
    expect(() => parseNotePlacementResult(read, receipt)).toThrow()
    expect(notePlacementCommandSchema.safeParse({ ...address, action: "save_note_placement", operationId: command.operationId,
      expectedPlacementRevision: -1, layout: command.layout }).success).toBe(false)
  })
})
describe("note placement server boundary", () => {
  it("binds the verified actor and confirms the exact receipt without retry", async () => {
    expect(await runNotePlacement(address.organizationId, command)).toEqual(receipt)
    expect(mocks.admin).toHaveBeenCalledWith({ actorId: address.organizationId, requestTimeoutMs: 10_000 })
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("organization_note_placement_command", { p_actor_id: address.organizationId, p_command: command })
  })
  it("rejects malformed requests before service access", async () => {
    await expect(runNotePlacement("", command)).rejects.toMatchObject({ code: "scope" })
    await expect(runNotePlacement(address.organizationId, { ...command, placementId: command.noteId })).rejects.toMatchObject({ code: "invalid" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("preserves unknown write identity on a wrong receipt or transport failure", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ...receipt, noteId: command.placementId }, error: null })
    await expect(runNotePlacement(address.organizationId, command)).rejects.toMatchObject({ code: "unavailable", retryable: true })
    mocks.rpc.mockRejectedValueOnce(new Error("lost response"))
    await expect(runNotePlacement(address.organizationId, command)).rejects.toMatchObject({ code: "unavailable", retryable: true })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })
  it.each([["42501", "scope"], ["40001", "conflict"], ["23505", "conflict"], ["22023", "invalid"]])("maps %s without exposing database details", async (sqlCode, code) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: sqlCode, message: "private detail" } })
    await expect(runNotePlacement(address.organizationId, command)).rejects.toMatchObject({ code, retryable: false })
  })
})
describe("legacy mutation disclosure on a native-note canvas", () => {
  it.each([false, true])("refreshes canonical note authority after persistence (projection failure=%s)", async (fail) => {
    const privateNote = { id: address.placementId, type: "activity", title: "Revoked note title", data: { widget: {
      kind: "notes", source: { schemaVersion: 1, kind: "organization_note", organizationId: address.organizationId, noteId: address.noteId }, sourceRevision: "a".repeat(64),
    } } }
    const stale = { particles: [privateNote], connections: [], workspaceId: address.organizationId }
    const visible = { ...stale, particles: [] }
    mocks.actor.mockResolvedValue({ user: { id: address.organizationId }, activeOrg: { orgId: address.organizationId, role: "owner" }, supabase: {} })
    mocks.prepare.mockResolvedValue({ ok: true, value: () => ({ graph: stale, inverse: [], replayed: false }) })
    mocks.persist.mockImplementation(async ({ updateParticleGraph }: { updateParticleGraph: (graph: unknown) => Promise<unknown> }) => {
      await updateParticleGraph(stale)
      return { ok: true, boardState: { particleGraph: stale } }
    })
    mocks.projection.mockResolvedValue(fail ? { data: null, error: { code: "42501" } } : { data: { state: { particleGraph: visible } }, error: null })
    mocks.audience.mockImplementation(async graph => graph)
    const result = await writeWorkspaceParticleBatch({ kind: "controlled legacy edit" })
    expect(mocks.projection).toHaveBeenCalledExactlyOnceWith({}, address.organizationId, address.organizationId)
    if (fail) expect(result).toMatchObject({ ok: false, code: "unavailable" })
    else expect(result).toMatchObject({ ok: true, value: { graph: visible } })
    expect(JSON.stringify(result)).not.toContain("Revoked note title")
    expect(JSON.stringify(result)).not.toContain(address.noteId)
  })
})
