import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { noteSourceCommandSchema, parseNoteSourceResult, parseNoteCreateRecovery } from "@/features/workspace-particles/lib/note-source"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), admin: vi.fn(), user: vi.fn(), board: vi.fn(), modules: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: mocks.admin }))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: mocks.user } }) }))
vi.mock("@/lib/supabase/route", () => ({ createSupabaseRouteHandlerClient: () => ({ auth: { getUser: mocks.user } }) }))
vi.mock("@/lib/modules/notes-index", () => ({ listUserModuleNotesIndex: mocks.modules }))
vi.mock("@/features/workspace-particles/server/note-documents", () => ({ readWorkspaceNoteDocuments: mocks.board }))
import { listNoteSources, runNoteSource } from "@/features/workspace-particles/server/note-source-service"
import { executeNoteSourceAction } from "@/features/workspace-particles/note-source-actions"
import { handleNotesGet } from "@/features/workspace-particles/server/note-route"

const id = (n: number) => `e0200000-0000-4000-8000-${String(n).padStart(12, "0")}`
const org = id(1), actor = id(4), noteId = id(20), operationId = id(100)
const revision = "a".repeat(64), updatedAt = "2026-11-15T12:00:00.000Z"
const command = { action: "create" as const, organizationId: org, operationId, body: { content: "Saved" } }
const source = { organizationId: org, noteId, body: { content: "Saved" }, revision, updatedAt, canEdit: true }
const result = { source, receipt: { organizationId: org, noteId, operationId, revision }, replayed: false }
const entry = (n: number) => ({ organizationId: org, noteId: id(n), title: `Note ${n}`, summary: "", revision, updatedAt, canEdit: true })
const resolvers = {
  resolveActiveOrganization: vi.fn(async () => ({ orgId: org, role: "staff" as const })),
  resolveOrganizationDocumentAccess: vi.fn(),
} as unknown as Parameters<typeof handleNotesGet>[1]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.admin.mockReturnValue({ rpc: mocks.rpc })
  mocks.user.mockResolvedValue({ data: { user: { id: actor } }, error: null })
  mocks.board.mockResolvedValue([]); mocks.modules.mockResolvedValue([])
  mocks.rpc.mockResolvedValue({ data: result, error: null })
  vi.mocked(resolvers.resolveActiveOrganization).mockResolvedValue({ orgId: org, role: "staff" } as Awaited<ReturnType<typeof resolvers.resolveActiveOrganization>>)
})

