import "server-only"
import { createHash } from "node:crypto"
import sanitizeHtml from "sanitize-html"
import { z } from "zod"
import { CalendarError } from "../types"
import type { CalendarReviewInput, CalendarReviewedPayload } from "../reviewed-types"

const zone = z.string().min(1).max(100).refine((value) => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true } catch { return false }
})
const time = z.union([
  z.object({ date: z.string().date() }).strict(),
  z.object({ dateTime: z.string().datetime({ offset: true }), timeZone: zone }).strict(),
])
const text = (max: number) => z.string().max(max).transform((value) => sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} }))
const patch = z.object({
  summary: text(500).pipe(z.string().trim().min(1)).optional(),
  description: text(10000).optional(), location: text(1000).optional(),
  start: time.optional(), end: time.optional(),
  attendees: z.array(z.object({ email: z.string().email().max(320) }).strict()).max(100).optional(),
  recurrence: z.array(z.string().max(500).regex(/^RRULE:FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;(INTERVAL|COUNT)=[1-9][0-9]{0,3}|;UNTIL=[0-9]{8}(T[0-9]{6}Z)?|;BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*)*$/)).max(1).optional(),
}).strict()
export const calendarReviewSchema = z.object({
  kind: z.enum(["create", "update"]), calendarId: z.string().min(1).max(1024),
  eventId: z.string().min(1).max(1024).optional(), expectedEtag: z.string().min(1).max(1024).optional(),
  scope: z.enum(["event", "instance", "series"]), patch,
}).strict().superRefine((value, ctx) => {
  const reject = () => ctx.addIssue({ code: "custom", message: "Unsupported event changes" })
  if (!Object.keys(value.patch).length) reject()
  if (value.kind === "create") {
    if (!value.patch.summary || !value.patch.start || !value.patch.end || value.eventId || value.expectedEtag || value.scope === "instance") reject()
    if ((value.scope === "series") !== Boolean(value.patch.recurrence?.length)) reject()
  } else if (!value.eventId || !value.expectedEtag || value.patch.attendees || value.patch.recurrence) reject()
  const { start, end } = value.patch
  if (Boolean(start) !== Boolean(end)) reject()
  if (start && end) {
    const startValue = "date" in start ? start.date : start.dateTime
    const endValue = "date" in end ? end.date : end.dateTime
    if (("date" in start) !== ("date" in end) || Date.parse(endValue) <= Date.parse(startValue)) reject()
  }
  if (value.patch.attendees && new Set(value.patch.attendees.map((attendee) => attendee.email.toLowerCase())).size !== value.patch.attendees.length) reject()
})

// Reject mismatched offsets instead of silently moving ambiguous local times.
function validateOffset(value: z.infer<typeof time>) {
  if ("date" in value) return
  const suffix = value.dateTime.match(/(Z|[+-]\d{2}:\d{2})$/)?.[1]
  const offset = suffix === "Z" ? 0 : (suffix?.startsWith("-") ? -1 : 1) * (Number(suffix?.slice(1, 3)) * 60 + Number(suffix?.slice(4, 6)))
  const part = new Intl.DateTimeFormat("en-US", { timeZone: value.timeZone, timeZoneName: "longOffset" }).formatToParts(new Date(value.dateTime)).find((item) => item.type === "timeZoneName")?.value
  const match = part?.match(/^GMT([+-])(\d{2}):(\d{2})$/)
  const actual = part === "GMT" ? 0 : match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : NaN
  if (actual !== offset) throw new CalendarError("invalid_time_zone", 400)
}
export function parseCalendarReview(value: unknown): CalendarReviewInput {
  const parsed = calendarReviewSchema.safeParse(value)
  if (!parsed.success) throw new CalendarError("invalid_event", 400)
  if (parsed.data.patch.start) validateOffset(parsed.data.patch.start)
  if (parsed.data.patch.end) validateOffset(parsed.data.patch.end)
  for (const rule of parsed.data.patch.recurrence ?? []) {
    const parts = rule.slice(6).split(";").map((part) => part.split("="))
    const fields = Object.fromEntries(parts)
    if (Object.keys(fields).length !== parts.length || (fields.COUNT && fields.UNTIL)) throw new CalendarError("invalid_event", 400)
    if (fields.BYDAY && new Set(fields.BYDAY.split(",")).size !== fields.BYDAY.split(",").length) throw new CalendarError("invalid_event", 400)
    if (fields.UNTIL) {
      const until = fields.UNTIL
      const date = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`
      const start = parsed.data.patch.start
      const allDay = Boolean(start && "date" in start)
      const startValue = start ? ("date" in start ? start.date : start.dateTime) : ""
      const end = until.length === 8 ? date : `${date}T${until.slice(9, 11)}:${until.slice(11, 13)}:${until.slice(13, 15)}Z`
      if ((allDay ? !z.string().date().safeParse(end).success : !z.string().datetime().safeParse(end).success) || Date.parse(end) < Date.parse(startValue)) throw new CalendarError("invalid_event", 400)
    }
  }
  return parsed.data
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]))
  return value
}
export function calendarEvidenceHash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex")
}
export function calendarPayloadHash(value: Omit<CalendarReviewedPayload, "payloadHash">) {
  return calendarEvidenceHash(value)
}
export function reviewedEventId(operationId: string) {
  if (!z.string().uuid().safeParse(operationId).success) throw new CalendarError("invalid", 400)
  return "ch" + operationId.replaceAll("-", "").toLowerCase()
}
