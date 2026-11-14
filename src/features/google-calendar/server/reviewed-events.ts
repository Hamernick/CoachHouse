import "server-only"
import { z } from "zod"
import { CalendarError } from "../types"
import { safeCalendarUrl } from "../lib"
import type { CalendarActionResult, CalendarReviewedAction, CalendarReviewedPayload } from "../reviewed-types"
import { calendarRequest } from "./google-api"
import { accessToken } from "./oauth"
import { getConnection, stateOf } from "./store"
import { providerEventSchema } from "./read-contract"
import { calendarEvidenceHash, calendarPayloadHash, parseCalendarReview, reviewedEventId } from "./reviewed-contract"
import { calendarActionStore, type CalendarActionClaim } from "./reviewed-store"

export type CalendarActionContext = { userId: string; orgId: string; authorize: () => Promise<void>; signal?: AbortSignal }
const writeScopes = ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events"]
const remoteSchema = providerEventSchema.and(z.object({ conferenceData: z.unknown().optional(), reminders: z.unknown().optional(), attachments: z.unknown().optional(), extendedProperties: z.object({
  private: z.record(z.string().max(1024), z.string().max(4096)).optional(),
  shared: z.record(z.string().max(1024), z.string().max(4096)).optional(),
}).optional() }))
type RemoteEvent = z.infer<typeof remoteSchema>
const pathFor = (calendarId: string, eventId?: string) => `calendars/${encodeURIComponent(calendarId)}/events${eventId ? "/" + encodeURIComponent(eventId) : ""}`
async function access(context: CalendarActionContext, binding?: CalendarReviewedPayload, write = false, exactRevision = true) {
  if (context.signal?.aborted) throw new CalendarError("canceled", 499)
  await context.authorize()
  const row = await getConnection(context.userId)
  if (!row?.enabled || row.status !== "connected" || !row.refresh_secret) throw new CalendarError("reconnect_required", 409)
  if (binding && (binding.actorId !== context.userId || binding.orgId !== context.orgId || row.google_subject !== binding.googleSubject || (exactRevision && row.revision !== binding.connectionRevision))) throw new CalendarError("connection_changed", 409)
  if (binding && !stateOf(row).selected.some((item) => item.id === binding.calendarId)) throw new CalendarError("calendar_unavailable", 403)
  if (write && !writeScopes.some((scope) => row.granted_scopes.includes(scope))) throw new CalendarError("write_permission_required", 403)
  await calendarActionStore(context.userId, context.orgId, null, "authorize", { payload: {
    googleSubject: binding?.googleSubject ?? row.google_subject, connectionRevision: binding?.connectionRevision ?? row.revision,
    calendarId: binding?.calendarId ?? null, requireRevision: exactRevision, requireWrite: write,
  } })
  return row
}
async function getEvent(context: CalendarActionContext, token: string, calendarId: string, eventId: string, binding?: CalendarReviewedPayload, exactRevision = true) {
  await access(context, binding, false, exactRevision)
  const raw = await calendarRequest<unknown>(token, pathFor(calendarId, eventId), { signal: context.signal })
  await access(context, binding, false, exactRevision)
  const parsed = remoteSchema.safeParse(raw)
  if (!parsed.success || parsed.data.id !== eventId || parsed.data.status === "cancelled" || Buffer.byteLength(JSON.stringify(raw)) > 128 * 1024) throw new CalendarError("event_unavailable", 409)
  return parsed.data
}
function preservationHash(event: RemoteEvent, patch: CalendarReviewedPayload["patch"]) {
  const preserved: Record<string, unknown> = {
    id: event.id, iCalUID: event.iCalUID, recurringEventId: event.recurringEventId, originalStartTime: event.originalStartTime,
    recurrence: event.recurrence, organizer: event.organizer, transparency: event.transparency, eventType: event.eventType,
    attendees: event.attendees?.map(({ responseStatus: _response, ...participant }) => participant), attendeesOmitted: event.attendeesOmitted,
    conferenceData: event.conferenceData, reminders: event.reminders, attachments: event.attachments,
    sharedProperties: event.extendedProperties?.shared,
    privateProperties: Object.fromEntries(Object.entries(event.extendedProperties?.private ?? {}).filter(([key]) => !["coachHouseActionId", "coachHouseActionHash"].includes(key))),
  }
  for (const key of ["summary", "description", "location", "start", "end"] as const) if (patch[key] === undefined) preserved[key] = event[key]
  return calendarEvidenceHash(preserved)
}
function validateScope(scope: string, event: RemoteEvent) {
  const actual = event.recurringEventId ? "instance" : event.recurrence?.length ? "series" : "event"
  if (scope !== actual || (actual === "instance" && !event.originalStartTime)) throw new CalendarError("unsupported_recurrence_scope", 400)
}
export async function prepareCalendarAction(context: CalendarActionContext, operationId: string, value: unknown) {
  const eventId = reviewedEventId(operationId)
  const input = parseCalendarReview(value)
  const row = await access(context, undefined, true)
  if (!stateOf(row).selected.some((item) => item.id === input.calendarId)) throw new CalendarError("calendar_unavailable", 403)
  const binding = { ...input, operationId, actorId: context.userId, orgId: context.orgId, googleSubject: row.google_subject, connectionRevision: row.revision, eventId: input.eventId ?? eventId, expectedEtag: input.expectedEtag ?? null, baseline: null, sendUpdates: "all" as const }
  let baseline: CalendarReviewedPayload["baseline"] = null
  if (input.kind === "update") {
    const token = await accessToken(row)
    const current = await getEvent(context, token, input.calendarId, input.eventId!, { ...binding, payloadHash: "" })
    if (current.etag !== input.expectedEtag) throw new CalendarError("event_conflict", 409)
    validateScope(input.scope, current)
    if (current.eventType && current.eventType !== "default") throw new CalendarError("unsupported_event_type", 400)
    baseline = { preservationHash: preservationHash(current, input.patch), id: current.id, etag: current.etag, summary: current.summary, start: current.start, end: current.end, recurringEventId: current.recurringEventId, originalStartTime: current.originalStartTime, recurrence: current.recurrence, attendees: current.attendees?.map(({ email, displayName, responseStatus }) => ({ email, displayName, responseStatus })), attendeesOmitted: current.attendeesOmitted }
  }
  const payload = { ...binding, baseline, payloadHash: calendarPayloadHash({ ...binding, baseline }) }
  await access(context, payload, true)
  return calendarActionStore<CalendarReviewedAction>(context.userId, context.orgId, operationId, "prepare", { payload, hash: payload.payloadHash })
}
export async function readCalendarIdentity(context: CalendarActionContext) {
  const row = await access(context)
  return { actorId: context.userId, orgId: context.orgId, googleSubject: row.google_subject, connectionRevision: row.revision, calendarIds: stateOf(row).selected.map((calendar) => calendar.id), grantedScopes: row.granted_scopes }
}
async function storedCalendarActions(context: CalendarActionContext, operationId?: string) {
  await access(context)
  return operationId
    ? calendarActionStore<CalendarReviewedAction>(context.userId, context.orgId, operationId, "read")
    : calendarActionStore<CalendarReviewedAction[]>(context.userId, context.orgId, null, "list")
}
export async function readCalendarActions(context: CalendarActionContext, operationId?: string) {
  const guard = async (binding: CalendarReviewedPayload, exactRevision = true) => {
    const row = await access(context, binding, false, exactRevision)
    if (!row.granted_scopes.some((scope) => ["calendar", "calendar.readonly", "calendar.events", "calendar.events.readonly"].some((name) => scope === "https://www.googleapis.com/auth/" + name))) throw new CalendarError("calendar_unavailable", 403)
    return row
  }
  const stored = await storedCalendarActions(context, operationId)
  const actions = Array.isArray(stored) ? stored : [stored]
  const checked = new Map<string, CalendarReviewedPayload>()
  for (const action of actions) {
    const row = await guard(action.payload, false)
    const binding = { ...action.payload, connectionRevision: row.revision }
    if (checked.has(binding.calendarId)) continue
    const token = await accessToken(row)
    await guard(binding)
    const authority = await calendarRequest<unknown>(token, pathFor(binding.calendarId) + "?maxResults=1&fields=accessRole", { signal: context.signal })
    // Reader roles can hide private event details already present in a saved review.
    if (!z.object({ accessRole: z.enum(["writer", "owner"]) }).safeParse(authority).success) throw new CalendarError("calendar_unavailable", 403)
    await guard(binding)
    checked.set(binding.calendarId, binding)
  }
  // A later provider call may overlap local revocation of an earlier calendar.
  for (const binding of checked.values()) await guard(binding)
  await access(context)
  return stored
}
async function actionFor(context: CalendarActionContext, operationId: string, hash: string) {
  const action = await storedCalendarActions(context, operationId) as CalendarReviewedAction
  const { payloadHash, ...payload } = action.payload
  if (action.payloadHash !== hash || payloadHash !== hash || calendarPayloadHash(payload) !== hash) throw new CalendarError("action_conflict", 409)
  return action
}
async function settle(context: CalendarActionContext, action: CalendarReviewedAction, result: CalendarActionResult) {
  // Persistence failure leaves dispatching durable, never authorizes another write.
  try {
    return await calendarActionStore<CalendarReviewedAction>(context.userId, context.orgId, action.operationId, "settle", { hash: action.payloadHash, result })
  } catch (error) {
    // Another reconciler or a lost DB reply may already have stored the terminal receipt.
    const stored = await calendarActionStore<CalendarReviewedAction>(context.userId, context.orgId, action.operationId, "read")
    if (stored.payloadHash === action.payloadHash && ["confirmed", "rejected", "canceled"].includes(stored.state)) return stored
    throw error
  }
}
function matchesPatch(event: RemoteEvent, payload: CalendarReviewedPayload) {
  const patch = payload.patch
  if (payload.kind === "update" && preservationHash(event, patch) !== payload.baseline?.preservationHash) return false
  for (const key of ["summary", "description", "location"] as const) if (patch[key] !== undefined && (event[key] ?? "") !== patch[key]) return false
  for (const key of ["start", "end"] as const) {
    const expected = patch[key], actual = event[key]
    if (!expected) continue
    if (expected.date ? actual.date !== expected.date : !actual.dateTime || Date.parse(actual.dateTime) !== Date.parse(expected.dateTime!) || actual.timeZone !== expected.timeZone) return false
  }
  if (patch.recurrence && JSON.stringify(event.recurrence ?? []) !== JSON.stringify(patch.recurrence)) return false
  if (patch.attendees) {
    if (event.attendeesOmitted) return false
    const expected = patch.attendees.map((item) => item.email.toLowerCase()).sort()
    const actual = (event.attendees ?? []).filter((item) => !item.organizer).map((item) => item.email?.toLowerCase()).sort()
    if (JSON.stringify(actual) !== JSON.stringify(expected)) return false
  }
  return event.extendedProperties?.private?.coachHouseActionId === payload.operationId && event.extendedProperties?.private?.coachHouseActionHash === payload.payloadHash
}
async function reconcile(context: CalendarActionContext, action: CalendarReviewedAction, token: string) {
  const event = await getEvent(context, token, action.payload.calendarId, action.payload.eventId, action.payload, false)
  if (!matchesPatch(event, action.payload)) return settle(context, action, { state: "unknown", code: "readback_mismatch" })
  return settle(context, action, { state: "confirmed", receipt: { calendarId: action.payload.calendarId, eventId: event.id, etag: event.etag, htmlLink: safeCalendarUrl(event.htmlLink), confirmedAt: new Date().toISOString() } })
}
export async function reconcileCalendarAction(context: CalendarActionContext, operationId: string, hash: string) {
  const action = await actionFor(context, operationId, hash)
  if (!["dispatching", "unknown"].includes(action.state)) return action
  const row = await access(context, action.payload, false, false)
  const token = await accessToken(row)
  try { return await reconcile(context, action, token) }
  catch { return settle(context, action, { state: "unknown", code: "readback_unavailable" }) }
}
export async function cancelCalendarAction(context: CalendarActionContext, operationId: string, hash: string) {
  await actionFor(context, operationId, hash)
  return calendarActionStore<CalendarReviewedAction>(context.userId, context.orgId, operationId, "cancel", { hash })
}
export async function executeCalendarAction(context: CalendarActionContext, operationId: string, hash: string) {
  const action = await actionFor(context, operationId, hash)
  if (action.state !== "reviewed") return action
  const payload = action.payload
  const row = await access(context, payload, true)
  const token = await accessToken(row)
  let current: RemoteEvent | undefined
  if (payload.kind === "update") {
    current = await getEvent(context, token, payload.calendarId, payload.eventId, payload)
    if (current.etag !== payload.expectedEtag) throw new CalendarError("event_conflict", 409)
    validateScope(payload.scope, current)
    if (preservationHash(current, payload.patch) !== payload.baseline?.preservationHash) throw new CalendarError("event_conflict", 409)
  }
  await access(context, payload, true)
  const claim = await calendarActionStore<CalendarActionClaim>(context.userId, context.orgId, operationId, "claim", { hash })
  if (!claim.claimed) return claim.action
  let dispatched = false
  let writeReturned = false
  try {
    await access(context, payload, true)
    const extendedProperties = { ...current?.extendedProperties, private: { ...current?.extendedProperties?.private, coachHouseActionId: payload.operationId, coachHouseActionHash: hash } }
    const body = { ...payload.patch, extendedProperties, ...(payload.kind === "create" ? { id: payload.eventId } : {}) }
    dispatched = true
    await calendarRequest(token, pathFor(payload.calendarId, payload.kind === "update" ? payload.eventId : undefined) + "?sendUpdates=all&conferenceDataVersion=1", {
      method: payload.kind === "create" ? "POST" : "PATCH", signal: context.signal,
      headers: payload.kind === "update" ? { "If-Match": payload.expectedEtag! } : undefined,
      body: JSON.stringify(body),
    })
    writeReturned = true
    return await reconcile(context, action, token)
  } catch (error) {
    const code = error instanceof CalendarError ? error.code : "provider_unavailable"
    const rejected = !dispatched || (!writeReturned && code === "google_412")
    // A failure during readback must never erase the possibility of a successful write.
    return settle(context, action, { state: rejected ? "rejected" : "unknown", code })
  }
}
