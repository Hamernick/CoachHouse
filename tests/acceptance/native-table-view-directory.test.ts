import { beforeEach, describe, expect, it, vi } from "vitest"
import { dataViewCommandSchema, nativeTableViewDirectorySchema } from "@/features/workspace-data-views/lib/schema"
import { runDataViewCommand } from "@/features/workspace-data-views/server/actions"

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), reply: vi.fn(), sheets: vi.fn(), responses: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }) }))
vi.mock("@/features/workspace-data-views/server/sheet-source", () => ({ runSheetDataView: mocks.sheets }))
vi.mock("@/features/workspace-data-views/server/response-source", () => ({ runResponseDataView: mocks.responses }))

const id = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, "0")}`
const view = (value: number) => ({ viewId: id(value), tableId: id(300), name: "Saved view", tableName: "Shared table", viewRevision: 2, source: "table" as const })
const page = () => ({ organizationId: id(1), actorId: id(2), views: [view(10)], nextCursor: null as string | null })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.user.mockResolvedValue({ data: { user: { id: id(2) } }, error: null })
  mocks.rpc.mockReturnValue({ abortSignal: mocks.reply })
  mocks.reply.mockResolvedValue({ data: page(), error: null })
})

describe("native saved-view directory contract", () => {
  it("accepts an organization-scoped directory without a canvas or invented view ID", () => {
    expect(dataViewCommandSchema.parse({ action: "native_table_views", organizationId: id(1) }))
      .toEqual({ action: "native_table_views", organizationId: id(1), cursor: null })
    expect(dataViewCommandSchema.parse({ action: "native_table_views", organizationId: id(1), cursor: id(50) }).action).toBe("native_table_views")
  })
  it("rejects caller authority, alternate sources and malformed pagination", () => {
    expect(dataViewCommandSchema.safeParse({ action: "native_table_views", organizationId: id(1), canvasId: id(4) }).success).toBe(true)
    for (const extra of [{ actorId: id(2) }, { role: "admin" }, { viewId: id(3) }, { canvasId: "unknown" }, { source: "sheets" }, { cursor: "private-token" }, { limit: 500 }]) {
      expect(dataViewCommandSchema.safeParse({ action: "native_table_views", organizationId: id(1), ...extra }).success).toBe(false)
    }
  })
  it("keeps saved view and table identities distinct and permits several views of one source", () => {
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views: [view(10), view(11)] }).views).toHaveLength(2)
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views: [] }).nextCursor).toBeNull()
  })
  it("rejects duplicate, unsorted, foreign-source or content-bearing entries", () => {
    for (const views of [[view(10), view(10)], [view(11), view(10)], [{ ...view(10), source: "responses" }], [{ ...view(10), rows: [] }], [{ ...view(10), viewRevision: 0 }]]) {
      expect(nativeTableViewDirectorySchema.safeParse({ ...page(), views }).success).toBe(false)
    }
  })
  it("requires bounded pages and a last-entry cursor only when a next page exists", () => {
    const views = Array.from({ length: 50 }, (_, index) => view(index + 10))
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views, nextCursor: id(59) }).nextCursor).toBe(id(59))
    for (const bad of [{ views: [...views, view(60)], nextCursor: null }, { views, nextCursor: id(58) }, { views: [view(10)], nextCursor: id(10) }]) {
      expect(nativeTableViewDirectorySchema.safeParse({ ...page(), ...bad }).success).toBe(false)
    }
  })
})

describe("authenticated native directory service", () => {
  const command = { action: "native_table_views", organizationId: id(1) }
  it("reads current native metadata through the authenticated gate without creating a view", async () => {
    expect(await runDataViewCommand(command)).toEqual({ ok: true, data: page() })
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("list_native_table_views", { p_org: id(1), p_after: null })
    expect(mocks.reply.mock.calls[0][0]).toBeInstanceOf(AbortSignal)
    expect(mocks.sheets).not.toHaveBeenCalled(); expect(mocks.responses).not.toHaveBeenCalled()
  })
  it("rejects untrusted authority before auth or database access", async () => {
    expect(await runDataViewCommand({ ...command, actorId: id(2) })).toMatchObject({ ok: false, code: "invalid" })
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it.each([{ data: { user: null }, error: null }, { data: { user: { id: id(2) } }, error: { message: "private" } }])("requires a verified session", async auth => {
    mocks.user.mockResolvedValue(auth)
    expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: "denied" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it.each(["organization", "actor", "duplicates", "rows", "source", "cursor"])("withholds an unverified %s reply", async kind => {
    const data = page()
    if (kind === "organization") data.organizationId = id(3)
    if (kind === "actor") data.actorId = id(3)
    if (kind === "duplicates") data.views.push(view(10))
    if (kind === "rows") Object.assign(data.views[0], { rows: [{ private: "not directory metadata" }] })
    if (kind === "source") Object.assign(data.views[0], { source: "sheets" })
    if (kind === "cursor") data.nextCursor = id(10)
    mocks.reply.mockResolvedValue({ data, error: null })
    expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: "unavailable" })
  })
  it("forwards continuation once and rejects repeated or backwards pages", async () => {
    const request = { ...command, cursor: id(9) }
    expect(await runDataViewCommand(request)).toMatchObject({ ok: true })
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("list_native_table_views", { p_org: id(1), p_after: id(9) })
    expect(await runDataViewCommand({ ...command, cursor: id(10) })).toMatchObject({ ok: false, code: "unavailable" })
  })
  it.each([["42501", "denied"], ["40001", "conflict"], ["55P03", "conflict"], ["other", "unavailable"]])("fails closed on %s without alternate readers or internal retry", async (code, expected) => {
    mocks.reply.mockResolvedValue({ data: page(), error: { code, message: "private source details" } })
    expect(await runDataViewCommand(command)).toMatchObject({ ok: false, code: expected })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.sheets).not.toHaveBeenCalled(); expect(mocks.responses).not.toHaveBeenCalled()
  })
  it("preserves transport uncertainty without retrying or returning stale metadata", async () => {
    mocks.reply.mockRejectedValue(new Error("private connection details"))
    const result = await runDataViewCommand(command)
    expect(result).toMatchObject({ ok: false, code: "unavailable" })
    expect(JSON.stringify(result)).not.toContain("private connection")
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
  it("leaves selected-view reads on the canonical reader", async () => {
    const read = { action: "read", organizationId: id(1), viewId: id(10), page: 0 }
    await runDataViewCommand(read)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("workspace_data_view_command", { p_command: read })
  })
})
