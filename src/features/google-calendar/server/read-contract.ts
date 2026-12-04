import "server-only"
import { z } from "zod"
import { CalendarError } from "../types"

const instant = z.string().max(40).datetime({ offset: true })
const zone = z.string().min(1).max(100).refine((value) => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true }
  catch { return false }
})
export const calendarReadSchema = z.object({
  calendarIds: z.array(z.string().min(1).max(1024)).min(1).max(5)
    .refine((ids) => new Set(ids).size === ids.length),
  from: instant,
  to: instant,
  timeZone: zone,
}).strict().refine(({ from, to }) => {
  const span = Date.parse(to) - Date.parse(from)
  return span > 0 && span <= 45 * 86400000
})
export type CalendarReadInput = z.infer<typeof calendarReadSchema>
export const eventTimeSchema = z.object({
  date: z.string().date().optional(),
  dateTime: instant.optional(),
  timeZone: zone.optional(),
}).refine((value) => Boolean(value.date) !== Boolean(value.dateTime))
export const providerEventSchema = z.object({
  id: z.string().min(1).max(1024),
  etag: z.string().min(1).max(1024),
  iCalUID: z.string().max(2048).optional(),
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  summary: z.string().max(4096).optional(),
  description: z.string().max(10000).optional(),
  location: z.string().max(1000).optional(),
  htmlLink: z.string().max(4096).optional(),
  start: eventTimeSchema,
  end: eventTimeSchema,
  recurrence: z.array(z.string().max(4096)).max(100).optional(),
  recurringEventId: z.string().max(1024).optional(),
  originalStartTime: eventTimeSchema.optional(),
  organizer: z.object({ email: z.string().max(320).optional(), self: z.boolean().optional() }).optional(),
  attendees: z.array(z.object({
    id: z.string().max(1024).optional(), email: z.string().max(320).optional(),
    displayName: z.string().max(1024).optional(), organizer: z.boolean().optional(),
    self: z.boolean().optional(), resource: z.boolean().optional(), optional: z.boolean().optional(),
    responseStatus: z.enum(["needsAction", "declined", "tentative", "accepted"]).optional(),
    comment: z.string().max(4096).optional(), additionalGuests: z.number().int().min(0).optional(),
  })).max(1000).optional(),
  attendeesOmitted: z.boolean().optional(),
  transparency: z.enum(["opaque", "transparent"]).optional(),
  eventType: z.string().max(100).optional(),
}).refine(({ start, end }) => {
  if (Boolean(start.date) !== Boolean(end.date)) return false
  return Date.parse(end.date ?? end.dateTime!) > Date.parse(start.date ?? start.dateTime!)
})
export type LiveCalendarEvent = z.infer<typeof providerEventSchema>
export const eventPageSchema = z.object({
  items: z.array(providerEventSchema).max(250),
  nextPageToken: z.string().min(1).max(4096).optional(),
  timeZone: zone,
  accessRole: z.enum(["none", "freeBusyReader", "reader", "writerWithoutPrivateAccess", "writer", "owner"]),
})
export const freeBusySchema = z.object({
  timeMin: instant, timeMax: instant,
  calendars: z.record(z.string(), z.object({
    errors: z.array(z.object({ reason: z.string(), domain: z.string().optional() })).optional(),
    busy: z.array(z.object({ start: instant, end: instant }).refine(({ start, end }) => Date.parse(end) > Date.parse(start))).max(10000).optional(),
  })),
})
export function parseCalendarRead(input: unknown): CalendarReadInput {
  const parsed = calendarReadSchema.safeParse(input)
  if (!parsed.success) throw new CalendarError("invalid")
  return parsed.data
}
