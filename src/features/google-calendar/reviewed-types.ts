export type CalendarEventTime = { date: string; dateTime?: never; timeZone?: never }
  | { dateTime: string; timeZone: string; date?: never }
export type CalendarEventPatch = {
  summary?: string
  description?: string
  location?: string
  start?: CalendarEventTime
  end?: CalendarEventTime
  attendees?: { email: string }[]
  recurrence?: string[]
}
export type CalendarReviewInput = {
  kind: "create" | "update"
  calendarId: string
  eventId?: string
  expectedEtag?: string
  scope: "event" | "instance" | "series"
  patch: CalendarEventPatch
}
export type CalendarReviewedPayload = Omit<CalendarReviewInput, "eventId" | "expectedEtag"> & {
  operationId: string
  actorId: string
  orgId: string
  googleSubject: string
  connectionRevision: string
  eventId: string
  expectedEtag: string | null
  baseline: { preservationHash: string; id: string; etag: string; recurringEventId?: string; originalStartTime?: { date?: string; dateTime?: string; timeZone?: string }; recurrence?: string[]; summary?: string; start?: { date?: string; dateTime?: string; timeZone?: string }; end?: { date?: string; dateTime?: string; timeZone?: string }; attendees?: { email?: string; displayName?: string; responseStatus?: string }[]; attendeesOmitted?: boolean } | null
  sendUpdates: "all"
  payloadHash: string
}
export type CalendarActionResult = {
  state: "confirmed" | "rejected" | "unknown"
  code?: string
  receipt?: { calendarId: string; eventId: string; etag: string; htmlLink: string | null; confirmedAt: string }
}
export type CalendarReviewedAction = {
  operationId: string
  orgId: string
  payload: CalendarReviewedPayload
  payloadHash: string
  state: "reviewed" | "dispatching" | "confirmed" | "rejected" | "unknown" | "canceled"
  createdAt: string
  updatedAt: string
  result: CalendarActionResult | null
}
