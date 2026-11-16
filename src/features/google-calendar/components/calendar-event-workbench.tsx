"use client"

import { useEffect, useId, useState, type FormEvent } from "react"
import LoaderCircleIcon from "lucide-react/dist/esm/icons/loader-circle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { CalendarSummary } from "../types"
import type { CalendarEventPatch, CalendarReviewedAction } from "../reviewed-types"
import { useCalendarWorkbench, type WorkbenchEvent } from "../hooks/use-calendar-workbench"

function eventLabel(event: WorkbenchEvent, timeZone: string) {
  if (event.start.date) return `${event.start.date} (all day)`
  if (!event.start.dateTime) return "Time unavailable"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(event.start.dateTime))
}
function formatTime(time: { date?: string; dateTime?: string; timeZone?: string } | undefined) {
  if (!time) return "Unchanged"
  return time.date ?? `${time.dateTime} (${time.timeZone ?? "provider timezone"})`
}
function stateLabel(action: CalendarReviewedAction) {
  return ({ reviewed: "Ready for confirmation", dispatching: "Result pending", unknown: "Result unconfirmed", confirmed: "Confirmed in Google Calendar", rejected: "Change rejected", canceled: "Canceled before dispatch" })[action.state]
}
function actionLink(value: string | null | undefined) {
  try { const url = new URL(value ?? ""); return url.protocol === "https:" && !url.username && !url.password && ["calendar.google.com", "www.google.com"].includes(url.hostname) ? url.toString() : null }
  catch { return null }
}

