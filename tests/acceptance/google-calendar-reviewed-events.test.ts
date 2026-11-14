import { beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { CalendarError } from "@/features/google-calendar/types"
import type { CalendarReviewedAction, CalendarReviewedPayload, CalendarActionResult } from "@/features/google-calendar/reviewed-types"
import { cancelCalendarAction, executeCalendarAction, prepareCalendarAction, readCalendarActions, reconcileCalendarAction } from "@/features/google-calendar/server/reviewed-events"
import { NextRequest } from "next/server"
import { calendarActionCollection, calendarActionItem } from "@/features/google-calendar/server/reviewed-route"
import { calendarPayloadHash, parseCalendarReview } from "@/features/google-calendar/server/reviewed-contract"

const mock = vi.hoisted(() => ({ row: vi.fn(), token: vi.fn(), request: vi.fn(), store: vi.fn(), rpc: vi.fn(), auth: vi.fn(), organization: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mock.rpc }) }))
vi.mock("@/lib/supabase/route", () => ({ createSupabaseRouteHandlerClient: () => ({ auth: { getUser: mock.auth } }) }))
vi.mock("@/lib/organization/active-org", () => ({ resolveActiveOrganization: mock.organization }))
vi.mock("@/features/google-calendar/server/config", () => ({ calendarConfig: () => ({}) }))
vi.mock("@/features/google-calendar/server/store", () => ({ getConnection: mock.row, stateOf: (row: { state: unknown }) => row.state }))
vi.mock("@/features/google-calendar/server/oauth", () => ({ accessToken: mock.token }))
vi.mock("@/features/google-calendar/server/google-api", () => ({ calendarRequest: mock.request }))
vi.mock("@/features/google-calendar/server/reviewed-store", () => ({ calendarActionStore: mock.store }))
const operationId = "11111111-1111-4111-8111-111111111111"
const orgId = "22222222-2222-4222-8222-222222222222"
const userId = "33333333-3333-4333-8333-333333333333"
const calendarId = "personal@example.test"
const createInput = () => ({ kind: "create", calendarId, scope: "event", patch: { summary: "Reviewed meeting", start: { dateTime: "2026-11-15T09:00:00-05:00", timeZone: "America/New_York" }, end: { dateTime: "2026-11-15T10:00:00-05:00", timeZone: "America/New_York" }, attendees: [{ email: "guest@example.test" }] } })
const providerEvent = () => ({
  id: "existing", etag: '"etag1"', iCalUID: "uid", status: "confirmed", eventType: "default", summary: "Existing event",
  start: { dateTime: "2026-11-15T09:00:00-05:00", timeZone: "America/New_York" }, end: { dateTime: "2026-11-15T10:00:00-05:00", timeZone: "America/New_York" },
  attendees: [{ email: "guest@example.test", responseStatus: "accepted", resource: false }],
  recurrence: ["RRULE:FREQ=WEEKLY;COUNT=8"],
  extendedProperties: { private: { preserved: "private-value" }, shared: { unchanged: "shared-value" } },
  conferenceData: { entryPoints: [{ uri: "https://meet.google.com/example" }] }, reminders: { useDefault: false },
  htmlLink: "https://calendar.google.com/calendar/event?eid=existing",
})
let actions: Map<string, CalendarReviewedAction>
let remote: ReturnType<typeof providerEvent> | null
let row: { enabled: boolean; status: string; refresh_secret: object | null; google_subject: string; revision: string; granted_scopes: string[]; state: { selected: { id: string }[] } }
let authorize: Mock<() => Promise<void>>
const context = () => ({ userId, orgId, authorize })
const updateInput = () => ({ kind: "update", calendarId, eventId: "existing", expectedEtag: '"etag1"', scope: "series", patch: { summary: "Reviewed change" } })
const mutations = () => mock.request.mock.calls.filter((call) => ["POST", "PATCH"].includes(call[2]?.method))
beforeEach(() => {
  vi.resetAllMocks(); actions = new Map(); remote = providerEvent(); authorize = vi.fn(async () => {})
  row = { enabled: true, status: "connected", refresh_secret: {}, google_subject: "subject", revision: "revision", granted_scopes: ["https://www.googleapis.com/auth/calendar.events"], state: { selected: [{ id: calendarId }] } }
  mock.auth.mockResolvedValue({ data: { user: { id: userId } }, error: null }); mock.organization.mockResolvedValue({ orgId, supportAccess: false })
  mock.row.mockImplementation(async () => structuredClone(row)); mock.token.mockResolvedValue("token")
  mock.store.mockImplementation(async (_actor: string, _org: string, id: string, command: string, options: { payload?: CalendarReviewedPayload; hash?: string; result?: CalendarActionResult } = {}) => {
    if (command === "authorize") return { authorized: true }
    const old = actions.get(id)
    if (command === "list") return structuredClone([...actions.values()])
    if (command === "prepare") {
      if (old && old.payloadHash !== options.hash) throw new CalendarError("action_conflict", 409)
      if (!old) actions.set(id, { operationId: id, orgId, payload: structuredClone(options.payload!), payloadHash: options.hash!, state: "reviewed", createdAt: "2026-11-13T12:00:00Z", updatedAt: "2026-11-13T12:00:00Z", result: null })
    } else if (!old) throw new CalendarError("action_unavailable", 404)
    else if (command === "claim") {
      const claimed = old.state === "reviewed"
      if (claimed) old.state = "dispatching"
      return { claimed, action: structuredClone(old) }
    } else if (command === "settle" && ["dispatching", "unknown"].includes(old.state)) {
      old.state = options.result!.state; old.result = options.result!
    } else if (command === "cancel" && old.state === "reviewed") old.state = "canceled"
    return structuredClone(actions.get(id))
  })
  mock.request.mockImplementation(async (_token: string, _path: string, init: RequestInit = {}) => {
    if (init.method === "POST" || init.method === "PATCH") {
      const body = JSON.parse(String(init.body))
      remote = { ...providerEvent(), ...(init.method === "PATCH" ? remote : {}), ...body, etag: '"etag2"' }
      return structuredClone(remote)
    }
    if (_path.includes("fields=accessRole")) return { accessRole: "owner" }
    if (!remote) throw new CalendarError("google_404", 404)
    return structuredClone(remote)
  })
})

