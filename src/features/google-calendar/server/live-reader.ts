import "server-only"
import { CalendarError } from "../types"
import { safeCalendarUrl } from "../lib"
import { calendarRequest } from "./google-api"
import { accessToken } from "./oauth"
import { calendarActionStore } from "./reviewed-store"
import { getConnection, stateOf, type Connection } from "./store"
import { eventPageSchema, freeBusySchema, parseCalendarRead, type LiveCalendarEvent } from "./read-contract"

const FREE_BUSY_SCOPES = ["calendar.readonly", "calendar", "calendar.events.freebusy", "calendar.freebusy"]
  .map((scope) => "https://www.googleapis.com/auth/" + scope)
export type CalendarReadContext = { userId: string; orgId: string; authorize: () => Promise<void>; signal?: AbortSignal }
type CalendarReadResult = { calendarId: string; status: "complete"; timeZone: string; accessRole: string; events: LiveCalendarEvent[] }
  | { calendarId: string; status: "unavailable"; code: string }
type AvailabilityResult = { calendarId: string; status: "complete"; busy: { start: string; end: string }[] }
  | { calendarId: string; status: "unavailable"; code: string }

async function readSession(context: CalendarReadContext, calendarIds: string[]) {
  const check = async () => {
    if (context.signal?.aborted) throw new CalendarError("canceled", 499)
    await context.authorize()
    const row = await getConnection(context.userId)
    if (!row?.enabled || row.status !== "connected" || !row.refresh_secret)
      throw new CalendarError("reconnect_required", 409)
    if (!calendarIds.every((id) => stateOf(row).selected.some((calendar) => calendar.id === id)))
      throw new CalendarError("calendar_unavailable", 403)
    for (const calendarId of calendarIds) await calendarActionStore(context.userId, context.orgId, null, "authorize", { payload: {
      googleSubject: row.google_subject, connectionRevision: row.revision, calendarId, requireRevision: true, requireWrite: false,
    } })
    return row
  }
  const initial = await check()
  const guard = async () => {
    const current = await check()
    if (current.revision !== initial.revision || current.google_subject !== initial.google_subject ||
      !initial.granted_scopes.every(scope => current.granted_scopes.includes(scope)))
      throw new CalendarError("connection_changed", 409)
    return current
  }
  return { row: initial, guard }
}
function readFailure(error: unknown) {
  if (error instanceof CalendarError && ["canceled", "reconnect_required", "connection_changed", "unauthorized", "forbidden", "workspace_changed"].includes(error.code)) throw error
  return error instanceof CalendarError ? error.code : "provider_unavailable"
}
async function readEvents(token: string, calendarId: string, input: ReturnType<typeof parseCalendarRead>, signal: AbortSignal | undefined, guard: () => Promise<Connection>): Promise<CalendarReadResult> {
  const events: LiveCalendarEvent[] = []
  const seen = new Set<string>()
  let pageToken: string | undefined
  let timeZone = input.timeZone
  let accessRole: string | undefined
  for (let page = 0; page < 4; page++) {
    await guard()
    const params = new URLSearchParams({
      timeMin: input.from, timeMax: input.to, timeZone: input.timeZone,
      singleEvents: "false", showDeleted: "false", maxResults: "250",
      fields: "nextPageToken,timeZone,accessRole,items(id,etag,iCalUID,status,summary,htmlLink,start,end,recurrence,recurringEventId,originalStartTime,organizer(email,self),attendees,attendeesOmitted,transparency,eventType)",
    })
    if (pageToken) params.set("pageToken", pageToken)
    const raw = await calendarRequest<unknown>(token, `calendars/${encodeURIComponent(calendarId)}/events?${params}`, { signal })
    await guard()
    const parsed = eventPageSchema.safeParse(raw)
    if (!parsed.success) throw new CalendarError("incomplete_events", 502)
    const result = parsed.data
    if (result.accessRole === "none" || result.accessRole === "freeBusyReader" ||
      (accessRole !== undefined && result.accessRole !== accessRole)) throw new CalendarError("calendar_unavailable", 403)
    timeZone = result.timeZone
    accessRole = result.accessRole
    events.push(...result.items.map((event) => ({ ...event, htmlLink: safeCalendarUrl(event.htmlLink) ?? undefined })))
    if (Buffer.byteLength(JSON.stringify(events)) > 2 * 1024 * 1024) throw new CalendarError("calendar_too_large", 422)
    pageToken = result.nextPageToken
    if (!pageToken) return { calendarId, status: "complete", timeZone, accessRole, events }
    if (seen.has(pageToken)) throw new CalendarError("incomplete_events", 502)
    seen.add(pageToken)
  }
  throw new CalendarError("calendar_too_large", 422)
}

export async function readLiveCalendarEvents(context: CalendarReadContext, value: unknown) {
  const input = parseCalendarRead(value)
  const { row, guard } = await readSession(context, input.calendarIds)
  const token = await accessToken(row)
  await guard()
  const calendars: CalendarReadResult[] = []
  for (const calendarId of input.calendarIds) {
    try { calendars.push(await readEvents(token, calendarId, input, context.signal, guard)) }
    catch (error) {
      await guard()
      calendars.push({ calendarId, status: "unavailable", code: readFailure(error) })
    }
  }
  await guard()
  return { source: "google_live" as const, checkedAt: new Date().toISOString(), from: input.from, to: input.to, timeZone: input.timeZone, complete: calendars.every((calendar) => calendar.status === "complete"), calendars }
}

export async function readCalendarAvailability(context: CalendarReadContext, value: unknown) {
  const input = parseCalendarRead(value)
  const { row, guard } = await readSession(context, input.calendarIds)
  if (!FREE_BUSY_SCOPES.some((scope) => row.granted_scopes.includes(scope))) throw new CalendarError("availability_permission_required", 403)
  const token = await accessToken(row)
  await guard()
  const raw = await calendarRequest<unknown>(token, "freeBusy", {
    method: "POST", signal: context.signal,
    body: JSON.stringify({ timeMin: input.from, timeMax: input.to, timeZone: input.timeZone, calendarExpansionMax: 5, items: input.calendarIds.map((id) => ({ id })) }),
  })
  await guard()
  const parsed = freeBusySchema.safeParse(raw)
  if (!parsed.success || Date.parse(parsed.data.timeMin) !== Date.parse(input.from) || Date.parse(parsed.data.timeMax) !== Date.parse(input.to)) throw new CalendarError("incomplete_availability", 502)
  const calendars: AvailabilityResult[] = input.calendarIds.map((calendarId) => {
    const result = parsed.data.calendars[calendarId]
    if (!result || result.errors?.length || !result.busy) return { calendarId, status: "unavailable", code: "incomplete_availability" }
    return { calendarId, status: "complete", busy: result.busy }
  })
  return { source: "google_live" as const, checkedAt: new Date().toISOString(), from: input.from, to: input.to, timeZone: input.timeZone, complete: calendars.every((calendar) => calendar.status === "complete"), calendars }
}