describe("independent note source service (controlled transport; native roles separately)", () => {
  it("accepts no-canvas creation and rejects caller-selected source identity or embedded actor", () => {
    expect(noteSourceCommandSchema.parse(command)).toEqual(command)
    for (const extra of [{ noteId }, { actorId: actor }, { canvasId: id(3) }, { body: null }])
      expect(noteSourceCommandSchema.safeParse({ ...command, ...extra }).success).toBe(false)
  })
  it("binds all returned identities and the receipt revision", () => {
    expect(parseNoteSourceResult(command, result)).toEqual(result)
    for (const receipt of [{ ...result.receipt, operationId: id(999) }, { ...result.receipt, revision: "b".repeat(64) }, { ...result.receipt, noteId: id(22) }])
      expect(() => parseNoteSourceResult(command, { ...result, receipt })).toThrow()
    expect(() => parseNoteSourceResult({ action: "read", organizationId: org, noteId: id(22) }, source)).toThrow()
    expect(() => parseNoteSourceResult(command, { ...result, replayed: true, receipt: { ...result.receipt, revision: "b".repeat(64) } })).toThrow()
  })
  it("lists history without bodies and reads only the requested canonical version", async () => {
    const address = { organizationId: org, noteId }
    const list = { action: "versions" as const, ...address }
    const version = { action: "version" as const, ...address, revision }
    const page = { ...address, next: null, versions: [{ version: 2, revision, updatedAt }] }
    const value = { ...address, revision, body: { content: "Earlier", html: "<p>Earlier</p>" } }
    mocks.rpc.mockResolvedValueOnce({ data: page, error: null }).mockResolvedValueOnce({ data: value, error: null })
    expect(await executeNoteSourceAction(list, actor)).toEqual({ ok: true, value: page })
    expect(await executeNoteSourceAction(version, actor)).toEqual({ ok: true, value })
    expect(mocks.rpc).toHaveBeenCalledWith("read_organization_note_history", { p_actor_id: actor, p_command: version })
    for (const invalid of [{ ...value, revision: "b".repeat(64) }, { ...value, noteId: id(90) },
      { ...value, body: { content: "Earlier", html: "<script>Earlier</script>" } }]) {
      mocks.rpc.mockResolvedValueOnce({ data: invalid, error: null })
      expect(await executeNoteSourceAction(version, actor)).toMatchObject({ ok: false, code: "unavailable" })
    }
    mocks.rpc.mockResolvedValueOnce({ data: { ...page, next: 2 }, error: null })
    expect(await executeNoteSourceAction(list, actor)).toMatchObject({ ok: false, code: "unavailable" })
  })
  it("returns only validated create-conflict recovery, then reads the current source separately", async () => {
    const recovery = { kind: "created_note", organizationId: org, noteId, operationId, originalRevision: revision }
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "40001", details: JSON.stringify(recovery) } })
      .mockResolvedValueOnce({ data: { ...source, revision: "b".repeat(64), body: { content: "Later saved body" } }, error: null })
    const response = await executeNoteSourceAction(command)
    expect(response).toMatchObject({ ok: false, code: "conflict", retryable: false, recovery })
    expect(response).not.toHaveProperty("value")
    expect(parseNoteCreateRecovery(command, recovery)).toEqual(recovery)
    const read = await executeNoteSourceAction({ action: "read", organizationId: org, noteId })
    expect(read).toMatchObject({ ok: true, value: { body: { content: "Later saved body" }, revision: "b".repeat(64) } })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })
  it("rejects unbound recovery details and never passes raw database details through", async () => {
    const recovery = { kind: "created_note", organizationId: org, noteId, operationId, originalRevision: revision }
    for (const value of [{ ...recovery, organizationId: id(2) }, { ...recovery, operationId: id(101) }, { ...recovery, body: "injected" }, "raw internal detail"]) {
      expect(() => parseNoteCreateRecovery(command, value)).toThrow()
      mocks.rpc.mockResolvedValue({ data: null, error: { code: "40001", details: typeof value === "string" ? value : JSON.stringify(value) } })
      expect(await executeNoteSourceAction(command)).toEqual({ ok: false, code: "conflict", retryable: false, error: "This note changed. Review the saved note before trying again." })
    }
    const save = { action: "save" as const, organizationId: org, noteId, operationId, expectedRevision: revision, body: { content: "Saved" } }
    expect(() => parseNoteCreateRecovery(save, recovery)).toThrow()
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "40001", details: JSON.stringify(recovery) } })
    expect(await executeNoteSourceAction(save)).not.toHaveProperty("recovery")
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", details: JSON.stringify(recovery) } })
    expect(await executeNoteSourceAction(command)).toMatchObject({ ok: false, code: "scope" })
    expect(await executeNoteSourceAction(command)).not.toHaveProperty("recovery")
  })
  it("sanitizes before the writer and preserves canonical rich content", async () => {
    const body = { content: "ignored", html: '<p><strong>Saved</strong><script>bad()</script></p>' }
    const canonical = { content: "Saved", html: "<p><strong>Saved</strong></p>" }
    mocks.rpc.mockResolvedValue({ data: { ...result, source: { ...source, body: canonical } }, error: null })
    const response = await runNoteSource(actor, { ...command, body })
    expect(response.source.body).toEqual(canonical)
    expect(mocks.admin).toHaveBeenCalledWith({ actorId: actor, requestTimeoutMs: 10_000 })
    expect(mocks.rpc).toHaveBeenCalledWith("organization_note_source_command", { p_actor_id: actor, p_command: { ...command, body: canonical } })
  })
  it("rejects oversized input before any RPC", async () => {
    await expect(runNoteSource(actor, { ...command, body: { content: "x".repeat(20_001) } })).rejects.toMatchObject({ code: "invalid", retryable: false })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("never acknowledges a malformed or unsanitized stored response", async () => {
    mocks.rpc.mockResolvedValue({ data: { ...result, source: { ...source, body: { content: "Saved", html: "<script>bad()</script>" } } }, error: null })
    await expect(runNoteSource(actor, command)).rejects.toMatchObject({ code: "unavailable", retryable: true })
  })
  it.each([["42501", "scope", false], ["40001", "conflict", false], ["23505", "conflict", false], ["22023", "invalid", false], ["PGRST000", "unavailable", true]])("maps %s without treating unknown writes as denial", async (code, expected, retryable) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code } })
    expect(await executeNoteSourceAction(command)).toMatchObject({ ok: false, code: expected, retryable })
  })
  it("derives actor from session and rejects absent actor without RPC", async () => {
    expect(await executeNoteSourceAction(command, id(5))).toMatchObject({ ok: false, code: "scope", retryable: false })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(await executeNoteSourceAction(command, actor)).toMatchObject({ ok: true })
    expect(mocks.rpc.mock.calls[0][1].p_actor_id).toBe(actor)
    mocks.rpc.mockClear(); mocks.user.mockResolvedValue({ data: { user: null }, error: null })
    expect(await executeNoteSourceAction(command)).toMatchObject({ ok: false, code: "scope", retryable: false })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("session transport errors remain unavailable, not revoked access", async () => {
    mocks.user.mockResolvedValue({ data: { user: null }, error: new Error("offline") })
    expect(await executeNoteSourceAction(command)).toMatchObject({ ok: false, code: "unavailable" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("follows source page 2 before mixed sorting/pagination with no dropped notes", async () => {
    const entries = Array.from({ length: 56 }, (_, n) => entry(200 + n))
    mocks.rpc.mockImplementation(async (_name, { p_command: c }) => ({ data: c.after ? { notes: entries.slice(50), next: null } : { notes: entries.slice(0, 50), next: id(249) }, error: null }))
    mocks.board.mockResolvedValue([{ id: "workspace-note:old", title: "Legacy", summary: "", updatedAt, source: { kind: "workspace_note", id: id(99) } }])
    const response = await handleNotesGet(new NextRequest(`http://localhost/api/account/workspace-notes?organizationId=${org}&limit=50`), resolvers)
    const first = await response.json()
    expect(response.status).toBe(200); expect(first.notes).toHaveLength(50)
    const next = await handleNotesGet(new NextRequest(`http://localhost/api/account/workspace-notes?organizationId=${org}&limit=50&cursor=${encodeURIComponent(first.nextCursor)}`), resolvers)
    const second = await next.json()
    expect(second.notes).toHaveLength(7); expect(second.nextCursor).toBeNull()
    expect(new Set([...first.notes, ...second.notes].map(n => n.id)).size).toBe(57)
    expect(first.notes[0].source).toEqual({ kind: "organization_note", organizationId: org, noteId: id(200) })
  })
  it("rejects incomplete or non-progressing source cursors", async () => {
    mocks.rpc.mockResolvedValue({ data: { notes: [entry(200)], next: id(200) }, error: null })
    await expect(listNoteSources(actor, org)).rejects.toMatchObject({ code: "unavailable" })
  })
  it("does not replace a failed later source page with a partial directory", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { notes: Array.from({ length: 50 }, (_, n) => entry(200+n)), next: id(249) }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST000" } })
    const response = await handleNotesGet(new NextRequest("http://localhost/api/account/workspace-notes"), resolvers)
    expect(response.status).toBe(503); expect(await response.json()).not.toHaveProperty("notes")
  })
  it("keeps legacy scoped access only on definitive new-source denial", async () => {
    const legacy = { id: "workspace-note:old", title: "Legacy", summary: "", updatedAt, source: { kind: "workspace_note", id: id(99) } }
    mocks.board.mockResolvedValue([legacy]); mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } })
    vi.mocked(resolvers.resolveActiveOrganization).mockResolvedValue({ orgId: org, role: "admin", supportAccess: true } as Awaited<ReturnType<typeof resolvers.resolveActiveOrganization>>)
    const response = await handleNotesGet(new NextRequest("http://localhost/api/account/workspace-notes"), resolvers)
    expect(response.status).toBe(200); expect((await response.json()).notes).toEqual([legacy])
  })
  it("does not turn ordinary revoked source access into a successful partial library", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } })
    const response = await handleNotesGet(new NextRequest("http://localhost/api/account/workspace-notes"), resolvers)
    expect(response.status).toBe(403); expect(await response.json()).not.toHaveProperty("notes")
  })
})
