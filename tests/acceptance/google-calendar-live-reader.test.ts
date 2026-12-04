import { beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { CalendarError } from "@/features/google-calendar/types"
import { readCalendarAvailability, readLiveCalendarEvents } from "@/features/google-calendar/server/live-reader"

const mocks = vi.hoisted(() => ({ connection: vi.fn(), token: vi.fn(), request: vi.fn(), admit: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/features/google-calendar/server/reviewed-store", () => ({ calendarActionStore: mocks.admit }))
vi.mock("@/features/google-calendar/server/store", () => ({ getConnection: mocks.connection, stateOf: (row: { state: unknown }) => row.state }))
vi.mock("@/features/google-calendar/server/oauth", () => ({ accessToken: mocks.token }))
vi.mock("@/features/google-calendar/server/google-api", () => ({ calendarRequest: mocks.request }))
const input = { calendarIds: ["personal@example.test"], from: "2026-11-01T00:00:00-04:00", to: "2026-11-03T00:00:00-05:00", timeZone: "America/New_York" }
const event = () => ({
  id: "event-one", etag: '"etag1"', iCalUID: "calendar-uid", status: "confirmed", summary: "Existing series",
  start: { dateTime: "2026-11-01T01:30:00-04:00", timeZone: "America/New_York" },
  end: { dateTime: "2026-11-01T01:30:00-05:00", timeZone: "America/New_York" },
  recurrence: ["RRULE:FREQ=WEEKLY;COUNT=3"],
  attendees: [{ email: "guest@example.test", responseStatus: "accepted", resource: false }],
  organizer: { email: "owner@example.test", self: true },
  extendedProperties: { private: { secret: "not-for-output" } },
  htmlLink: "https://calendar.google.com/calendar/event?id=one",
})
const page = () => ({ accessRole: "writer", timeZone: "America/New_York", items: [event()] })
let row: { enabled: boolean; status: string; refresh_secret: object | null; google_subject: string; revision: string; granted_scopes: string[]; state: { selected: { id: string }[] } }
let authorize: Mock<() => Promise<void>>
const context = () => ({ userId: "actor", orgId: "organization", authorize })
beforeEach(() => {
  vi.resetAllMocks()
  authorize = vi.fn(async () => {})
  mocks.admit.mockResolvedValue({ authorized: true })
  row = { enabled: true, status: "connected", refresh_secret: {}, google_subject: "subject", revision: "revision", granted_scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"], state: { selected: input.calendarIds.map((id) => ({ id })) } }
  mocks.connection.mockImplementation(async () => structuredClone(row))
  mocks.token.mockResolvedValue("token")
  mocks.request.mockResolvedValue(page())
})

describe("fresh Calendar reads", () => {
  it("preserves event identity, participants, DST offsets and recurrence without private metadata or cache writes", async () => {
    const result = await readLiveCalendarEvents(context(), input)
    expect(result).toMatchObject({ source: "google_live", complete: true, calendars: [{ calendarId: input.calendarIds[0], status: "complete", events: [{ id: "event-one", etag: '"etag1"', recurrence: event().recurrence, attendees: event().attendees, start: event().start, end: event().end }] }] })
    expect(JSON.stringify(result)).not.toContain("not-for-output")
    expect(mocks.request.mock.calls[0][1]).toContain("singleEvents=false")
    expect(authorize).toHaveBeenCalledTimes(5)
  })
  it("preserves all-day exclusive dates and instance origin identity", async () => {
    mocks.request.mockResolvedValue({ ...page(), items: [{ ...event(), start: { date: "2026-11-01" }, end: { date: "2026-11-03" }, recurringEventId: "master", originalStartTime: { date: "2026-11-01" } }] })
    const result = await readLiveCalendarEvents(context(), input)
    expect(result.calendars[0]).toMatchObject({ events: [{ start: { date: "2026-11-01" }, end: { date: "2026-11-03" }, recurringEventId: "master", originalStartTime: { date: "2026-11-01" } }] })
  })
  it("reads the provider's restricted event details for a writer without private access", async () => {
    mocks.request.mockResolvedValue({ ...page(), accessRole: "writerWithoutPrivateAccess", items: [] })
    expect((await readLiveCalendarEvents(context(), input)).calendars[0]).toMatchObject({
      status: "complete", accessRole: "writerWithoutPrivateAccess", events: [],
    })
  })
  it("discards earlier pages when the Google calendar role changes mid-read", async () => {
    mocks.request.mockResolvedValueOnce({ ...page(), nextPageToken: "next" })
      .mockResolvedValueOnce({ ...page(), accessRole: "reader", items: [] })
    const result = await readLiveCalendarEvents(context(), input)
    expect(result.calendars).toEqual([{ calendarId: input.calendarIds[0], status: "unavailable", code: "calendar_unavailable" }])
  })
  it("reads every page even when the preceding page is empty", async () => {
    mocks.request.mockResolvedValueOnce({ ...page(), items: [], nextPageToken: "page2" }).mockResolvedValueOnce(page())
    expect((await readLiveCalendarEvents(context(), input)).complete).toBe(true)
    expect(mocks.request).toHaveBeenCalledTimes(2)
    expect(mocks.request.mock.calls[1][1]).toContain("pageToken=page2")
  })
  it("returns no successful partial calendar after pagination repeats", async () => {
    mocks.request.mockResolvedValue({ ...page(), nextPageToken: "again" })
    const result = await readLiveCalendarEvents(context(), input)
    expect(result).toMatchObject({ complete: false, calendars: [{ status: "unavailable", code: "incomplete_events" }] })
    expect(JSON.stringify(result)).not.toContain("event-one")
    expect(mocks.request).toHaveBeenCalledTimes(2)
  })
  it("bounds pagination and reports coverage instead of silently truncating", async () => {
    mocks.request.mockImplementation(async () => ({ ...page(), nextPageToken: String(mocks.request.mock.calls.length) }))
    expect((await readLiveCalendarEvents(context(), input)).calendars[0]).toEqual({ calendarId: input.calendarIds[0], status: "unavailable", code: "calendar_too_large" })
    expect(mocks.request).toHaveBeenCalledTimes(4)
  })
  it.each([
    { ...page(), items: undefined }, { ...page(), accessRole: "freeBusyReader" },
    { ...page(), items: [{ ...event(), etag: undefined }] },
    { ...page(), items: [{ ...event(), end: { date: "2026-11-02" } }] },
  ])("never treats malformed or restricted events as a complete read", async (response) => {
    mocks.request.mockResolvedValue(response)
    expect((await readLiveCalendarEvents(context(), input)).complete).toBe(false)
  })
  it("reports one denied calendar without losing another permitted calendar", async () => {
    row.state.selected.push({ id: "other" })
    mocks.request.mockRejectedValueOnce(new CalendarError("calendar_unavailable", 403)).mockResolvedValueOnce(page())
    const result = await readLiveCalendarEvents(context(), { ...input, calendarIds: [input.calendarIds[0], "other"] })
    expect(result.complete).toBe(false)
    expect(result.calendars.map((item) => item.status)).toEqual(["unavailable", "complete"])
  })
  it.each(["revision", "google_subject"] as const)("withholds provider data if %s changes in flight", async (field) => {
    mocks.request.mockImplementation(async () => { row[field] = "changed"; return page() })
    await expect(readLiveCalendarEvents(context(), input)).rejects.toMatchObject({ code: "connection_changed" })
  })
  it("withholds data after selection or permission revocation", async () => {
    mocks.request.mockImplementation(async () => { row.state.selected = []; return page() })
    await expect(readLiveCalendarEvents(context(), input)).rejects.toMatchObject({ code: "calendar_unavailable" })
  })
  it("stops before provider reads if access is lost during token refresh", async () => {
    mocks.token.mockImplementation(async () => { row.enabled = false; return "token" })
    await expect(readLiveCalendarEvents(context(), input)).rejects.toMatchObject({ code: "reconnect_required" })
    expect(mocks.request).not.toHaveBeenCalled()
  })
  it("rejects an unselected calendar before token refresh", async () => {
    await expect(readLiveCalendarEvents(context(), { ...input, calendarIds: ["unselected"] })).rejects.toMatchObject({ code: "calendar_unavailable" })
    expect(mocks.token).not.toHaveBeenCalled()
  })
  it("propagates cancellation and suppresses results after dispatch", async () => {
    const controller = new AbortController()
    mocks.request.mockImplementation(async (_token, _path, init) => { expect(init.signal).toBe(controller.signal); controller.abort(); return page() })
    await expect(readLiveCalendarEvents({ ...context(), signal: controller.signal }, input)).rejects.toMatchObject({ code: "canceled" })
  })
  it("suppresses in-flight data when fresh database closure admission is revoked", async () => {
    mocks.request.mockImplementation(async () => { mocks.admit.mockRejectedValue(new CalendarError("forbidden", 403)); return page() })
    await expect(readLiveCalendarEvents(context(), input)).rejects.toMatchObject({ code: "forbidden" })
  })
  it("pre-aborted and unauthenticated reads do not acquire a token", async () => {
    await expect(readLiveCalendarEvents({ ...context(), signal: AbortSignal.abort() }, input)).rejects.toMatchObject({ code: "canceled" })
    authorize.mockRejectedValue(new CalendarError("unauthorized", 401))
    await expect(readLiveCalendarEvents(context(), input)).rejects.toMatchObject({ code: "unauthorized" })
    expect(mocks.token).not.toHaveBeenCalled()
  })
  it.each([
    { ...input, from: "2026-11-01" }, { ...input, to: input.from },
    { ...input, to: "2027-01-01T00:00:00Z" }, { ...input, timeZone: "Invalid/Zone" },
    { ...input, calendarIds: [...input.calendarIds, ...input.calendarIds] },
  ])("rejects invalid queries before authentication/provider work", async (query) => {
    await expect(readLiveCalendarEvents(context(), query)).rejects.toMatchObject({ code: "invalid" })
    expect(mocks.connection).not.toHaveBeenCalled()
  })
})

describe("explicit availability", () => {
  const busy = () => ({ timeMin: input.from, timeMax: input.to, calendars: { [input.calendarIds[0]]: { busy: [{ start: "2026-11-01T09:00:00-05:00", end: "2026-11-01T10:00:00-05:00" }] } } })
  const allow = () => row.granted_scopes.push("https://www.googleapis.com/auth/calendar.events.freebusy")
  it("does not substitute cached events for missing FreeBusy permission", async () => {
    await expect(readCalendarAvailability(context(), input)).rejects.toMatchObject({ code: "availability_permission_required" })
    expect(mocks.token).not.toHaveBeenCalled()
    expect(mocks.request).not.toHaveBeenCalled()
  })
  it("withholds availability when the grant shrinks during the provider read", async () => {
    allow()
    mocks.request.mockImplementationOnce(async () => {
      row.granted_scopes = row.granted_scopes.filter(scope => !scope.endsWith(".freebusy"))
      return busy()
    })
    await expect(readCalendarAvailability(context(), input)).rejects.toMatchObject({ code: "connection_changed" })
  })
  it("returns provider busy intervals for the exact requested period", async () => {
    allow(); mocks.request.mockResolvedValue(busy())
    const result = await readCalendarAvailability(context(), input)
    expect(result).toMatchObject({ complete: true, source: "google_live", calendars: [{ status: "complete", busy: busy().calendars[input.calendarIds[0]].busy }] })
    expect(mocks.request).toHaveBeenCalledWith("token", "freeBusy", expect.objectContaining({ method: "POST" }))
    expect(JSON.parse(mocks.request.mock.calls[0][2].body)).toMatchObject({ timeMin: input.from, timeMax: input.to, timeZone: input.timeZone, items: [{ id: input.calendarIds[0] }] })
  })
  it.each([{}, { errors: [{ reason: "notFound" }], busy: [] }])("missing or failed calendars never mean free", async (calendar) => {
    allow(); mocks.request.mockResolvedValue({ ...busy(), calendars: { [input.calendarIds[0]]: calendar } })
    expect((await readCalendarAvailability(context(), input)).calendars[0]).toMatchObject({ status: "unavailable", code: "incomplete_availability" })
  })
  it("missing calendar keys never mean free", async () => {
    allow(); mocks.request.mockResolvedValue({ ...busy(), calendars: {} })
    expect((await readCalendarAvailability(context(), input)).complete).toBe(false)
  })
  it("rejects malformed windows and wrong provider range", async () => {
    allow(); mocks.request.mockResolvedValue({ ...busy(), timeMax: input.from })
    await expect(readCalendarAvailability(context(), input)).rejects.toMatchObject({ code: "incomplete_availability" })
    mocks.request.mockResolvedValue({ ...busy(), calendars: { [input.calendarIds[0]]: { busy: [{ start: input.to, end: input.from }] } } })
    await expect(readCalendarAvailability(context(), input)).rejects.toMatchObject({ code: "incomplete_availability" })
  })
  it("does not expose readback after disconnect", async () => {
    allow(); mocks.request.mockImplementation(async () => { row.status = "disconnected"; return busy() })
    await expect(readCalendarAvailability(context(), input)).rejects.toMatchObject({ code: "reconnect_required" })
  })
})
