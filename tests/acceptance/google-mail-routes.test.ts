import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GoogleMailError } from "@/features/google-mail/types"

const mocks = vi.hoisted(() => ({ user: vi.fn(), org: vi.fn(), client: vi.fn(), store: vi.fn(), start: vi.fn(), complete: vi.fn(), summary: vi.fn(), search: vi.fn(), read: vi.fn(), save: vi.fn(), approve: vi.fn(), send: vi.fn(), recover: vi.fn(), reopen: vi.fn(), publicRecord: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/route", () => ({ createSupabaseRouteHandlerClient: mocks.client }))
vi.mock("@/lib/organization/active-org", () => ({ resolveActiveOrganization: mocks.org }))
vi.mock("@/features/google-mail/server/store", () => ({ mailStore: mocks.store }))
vi.mock("@/features/google-mail/server/oauth", () => ({ startMailConnection: mocks.start, completeMailConnection: mocks.complete }))
vi.mock("@/features/google-mail/server/service", () => ({ mailSummary: mocks.summary, searchMail: mocks.search, readMail: mocks.read, saveMailDraft: mocks.save, approveMail: mocks.approve, sendMail: mocks.send, recoverMail: mocks.recover, reopenMail: mocks.reopen, publicMailRecord: mocks.publicRecord }))
import { mailHandler, mailCallback } from "@/features/google-mail/server/actions"

const origin = "http://localhost:3153"
const actorId = "10000000-0000-4000-8000-000000000001", orgId = "20000000-0000-4000-8000-000000000001", recordId = "30000000-0000-4000-8000-000000000001"
const otherOrg = "20000000-0000-4000-8000-000000000002"
const actor = { actorId, orgId }, digest = "a".repeat(64)
const record = { id: recordId, raw: "private-raw", digest, draft: { subject: "reviewed" } }
function request(operation: string, options: { method?: string; body?: unknown; origin?: string | null; query?: Record<string, string>; rawBody?: string; headers?: Record<string, string> } = {}) {
  const method = options.method ?? "POST", headers: Record<string, string> = { "content-type": "application/json", ...(options.origin === null ? {} : { origin: options.origin ?? origin }), ...options.headers }
  const url = new URL(`${origin}/api/integrations/google-mail/${operation}`)
  for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value)
  return new NextRequest(url, { method, headers, ...(method === "GET" || method === "HEAD" ? {} : { body: options.rawBody ?? JSON.stringify(options.body ?? { organizationId: orgId }) }) })
}
async function status(operation: string, options: Parameters<typeof request>[1], expected: number) {
  const result = await mailHandler(request(operation, options), operation)
  expect(result.status).toBe(expected)
  expect(result.headers.get("cache-control")).toBe("no-store")
  return result
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user.mockResolvedValue({ data: { user: { id: actorId } }, error: null })
  mocks.client.mockReturnValue({ auth: { getUser: mocks.user } })
  mocks.org.mockResolvedValue({ orgId, supportAccess: false })
  mocks.start.mockResolvedValue("https://accounts.google.com/authorized")
  mocks.summary.mockResolvedValue({ configured: true, connected: true, records: [] })
  mocks.search.mockResolvedValue({ messages: [] }); mocks.read.mockResolvedValue({ message: { id: "a1" } })
  for (const fn of [mocks.save, mocks.approve, mocks.send, mocks.recover, mocks.reopen]) fn.mockResolvedValue(record)
  mocks.publicRecord.mockReturnValue({ id: recordId, digest, draft: record.draft })
  mocks.complete.mockResolvedValue(undefined); mocks.store.mockResolvedValue(null)
})
afterEach(() => vi.unstubAllGlobals())

describe("Gmail authenticated route boundary", () => {
  it.each(["constructor", "toString", "__proto__", "unknown", "send-now"])("rejects unregistered operation %s before authentication or effects", async operation => {
    const result = await status(operation, {}, 405)
    expect(await result.json()).toEqual({ code: "method_not_allowed" })
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled()
  })

  it.each([["send", "GET"], ["approve", "GET"], ["summary", "POST"], ["search", "DELETE"]])("requires the exact method for %s", async (operation, method) => {
    await status(operation, { method }, 405)
    expect(mocks.user).not.toHaveBeenCalled()
  })

  it.each(["https://evil.test", null, "null", "http://localhost:3154"])("rejects mutation origin %s before authentication", async mutationOrigin => {
    await status("send", { origin: mutationOrigin, body: { organizationId: orgId, id: recordId, revision: 1, digest } }, 403)
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated reads without organization lookup", async () => {
    mocks.user.mockResolvedValue({ data: { user: null }, error: null })
    await status("summary", { method: "GET" }, 401)
    expect(mocks.org).not.toHaveBeenCalled(); expect(mocks.summary).not.toHaveBeenCalled()
  })

  it("rejects a failed session even when user data accompanies the error", async () => {
    mocks.user.mockResolvedValue({ data: { user: { id: actorId } }, error: { message: "private-auth" } })
    const result = await status("summary", { method: "GET" }, 401)
    expect(await result.text()).not.toContain("private-auth")
  })

  it("denies temporary support access to private Gmail", async () => {
    mocks.org.mockResolvedValue({ orgId, supportAccess: true })
    await status("summary", { method: "GET" }, 403)
    expect(mocks.summary).not.toHaveBeenCalled()
  })

  it.each(["search", "read", "get"])("requires current workspace binding for %s", async operation => {
    await status(operation, { method: "GET", query: { organizationId: otherOrg, id: recordId } }, 409)
    await status(operation, { method: "GET", query: { id: recordId } }, 409)
    expect(mocks.search).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.reopen).not.toHaveBeenCalled()
  })

  it("derives actor from authenticated context and rejects a mismatched write workspace", async () => {
    await status("approve", { body: { organizationId: otherOrg, id: recordId, revision: 1 } }, 409)
    expect(mocks.approve).not.toHaveBeenCalled()
  })

  it("passes only the exact reviewed revision and digest to send", async () => {
    const req = request("send", { body: { organizationId: orgId, id: recordId, revision: 3, digest } })
    const result = await mailHandler(req, "send")
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledWith(actor, recordId, 3, digest, req.signal)
    expect(mocks.publicRecord).toHaveBeenCalledWith(record)
    expect(await result.json()).toEqual({ record: { id: recordId, digest, draft: record.draft } })
  })

  it.each([{ actorId: "attacker" }, { raw: "replacement-mime" }, { draft: { to: ["attacker@example.test"] } }, { providerMessageId: "fake" }])("rejects send payload additions instead of forwarding them", async addition => {
    await status("send", { body: { organizationId: orgId, id: recordId, revision: 1, digest, ...addition } }, 422)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it("approval cannot accept a client-composed raw payload or chosen digest", async () => {
    await status("approve", { body: { organizationId: orgId, id: recordId, revision: 1, raw: "forged", digest } }, 422)
    expect(mocks.approve).not.toHaveBeenCalled()
    await status("approve", { body: { organizationId: orgId, id: recordId, revision: 1 } }, 200)
    expect(mocks.approve).toHaveBeenCalledExactlyOnceWith(actor, recordId, 1)
  })

  it.each([0, -1, 1.5, "1"])("rejects invalid revision %s", async revision => {
    await status("send", { body: { organizationId: orgId, id: recordId, revision, digest } }, 422)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it("keeps create and edit bound to server actor with explicit draft revision", async () => {
    const draft = { to: ["reader@example.test"], subject: "message" }
    await status("create", { body: { organizationId: orgId, id: recordId, draft } }, 200)
    expect(mocks.save).toHaveBeenNthCalledWith(1, actor, recordId, draft)
    await status("edit", { body: { organizationId: orgId, id: recordId, revision: 5, draft } }, 200)
    expect(mocks.save).toHaveBeenNthCalledWith(2, actor, recordId, draft, 5)
  })

  it("routes receipt checks to read-only recovery, never sending", async () => {
    await status("recover", { body: { organizationId: orgId, id: recordId } }, 200)
    expect(mocks.recover).toHaveBeenCalledWith(actor, recordId, expect.any(AbortSignal))
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it("preserves search pagination and cancellation under current actor", async () => {
    await status("search", { method: "GET", query: { organizationId: orgId, query: "from:reader@example.test", pageToken: "next" } }, 200)
    expect(mocks.search).toHaveBeenCalledWith(actor, "from:reader@example.test", "next", expect.any(AbortSignal))
  })

  it("rejects malformed JSON and malformed saved-record UUID cleanly", async () => {
    await status("approve", { rawBody: "{broken" }, 422)
    await status("get", { method: "GET", query: { organizationId: orgId, id: "not-a-uuid" } }, 422)
    expect(mocks.approve).not.toHaveBeenCalled(); expect(mocks.reopen).not.toHaveBeenCalled()
  })

  it("rejects declared oversized payload before service dispatch", async () => {
    await status("connect", { headers: { "content-length": String(12 * 1024 * 1024 + 1) } }, 413)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it("bounds streamed payload bytes without trusting content length", async () => {
    await status("connect", { rawBody: " ".repeat(12 * 1024 * 1024 + 1) }, 413)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it("redacts unexpected errors and returns known safe errors", async () => {
    mocks.send.mockRejectedValueOnce(new Error("private-token-secret"))
    const result = await status("send", { body: { organizationId: orgId, id: recordId, revision: 1, digest } }, 503)
    expect(await result.json()).toEqual({ code: "unavailable" })
    mocks.send.mockRejectedValueOnce(new GoogleMailError("send_unknown", 409))
    const unknown = await status("send", { body: { organizationId: orgId, id: recordId, revision: 1, digest } }, 409)
    expect(await unknown.json()).toEqual({ code: "send_unknown" })
  })

  it("disconnects only the authenticated actor's connection", async () => {
    await status("disconnect", {}, 200)
    expect(mocks.store).toHaveBeenCalledExactlyOnceWith(actor, { op: "disconnect" })
  })

  it("binds callback completion to authenticated actor and redirects only locally", async () => {
    const result = await mailCallback(request("callback", { method: "GET", query: { state: "state", code: "code", redirect: "https://evil.test" } }))
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith(actor, "state", "code")
    expect(result.status).toBe(307)
    expect(result.headers.get("location")).toBe(origin + "/workspace?drawer=tools")
    expect(result.headers.get("cache-control")).toBe("no-store")
  })

  it("does not exchange an OAuth denial callback", async () => {
    const result = await mailCallback(request("callback", { method: "GET", query: { error: "private-provider-message" } }))
    expect(result.status).toBe(403)
    expect(await result.json()).toEqual({ code: "authorization_denied" })
    expect(mocks.complete).not.toHaveBeenCalled()
  })
})