export function CalendarEventWorkbench({ summary, onDirtyChange }: { summary: CalendarSummary; onDirtyChange?: (dirty: boolean) => void }) {
  const work = useCalendarWorkbench(summary)
  const id = useId()
  const [calendarId, setCalendarId] = useState(summary.selectedCalendars[0]?.id ?? "")
  const [from, setFrom] = useState(() => new Date().toISOString())
  const [to, setTo] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString())
  const [title, setTitle] = useState("")
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [zone, setZone] = useState(summary.timeZone)
  const [allDay, setAllDay] = useState(false)
  const [participants, setParticipants] = useState("")
  const [recurrence, setRecurrence] = useState("")
  const [editing, setEditing] = useState<WorkbenchEvent | null>(null)
  const [dirty, setDirty] = useState(false)
  const [shown, setShown] = useState(20)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const events = work.events?.calendars.flatMap((calendar) => calendar.status === "complete" ? calendar.events ?? [] : []) ?? []
  const review = work.review
  const unresolved = work.actions.some((action) => action.state === "unknown" || action.state === "dispatching")
  const draftBlocked = work.pending || unresolved

  useEffect(() => {
    setTitle(""); setStart(""); setEnd(""); setParticipants(""); setRecurrence(""); setEditing(null); setDirty(false); setFieldError(null)
  }, [work.privacyEpoch])
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false) }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  function changed() { setDirty(true); setFieldError(null); work.invalidateReview() }
  function resetDraft() {
    setTitle(""); setStart(""); setEnd(""); setAllDay(false); setParticipants(""); setRecurrence(""); setEditing(null); setDirty(false); setFieldError(null); work.invalidateReview()
  }
  function edit(event: WorkbenchEvent) {
    if (dirty && !window.confirm("Discard the unsaved calendar draft?")) return
    setParticipants(""); setRecurrence("")
    setEditing(event); setTitle(event.summary ?? ""); setStart(event.start.date ?? event.start.dateTime ?? ""); setEnd(event.end.date ?? event.end.dateTime ?? "")
    setAllDay(Boolean(event.start.date)); setZone(event.start.timeZone ?? summary.timeZone); setDirty(false); setFieldError(null); work.invalidateReview()
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draftBlocked) return
    const form = event.currentTarget
    if (!title.trim() || !start.trim() || !end.trim()) {
      setFieldError("Enter a title, start and end before review.")
      const firstEmpty = Array.from(form.querySelectorAll<HTMLInputElement>("input[required]")).find((input) => !input.value.trim())
      firstEmpty?.focus(); return
    }
    const validTime = (value: string) => Number.isFinite(Date.parse(value)) && (allDay
      ? /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value).toISOString().slice(0, 10) === value
      : /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    const invalidTime = !validTime(start.trim()) ? "event-start" : !validTime(end.trim()) || Date.parse(end) <= Date.parse(start) ? "event-end" : null
    if (invalidTime) {
      setFieldError(allDay ? "Enter valid dates with the exclusive end after the start." : "Enter valid timestamps with UTC offsets and an end after the start.")
      ;(form.elements.namedItem(invalidTime) as HTMLInputElement | null)?.focus(); return
    }
    if (!allDay) {
      try { new Intl.DateTimeFormat("en", { timeZone: zone.trim() }).format() }
      catch { setFieldError("Enter a valid IANA timezone, such as America/New_York."); (form.elements.namedItem("event-timezone") as HTMLInputElement | null)?.focus(); return }
    }
    const patch: CalendarEventPatch = { summary: title.trim() }
    const startTime = allDay ? { date: start.trim() } : { dateTime: start.trim(), timeZone: zone.trim() }
    const endTime = allDay ? { date: end.trim() } : { dateTime: end.trim(), timeZone: zone.trim() }
    if (!editing || start !== (editing.start.date ?? editing.start.dateTime) || end !== (editing.end.date ?? editing.end.dateTime) || allDay !== Boolean(editing.start.date) || (!allDay && zone !== (editing.start.timeZone ?? summary.timeZone))) {
      patch.start = startTime; patch.end = endTime
    }
    if (!editing) {
      patch.attendees = participants.split(/[;,\n]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email }))
      if (recurrence.trim()) patch.recurrence = [recurrence.trim()]
    }
    const scope = editing
      ? editing.recurringEventId ? "instance" : editing.recurrence?.length ? "series" : "event"
      : recurrence.trim() ? "series" : "event"
    void work.prepare({ kind: editing ? "update" : "create", calendarId, ...(editing ? { eventId: editing.id, expectedEtag: editing.etag } : {}), scope, patch })
  }
  const spinner = work.pending ? <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null
  const query = { calendarId, from, to, timeZone: zone }
  const link = actionLink(review?.result?.receipt?.htmlLink)

  if (!summary.enabled || !summary.selectedCalendars.length) return <p className="text-muted-foreground text-sm">Turn on sync and select a calendar to read or review events.</p>
  return (
    <section className="grid min-w-0 gap-3 border-t pt-3" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-sm font-medium">Events and availability</h3>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-calendar`}>Calendar</Label>
        <Select value={calendarId} disabled={draftBlocked} onValueChange={(value) => { if (dirty && !window.confirm("Discard the unsaved calendar draft?")) return; resetDraft(); work.clearRead(); setCalendarId(value) }}><SelectTrigger id={`${id}-calendar`} aria-label="Event calendar" className="min-h-11 w-full"><SelectValue /></SelectTrigger><SelectContent>
          {summary.selectedCalendars.map((calendar) => <SelectItem key={calendar.id} value={calendar.id}>{calendar.name}</SelectItem>)}
        </SelectContent></Select>
        <Label htmlFor={`${id}-from`}>Read from (with UTC offset)</Label>
        <Input id={`${id}-from`} name="calendar-from" value={from} disabled={work.pending} onChange={(event) => { work.clearRead(); setFrom(event.target.value) }} autoComplete="off" className="text-base" />
        <Label htmlFor={`${id}-to`}>Read until (with UTC offset)</Label>
        <Input id={`${id}-to`} name="calendar-to" value={to} disabled={work.pending} onChange={(event) => { work.clearRead(); setTo(event.target.value) }} autoComplete="off" className="text-base" />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" disabled={work.pending} onClick={() => { setShown(20); void work.read("live-events", query) }}>{spinner}Read current events</Button>
          <Button variant="outline" className="min-h-11" disabled={work.pending} onClick={() => void work.read("availability", query)}>{spinner}Check availability</Button>
        </div>
      </div>
      {work.error ? <Alert variant="destructive" role="alert"><AlertDescription>{work.error}</AlertDescription></Alert> : null}
      {work.events ? <div className="grid gap-2" aria-live="polite">
        <p className="text-muted-foreground text-xs">Read from Google at {new Date(work.events.checkedAt).toLocaleString()}. {work.events.complete ? "Complete for the requested range." : "Some calendars could not be read."}</p>
        <p className="text-muted-foreground break-words text-xs">Range: {work.events.from} – {work.events.to} ({work.events.timeZone})</p>
        {work.events.calendars.filter((calendar) => calendar.status !== "complete").map((calendar) => <p className="text-destructive text-sm" key={calendar.calendarId}>Calendar unavailable. Refresh or check its permissions.</p>)}
        {!events.length && work.events.complete ? <p className="text-sm">No events in this range.</p> : null}
        {events.slice(shown - 20, shown).map((event) => <div key={event.id} className="flex min-w-0 items-start justify-between gap-2 rounded-md border p-2">
          <div className="min-w-0 break-words text-sm"><p className="font-medium">{event.summary || "Untitled event"}</p><p className="text-muted-foreground text-xs">{eventLabel(event, zone)}{event.recurringEventId ? " · Recurring instance" : event.recurrence?.length ? " · Recurring series" : ""}</p></div>
          <Button variant="outline" className="min-h-11 shrink-0" disabled={draftBlocked || event.status === "cancelled"} onClick={() => edit(event)}>Edit</Button>
        </div>)}
        <div className="flex flex-wrap items-center gap-2">{shown > 20 ? <Button variant="outline" onClick={() => setShown((value) => value - 20)}>Previous events</Button> : null}{events.length > shown ? <Button variant="outline" onClick={() => setShown((value) => value + 20)}>Next events</Button> : null}{events.length > 20 ? <p className="text-muted-foreground text-xs">Showing {shown - 19}–{Math.min(shown, events.length)} of {events.length}</p> : null}</div>
      </div> : null}
      {work.availability ? <div className="grid gap-1 text-sm" aria-live="polite">
        <p className="text-muted-foreground break-words text-xs">Checked {new Date(work.availability.checkedAt).toLocaleString()}: {work.availability.from} – {work.availability.to} ({work.availability.timeZone})</p>
        <p>{work.availability.complete ? "Availability checked" : "Availability incomplete"}</p>
        {work.availability.calendars.map((calendar) => <div key={calendar.calendarId}>{calendar.status !== "complete" ? "Availability could not be verified." : calendar.busy?.length ? calendar.busy.slice(0, 20).map((busy, index) => <p key={index} className="break-words text-xs">Busy: {formatTime({ dateTime: busy.start, timeZone: zone })} – {formatTime({ dateTime: busy.end, timeZone: zone })}</p>) : "No busy intervals reported in this range."}</div>)}
        <p className="text-muted-foreground text-xs">Up to 20 busy intervals shown per calendar. Availability can change; this does not reserve a time.</p>
      </div> : null}
      {unresolved ? <p role="status" className="text-sm">Check the pending event result below before reviewing another change.</p> : null}
      <form onSubmit={submit} noValidate className="grid gap-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-medium">{editing ? "Edit event" : "New event"}</h4>{editing || dirty ? <Button type="button" variant="ghost" disabled={draftBlocked} onClick={() => { if (!dirty || window.confirm("Discard the unsaved calendar draft?")) resetDraft() }}>New draft</Button> : null}</div>
        <Label htmlFor={`${id}-title`}>Event title</Label>
        <Input id={`${id}-title`} name="event-title" required value={title} disabled={draftBlocked} autoComplete="off" onChange={(event) => { changed(); setTitle(event.target.value) }} className="text-base" />
        <div className="flex min-h-11 items-center gap-2"><Checkbox id={`${id}-all-day`} checked={allDay} disabled={draftBlocked} onCheckedChange={(value) => { changed(); setAllDay(value === true) }} /><Label htmlFor={`${id}-all-day`} className="min-h-11 flex items-center">All day</Label></div>
        <Label htmlFor={`${id}-start`}>{allDay ? "Start date" : "Starts at (with UTC offset)"}</Label>
        <Input id={`${id}-start`} name="event-start" required type={allDay ? "date" : "text"} value={start} disabled={draftBlocked} autoComplete="off" placeholder={allDay ? undefined : "2026-11-20T09:00:00-05:00…"} onChange={(event) => { changed(); setStart(event.target.value) }} className="text-base" />
        <Label htmlFor={`${id}-end`}>{allDay ? "End date (exclusive)" : "Ends at (with UTC offset)"}</Label>
        <Input id={`${id}-end`} name="event-end" required type={allDay ? "date" : "text"} value={end} disabled={draftBlocked} autoComplete="off" placeholder={allDay ? undefined : "2026-11-20T10:00:00-05:00…"} onChange={(event) => { changed(); setEnd(event.target.value) }} className="text-base" />
        {!allDay ? <><Label htmlFor={`${id}-zone`}>Timezone</Label><Input id={`${id}-zone`} name="event-timezone" value={zone} disabled={draftBlocked} autoComplete="off" onChange={(event) => { changed(); setZone(event.target.value) }} className="text-base" /></> : null}
        {!editing ? <><Label htmlFor={`${id}-participants`}>Participant emails (optional)</Label><Input id={`${id}-participants`} name="event-participants" value={participants} disabled={draftBlocked} autoComplete="off" spellCheck={false} onChange={(event) => { changed(); setParticipants(event.target.value) }} className="text-base" /><Label htmlFor={`${id}-recurrence`}>Recurrence rule (optional)</Label><Input id={`${id}-recurrence`} name="event-recurrence" value={recurrence} disabled={draftBlocked} autoComplete="off" spellCheck={false} placeholder="RRULE:FREQ=WEEKLY;COUNT=4…" onChange={(event) => { changed(); setRecurrence(event.target.value) }} className="text-base" /></> : <p className="text-muted-foreground break-words text-xs">Participants and recurrence are preserved. {editing.attendees?.map((attendee) => attendee.email ?? attendee.displayName).filter(Boolean).join(", ")}{editing.attendeesOmitted ? " Some participants are not shown by Google." : ""}</p>}
        {fieldError ? <p role="alert" className="text-destructive text-sm">{fieldError}</p> : null}
        <Button type="submit" disabled={draftBlocked} className="min-h-11">{spinner}Review event</Button>
      </form>
      {review ? <div className="grid gap-2 rounded-md border p-3 text-sm" aria-live="polite">
        <h4 className="font-medium">{stateLabel(review)}</h4>
        <p className="break-words">{review.payload.patch.summary ?? "Existing event"}</p>
        <p className="break-words text-xs">{summary.selectedCalendars.find((calendar) => calendar.id === review.payload.calendarId)?.name ?? review.payload.calendarId} · {review.payload.kind === "create" ? "Create" : "Update"} · {review.payload.scope === "series" ? "Whole recurring series" : review.payload.scope === "instance" ? "Only this instance" : "Single event"}</p>
        {review.payload.patch.description !== undefined ? <p className="min-w-0 whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">Description: {review.payload.patch.description || "Clear description"}</p> : null}
        {review.payload.patch.location !== undefined ? <p className="min-w-0 whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">Location: {review.payload.patch.location || "Clear location"}</p> : null}
        <p className="break-words text-xs">Start: {formatTime(review.payload.patch.start ?? review.payload.baseline?.start)}</p><p className="break-words text-xs">End: {formatTime(review.payload.patch.end ?? review.payload.baseline?.end)}</p>
        {review.payload.patch.attendees?.length ? <p className="break-words text-xs">Participants: {review.payload.patch.attendees.map((person) => person.email).join(", ")}</p> : null}
        {review.payload.kind === "update" ? <p className="break-words text-xs">Participants preserved: {review.payload.baseline?.attendees?.map((person) => person.email ?? person.displayName).filter(Boolean).join(", ") || "None shown"}{review.payload.baseline?.attendeesOmitted ? ". Google has not shown the full participant list." : ""}</p> : null}
        {(review.payload.patch.recurrence ?? review.payload.baseline?.recurrence)?.map((rule) => <p className="break-words text-xs" key={rule}>{rule}</p>)}
        <p className="text-xs">Google will notify all participants. Unreviewed event fields stay unchanged.</p>
        {review.state === "reviewed" ? <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={work.pending} onClick={() => { setDirty(false); void work.act(review, "execute") }}>{spinner}Confirm event</Button><Button variant="outline" className="min-h-11" disabled={work.pending} onClick={() => { setDirty(false); void work.act(review, "cancel") }}>Cancel review</Button></div> : null}
        {review.state === "unknown" || review.state === "dispatching" ? <><p className="text-xs">Google may have applied this change. Check its result; do not create a replacement.</p><Button variant="outline" className="min-h-11" disabled={work.pending} onClick={() => void work.act(review, "reconcile")}>{spinner}Check result</Button></> : null}
        {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Open confirmed event in Google Calendar</a> : null}
        {review.result?.code ? <p className="text-muted-foreground text-xs">{review.state === "rejected" ? "Refresh the event and review a new change." : "The provider result still needs verification."}</p> : null}
      </div> : null}
      <div className="grid gap-2 border-t pt-3"><div className="flex items-center justify-between gap-2"><h4 className="text-sm font-medium">Recent event reviews</h4><Button variant="ghost" disabled={work.pending} onClick={() => void work.refreshActions()}>Refresh reviews</Button></div>
        {!work.actions.length ? <p className="text-muted-foreground text-xs">No saved reviews available.</p> : work.actions.map((action) => <Button key={action.operationId} variant="outline" className="min-h-11 h-auto justify-start whitespace-normal text-left" disabled={work.pending} onClick={() => void work.reopen(action)}>{action.payload.patch.summary ?? "Event"} · {stateLabel(action)}</Button>)}
      </div>
    </section>
  )
}