describe("reviewed Calendar effects", () => {
  it("prepares without dispatch, binds review, and confirms only after independent exact GET", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    expect(action.state).toBe("reviewed"); expect(mock.request).not.toHaveBeenCalled()
    const result = await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(result.state).toBe("confirmed")
    expect(mutations()).toHaveLength(1)
    expect(mock.request.mock.calls[1][1]).toContain(action.payload.eventId)
    expect(JSON.parse(String(mutations()[0][2].body))).toMatchObject({ id: action.payload.eventId, extendedProperties: { private: { coachHouseActionId: operationId, coachHouseActionHash: action.payloadHash } } })
    expect(mutations()[0][1]).toContain("sendUpdates=all")
    expect((await readCalendarActions(context(), operationId) as CalendarReviewedAction).result?.receipt?.eventId).toBe(action.payload.eventId)
  })
  it("allows only one dispatch across concurrent confirmations and later reload retry", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    await Promise.all([executeCalendarAction(context(), operationId, action.payloadHash), executeCalendarAction(context(), operationId, action.payloadHash)])
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
  })
  it("keeps identity and rejects changed payload reuse or mismatched approval", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const same = await prepareCalendarAction(context(), operationId, createInput())
    expect(same.payload.eventId).toBe(action.payload.eventId)
    await expect(prepareCalendarAction(context(), operationId, { ...createInput(), patch: { ...createInput().patch, summary: "Changed" } })).rejects.toMatchObject({ code: "action_conflict" })
    await expect(executeCalendarAction(context(), operationId, "a".repeat(64))).rejects.toMatchObject({ code: "action_conflict" })
    expect(mutations()).toHaveLength(0)
  })
  it("uses narrow conditional PATCH preserving participants, recurrence, reminders, conference and extended properties", async () => {
    const before = structuredClone(remote)
    const action = await prepareCalendarAction(context(), operationId, updateInput())
    expect(action.payload.baseline).toMatchObject({ attendees: [{ email: "guest@example.test", responseStatus: "accepted" }], recurrence: before!.recurrence })
    const result = await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(result.state).toBe("confirmed")
    const call = mutations()[0]
    expect(call[2].headers).toEqual({ "If-Match": '"etag1"' })
    const body = JSON.parse(String(call[2].body))
    expect(Object.keys(body).sort()).toEqual(["extendedProperties", "summary"])
    expect(remote).toMatchObject({ id: before!.id, iCalUID: before!.iCalUID, attendees: before!.attendees, recurrence: before!.recurrence, reminders: before!.reminders, conferenceData: before!.conferenceData, extendedProperties: { private: { preserved: "private-value" }, shared: before!.extendedProperties.shared } })
  })
  it("refuses stale preflight edits before dispatch", async () => {
    const action = await prepareCalendarAction(context(), operationId, updateInput())
    remote!.etag = '"someone-else"'
    await expect(executeCalendarAction(context(), operationId, action.payloadHash)).rejects.toMatchObject({ code: "event_conflict" })
    expect(mutations()).toHaveLength(0)
  })
  it("records provider 412 without replay", async () => {
    const action = await prepareCalendarAction(context(), operationId, updateInput())
    mock.request.mockImplementation(async (_token, _path, init = {}) => { if (init.method === "PATCH") throw new CalendarError("google_412", 412); return structuredClone(remote) })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("rejected")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
  })
  it("reconciles committed-but-lost create reply using GET only", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const normal = mock.request.getMockImplementation()!
    mock.request.mockImplementation(async (...args) => { const result = await normal(...args); if (args[2]?.method === "POST") throw new CalendarError("provider_unavailable", 503); return result })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    expect((await reconcileCalendarAction(context(), operationId, action.payloadHash)).state).toBe("confirmed")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
  })
  it("never treats missing event evidence as permission to create again", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    remote = null
    mock.request.mockImplementation(async (_token, _path, init = {}) => { throw new CalendarError(init.method === "POST" ? "provider_unavailable" : "google_404", 503) })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    expect((await reconcileCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
  })
  it("does not confirm success without matching operation marker and exact readback fields", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockImplementation(async (_token, _path, init = {}) => {
      if (init.method === "POST") return { id: action.payload.eventId }
      return { ...providerEvent(), id: action.payload.eventId, summary: action.payload.patch.summary }
    })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    expect(mutations()).toHaveLength(1)
  })
  it("retains unknown after readback fails even following a successful write response", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockImplementation(async (_token, _path, init = {}) => { if (init.method === "POST") return { id: action.payload.eventId }; throw new CalendarError("google_412", 412) })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
  })
  it("does not dispatch canceled, stale-account or revoked reviews", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    expect((await cancelCalendarAction(context(), operationId, action.payloadHash)).state).toBe("canceled")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    actions.get(operationId)!.state = "reviewed"; row.google_subject = "other"
    await expect(executeCalendarAction(context(), operationId, action.payloadHash)).rejects.toMatchObject({ code: "connection_changed" })
    row.google_subject = "subject"; row.enabled = false
    await expect(executeCalendarAction(context(), operationId, action.payloadHash)).rejects.toMatchObject({ code: "reconnect_required" })
    expect(mutations()).toHaveLength(0)
  })
  it("canceling an uncertain effect does not reset its dispatch claim", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockRejectedValue(new CalendarError("provider_unavailable", 503))
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect((await cancelCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
  })
  it("handles pre-dispatch and in-flight cancellation distinctly", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    await expect(executeCalendarAction({ ...context(), signal: AbortSignal.abort() }, operationId, action.payloadHash)).rejects.toMatchObject({ code: "canceled" })
    expect(mutations()).toHaveLength(0)
    const controller = new AbortController()
    const normal = mock.request.getMockImplementation()!
    mock.request.mockImplementation(async (...args) => { const result = await normal(...args); controller.abort(); return result })
    expect((await executeCalendarAction({ ...context(), signal: controller.signal }, operationId, action.payloadHash)).state).toBe("unknown")
    expect(mutations()).toHaveLength(1)
  })
  it("allows reconciliation after harmless sync revision changes but not a changed account", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const normal = mock.request.getMockImplementation()!
    mock.request.mockImplementation(async (...args) => { const result = await normal(...args); if (args[2]?.method === "POST") throw new CalendarError("provider_unavailable", 503); return result })
    await executeCalendarAction(context(), operationId, action.payloadHash)
    row.revision = "background-sync"
    expect((await reconcileCalendarAction(context(), operationId, action.payloadHash)).state).toBe("confirmed")
    actions.get(operationId)!.state = "unknown"; row.google_subject = "different"
    await expect(reconcileCalendarAction(context(), operationId, action.payloadHash)).rejects.toMatchObject({ code: "connection_changed" })
  })
  it("fails safely when receipt persistence fails after provider commit", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const normalStore = mock.store.getMockImplementation()!
    mock.store.mockImplementation(async (...args) => { if (args[3] === "settle") throw new CalendarError("action_store_unavailable", 503); return normalStore(...args) })
    await expect(executeCalendarAction(context(), operationId, action.payloadHash)).rejects.toMatchObject({ code: "action_store_unavailable" })
    expect(actions.get(operationId)!.state).toBe("dispatching")
    await executeCalendarAction(context(), operationId, action.payloadHash)
    expect(mutations()).toHaveLength(1)
    mock.store.mockImplementation(normalStore)
    expect((await reconcileCalendarAction(context(), operationId, action.payloadHash)).state).toBe("confirmed")
  })
  it("withholds confirmation when provider readback drops preserved recurrence or participants", async () => {
    const action = await prepareCalendarAction(context(), operationId, updateInput())
    const normal = mock.request.getMockImplementation()!
    mock.request.mockImplementation(async (...args) => {
      const value = await normal(...args)
      if (args[2]?.method === "PATCH") remote!.recurrence = []
      return value
    })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("unknown")
    expect(mutations()).toHaveLength(1)
  })
  it("rechecks SQL authorization after claim before provider dispatch", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const normal = mock.store.getMockImplementation()!
    let claimed = false
    mock.store.mockImplementation(async (...args) => {
      if (claimed && args[3] === "authorize") throw new CalendarError("forbidden", 403)
      const result = await normal(...args)
      if (args[3] === "claim") claimed = true
      return result
    })
    expect((await executeCalendarAction(context(), operationId, action.payloadHash)).state).toBe("rejected")
    expect(mutations()).toHaveLength(0)
  })
  it("refuses preparation provider reads when current SQL authorization fails", async () => {
    mock.store.mockRejectedValue(new CalendarError("forbidden", 403))
    await expect(prepareCalendarAction(context(), operationId, updateInput())).rejects.toMatchObject({ code: "forbidden" })
    expect(mock.request).not.toHaveBeenCalled(); expect(mock.token).not.toHaveBeenCalled()
  })
  it("requires write scopes before preparing and preserves read-only connection", async () => {
    row.granted_scopes = ["https://www.googleapis.com/auth/calendar.events.readonly"]
    await expect(prepareCalendarAction(context(), operationId, createInput())).rejects.toMatchObject({ code: "write_permission_required" })
    expect(mock.token).not.toHaveBeenCalled(); expect(mock.store).not.toHaveBeenCalled()
  })
  it("refuses wrong recurrence scope and unsupported attendee replacement", async () => {
    await expect(prepareCalendarAction(context(), operationId, { ...updateInput(), scope: "event" })).rejects.toMatchObject({ code: "unsupported_recurrence_scope" })
    await expect(prepareCalendarAction(context(), operationId, { ...updateInput(), patch: { attendees: [] } })).rejects.toMatchObject({ code: "invalid_event" })
    expect(mutations()).toHaveLength(0)
  })
})

describe("saved Calendar disclosure authority", () => {
  it.each([["list", "writer"], ["item", "owner"]])("checks fresh provider authority before %s disclosure as %s", async (kind, accessRole) => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockResolvedValue({ accessRole })
    const result = await readCalendarActions(context(), kind === "item" ? operationId : undefined)
    expect(Array.isArray(result) ? result[0] : result).toEqual(action)
    expect(mock.token).toHaveBeenCalledTimes(1)
    expect(mock.request).toHaveBeenCalledWith("token", `calendars/${encodeURIComponent(calendarId)}/events?maxResults=1&fields=accessRole`, { signal: undefined })
    expect(mutations()).toHaveLength(0)
  })
  it.each(["none", "freeBusyReader", "reader", "writerWithoutPrivateAccess", undefined])("withholds saved private fields for provider role %s", async (accessRole) => {
    await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockResolvedValue({ accessRole })
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "calendar_unavailable" })
    await expect(readCalendarActions(context(), operationId)).rejects.toMatchObject({ code: "calendar_unavailable" })
    expect(actions.get(operationId)?.state).toBe("reviewed")
  })
  it.each(["reconnect_required", "calendar_unavailable", "google_404", "provider_unavailable"])("withholds stored reviews after provider failure %s", async (code) => {
    await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockRejectedValue(new CalendarError(code, 403))
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code })
    await expect(readCalendarActions(context(), operationId)).rejects.toMatchObject({ code })
    expect(mutations()).toHaveLength(0)
  })
  it("rechecks account, selection, scope and organization after provider authorization", async () => {
    await prepareCalendarAction(context(), operationId, createInput())
    mock.request.mockImplementation(async () => { row.google_subject = "other"; return { accessRole: "owner" } })
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "connection_changed" })
    row.google_subject = "subject"
    mock.request.mockImplementation(async () => { row.state.selected = []; return { accessRole: "owner" } })
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "calendar_unavailable" })
    row.state.selected = [{ id: calendarId }]
    mock.request.mockImplementation(async () => { authorize.mockRejectedValue(new CalendarError("forbidden", 403)); return { accessRole: "owner" } })
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "forbidden" })
    authorize.mockResolvedValue(undefined)
    row.granted_scopes = ["https://www.googleapis.com/auth/calendar.events.freebusy"]
    mock.request.mockClear()
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "calendar_unavailable" })
    expect(mock.request).not.toHaveBeenCalled()
  })
  it("withholds foreign accounts and scope revocation during the provider check", async () => {
    await prepareCalendarAction(context(), operationId, createInput())
    row.google_subject = "foreign"
    await expect(readCalendarActions(context(), operationId)).rejects.toMatchObject({ code: "connection_changed" })
    expect(mock.request).not.toHaveBeenCalled()
    row.google_subject = "subject"
    mock.request.mockImplementation(async () => { row.granted_scopes = []; return { accessRole: "owner" } })
    await expect(readCalendarActions(context())).rejects.toMatchObject({ code: "calendar_unavailable" })
  })
  it("refreshes tokens and deduplicates authority probes only within one response", async () => {
    await prepareCalendarAction(context(), operationId, createInput())
    await prepareCalendarAction(context(), "44444444-4444-4444-8444-444444444444", createInput())
    await readCalendarActions(context())
    expect(mock.request).toHaveBeenCalledTimes(1)
    await readCalendarActions(context())
    expect(mock.request).toHaveBeenCalledTimes(2)
    row.revision = "harmless-sync"
    await expect(readCalendarActions(context())).resolves.toHaveLength(2)
  })
  it("withholds item, list and terminal replay bodies without resetting dispatch state", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    await executeCalendarAction(context(), operationId, action.payloadHash)
    mock.request.mockRejectedValue(new CalendarError("calendar_unavailable", 403))
    const base = "http://localhost/api/integrations/google-calendar/actions"
    const routeContext = { params: Promise.resolve({ operationId }) }
    const responses = [
      await calendarActionCollection(new NextRequest(base + "?expectedOrgId=" + orgId)),
      await calendarActionItem(new NextRequest(base + "/" + operationId + "?expectedOrgId=" + orgId), routeContext),
      await calendarActionItem(new NextRequest(base + "/" + operationId, { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify({ command: "execute", expectedOrgId: orgId, payloadHash: action.payloadHash }) }), routeContext),
    ]
    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ code: "calendar_unavailable" })
    }
    expect(actions.get(operationId)?.state).toBe("confirmed")
    expect(mutations()).toHaveLength(1)
  })
})

describe("exact review contract", () => {
  it("canonicalizes hash ordering across JSONB storage and binds operation identity", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const { payloadHash: _hash, ...payload } = action.payload
    expect(calendarPayloadHash(Object.fromEntries(Object.entries(payload).reverse()) as typeof payload)).toBe(action.payloadHash)
    expect(calendarPayloadHash({ ...payload, operationId: "44444444-4444-4444-8444-444444444444" })).not.toBe(action.payloadHash)
  })
  it("accepts exact all-day exclusive dates, fractional offsets and both DST folds", () => {
    expect(parseCalendarReview({ ...createInput(), patch: { summary: "Dates", start: { date: "2026-11-01" }, end: { date: "2026-11-03" } } }).patch.end).toEqual({ date: "2026-11-03" })
    expect(() => parseCalendarReview({ ...createInput(), patch: { summary: "Fold", start: { dateTime: "2026-11-01T01:30:00-04:00", timeZone: "America/New_York" }, end: { dateTime: "2026-11-01T01:30:00-05:00", timeZone: "America/New_York" } } })).not.toThrow()
    expect(() => parseCalendarReview({ ...createInput(), patch: { summary: "Offset", start: { dateTime: "2026-11-01T09:00:00+05:45", timeZone: "Asia/Kathmandu" }, end: { dateTime: "2026-11-01T10:00:00+05:45", timeZone: "Asia/Kathmandu" } } })).not.toThrow()
  })
  it.each([
    { start: { date: "2026-11-15" }, end: createInput().patch.end },
    { start: createInput().patch.start, end: { date: "2026-11-16" } },
    { start: { date: "2026-11-15" }, end: { date: "2026-11-15" } },
    { start: createInput().patch.end, end: createInput().patch.start },
  ])("rejects mixed or nonpositive event intervals: %j", (interval) => {
    expect(() => parseCalendarReview({ ...createInput(), patch: { summary: "Invalid interval", ...interval } })).toThrow()
  })
  it.each([
    { start: { date: "2026-11-15" }, end: { date: "2026-11-16" }, until: "20261122", valid: true },
    { start: { date: "2026-11-15" }, end: { date: "2026-11-16" }, until: "20261122T150000Z", valid: false },
    { start: { date: "2026-11-15" }, end: { date: "2026-11-16" }, until: "20261114", valid: false },
    { ...createInput().patch, until: "20261122T150000Z", valid: true },
    { ...createInput().patch, until: "20261122", valid: false },
    { ...createInput().patch, until: "20261115T135959Z", valid: false },
  ])("binds recurrence UNTIL to the event time kind and start: %j", ({ start, end, until, valid }) => {
    const parse = () => parseCalendarReview({ ...createInput(), scope: "series", patch: { summary: "Series", start, end, recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until}`] } })
    if (valid) expect(parse).not.toThrow()
    else expect(parse).toThrow()
  })
  it.each(["RRULE:FREQ=WEEKLY;COUNT=2;COUNT=3", "RRULE:FREQ=WEEKLY;COUNT=2;UNTIL=20269999", "RRULE:FREQ=WEEKLY;UNTIL=20269999T120000Z", "RRULE:FREQ=WEEKLY;UNTIL=20261120", "RRULE:FREQ=WEEKLY;BYDAY=MO,MO"])("rejects invalid recurrence before staging: %s", (rule) => {
    expect(() => parseCalendarReview({ ...createInput(), scope: "series", patch: { ...createInput().patch, recurrence: [rule] } })).toThrow()
  })
  it("rejects nonexistent local time, mismatched zones, unknown fields and implicit scope expansion", () => {
    expect(() => parseCalendarReview({ ...createInput(), patch: { ...createInput().patch, start: { dateTime: "2026-03-08T02:30:00-05:00", timeZone: "America/New_York" } } })).toThrow()
    expect(() => parseCalendarReview({ ...createInput(), scope: "following" })).toThrow()
    expect(() => parseCalendarReview({ ...createInput(), patch: { ...createInput().patch, id: "injected" } })).toThrow()
    expect(() => parseCalendarReview({ ...createInput(), patch: { ...createInput().patch, recurrence: ["RRULE:FREQ=WEEKLY"] } })).toThrow()
  })
})


describe("authenticated Calendar action routes and RPC transport", () => {
  const request = (path: string, body?: object, origin = "http://localhost") => new NextRequest("http://localhost/api/integrations/google-calendar/actions" + path, body ? { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) } : undefined)
  it("authenticates and binds organization before staging the exact server review", async () => {
    const response = await calendarActionCollection(request("", { command: "prepare", expectedOrgId: orgId, operationId, input: createInput() }))
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await response.json()).action.state).toBe("reviewed")
    expect(mutations()).toHaveLength(0)
  })
  it("refuses cross-origin, wrong-workspace, support and signed-out requests before dispatch", async () => {
    const body = { command: "prepare", expectedOrgId: orgId, operationId, input: createInput() }
    expect((await calendarActionCollection(request("", body, "https://outside.test"))).status).toBe(403)
    expect((await calendarActionCollection(request("", { ...body, expectedOrgId: userId }))).status).toBe(409)
    mock.organization.mockResolvedValue({ orgId, supportAccess: true })
    expect((await calendarActionCollection(request("", body))).status).toBe(403)
    mock.auth.mockResolvedValue({ data: { user: null }, error: null })
    expect((await calendarActionCollection(request("", body))).status).toBe(401)
    expect(mock.store).not.toHaveBeenCalled(); expect(mock.request).not.toHaveBeenCalled()
  })
  it("reopens exact reviews and rejects execution payload substitution", async () => {
    const action = await prepareCalendarAction(context(), operationId, createInput())
    const routeContext = { params: Promise.resolve({ operationId }) }
    const read = await calendarActionItem(request("/" + operationId + "?expectedOrgId=" + orgId), routeContext)
    expect((await read.json()).action.operationId).toBe(operationId)
    expect((await calendarActionItem(request("/" + operationId, { command: "execute", expectedOrgId: orgId, payloadHash: action.payloadHash, input: createInput() }), routeContext)).status).toBe(400)
    expect(mutations()).toHaveLength(0)
  })
  it("passes null list identity and exact named arguments to the real RPC adapter", async () => {
    const actual = await vi.importActual<typeof import("@/features/google-calendar/server/reviewed-store")>("@/features/google-calendar/server/reviewed-store")
    mock.rpc.mockResolvedValue({ data: [], error: null })
    expect(await actual.calendarActionStore(userId, orgId, null, "list")).toEqual([])
    expect(mock.rpc).toHaveBeenCalledWith("google_calendar_reviewed_action", { p_actor_id: userId, p_org_id: orgId, p_operation_id: null, p_command: "list", p_payload: null, p_expected_hash: null, p_result: null })
    mock.rpc.mockResolvedValue({ data: null, error: { code: "42501" } })
    await expect(actual.calendarActionStore(userId, orgId, operationId, "read")).rejects.toMatchObject({ code: "forbidden" })
  })
})
