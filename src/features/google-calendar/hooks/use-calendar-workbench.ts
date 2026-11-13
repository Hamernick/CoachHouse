"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { CalendarSummary } from "../types"
import type { CalendarReviewInput, CalendarReviewedAction } from "../reviewed-types"
import { calendarErrorMessage } from "../lib"

export type WorkbenchEvent = {
  id: string; etag: string; summary?: string; description?: string; location?: string
  status: string; start: { date?: string; dateTime?: string; timeZone?: string }
  end: { date?: string; dateTime?: string; timeZone?: string }; recurrence?: string[]
  recurringEventId?: string; originalStartTime?: { date?: string; dateTime?: string; timeZone?: string }
  attendees?: { email?: string; displayName?: string; responseStatus?: string }[]; attendeesOmitted?: boolean
}
type ReadQuery = { calendarId: string; from: string; to: string; timeZone: string }
export type LiveResult = { complete: boolean; checkedAt: string; from: string; to: string; timeZone: string; calendars: (
  { calendarId: string; status: "complete"; events?: WorkbenchEvent[]; busy?: { start: string; end: string }[] }
  | { calendarId: string; status: "unavailable"; code: string }
)[] }
const ACCESS_LOSS = new Set(["unauthorized", "forbidden", "reconnect_required", "connection_changed", "workspace_changed", "calendar_unavailable", "access_lost"])
const PREFIX = "/api/integrations/google-calendar"
const ERROR_MESSAGES: Record<string, string> = {
  availability_permission_required: "This connection does not have permission to check availability.",
  write_permission_required: "This connection does not have permission to change events.",
  connection_changed: "Your connection changed. Refresh and review again.",
  google_412: "This event changed in Google Calendar. Refresh and review again.",
  conflict: "This event or review changed. Refresh and review again.",
  unsupported: "This event change is not supported. Your existing event is unchanged.",
  incomplete_availability: "Availability could not be verified for every calendar.",
  incomplete_events: "The complete event list could not be verified.",
  invalid: "Check the title, dates, timezone, participants and recurrence rule.",
}
function errorText(error: unknown) {
  if (error instanceof Error) return ERROR_MESSAGES[error.message] ?? calendarErrorMessage(error.message)
  return "Calendar could not be reached. Refresh to check the result."
}

export function useCalendarWorkbench(summary: CalendarSummary) {
  const scope = [summary.activeOrgId, summary.email, summary.enabled, summary.status, ...summary.selectedCalendars.map((item) => item.id)].join("|")
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const generation = useRef(0)
  const requests = useRef(new Set<AbortController>())
  const busy = useRef(false)
  const intent = useRef<{ key: string; operationId: string } | null>(null)
  const [privacyEpoch, setPrivacyEpoch] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [events, setEvents] = useState<LiveResult | null>(null)
  const [availability, setAvailability] = useState<LiveResult | null>(null)
  const [actions, setActions] = useState<CalendarReviewedAction[]>([])
  const [review, setReview] = useState<CalendarReviewedAction | null>(null)

  const request = useCallback(async <T,>(path: string, body?: object): Promise<T> => {
    const controller = new AbortController()
    requests.current.add(controller)
    try {
      const response = await fetch(PREFIX + path, {
        method: body ? "POST" : "GET", cache: "no-store", signal: controller.signal,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const value = await response.json()
      if (!response.ok) throw new Error(typeof value?.code === "string" ? value.code : "provider_unavailable")
      return value as T
    } finally { requests.current.delete(controller) }
  }, [])
  const update = useCallback((action: CalendarReviewedAction) => {
    setActions((current) => [action, ...current.filter((item) => item.operationId !== action.operationId)].slice(0, 20))
  }, [])
  const perform = useCallback(async (work: (current: () => boolean) => Promise<void>) => {
    if (busy.current) return
    const startedScope = scopeRef.current
    const startedGeneration = generation.current
    busy.current = true; setPending(true); setError(null)
    const current = () => scopeRef.current === startedScope && generation.current === startedGeneration
    try { await work(current) }
    catch (failure) {
      if (current() && !(failure instanceof Error && failure.name === "AbortError")) {
        if (failure instanceof Error && ACCESS_LOSS.has(failure.message)) {
          setEvents(null); setAvailability(null); setActions([]); setReview(null); intent.current = null; setPrivacyEpoch((value) => value + 1)
        }
        setError(errorText(failure))
      }
    }
    finally { if (current()) { busy.current = false; setPending(false) } }
  }, [])
  const refreshActions = useCallback(() => perform(async (current) => {
    const result = await request<{ actions: CalendarReviewedAction[] }>("/actions?" + new URLSearchParams({ expectedOrgId: summary.activeOrgId }))
    if (current()) setActions(result.actions)
  }), [perform, request, summary.activeOrgId])

  useEffect(() => {
    generation.current += 1
    setEvents(null); setAvailability(null); setActions([]); setReview(null); setError(null)
    setPending(false); busy.current = false; intent.current = null
    if (summary.enabled && summary.connected) void refreshActions()
    const activeRequests = requests.current
    return () => { generation.current += 1; activeRequests.forEach((controller) => controller.abort()); activeRequests.clear() }
  }, [scope, refreshActions, summary.enabled, summary.connected])

  function clearRead() { setEvents(null); setAvailability(null); setReview(null) }
  function invalidateReview() { setReview(null); setError(null) }
  function read(kind: "live-events" | "availability", query: ReadQuery) {
    return perform(async (current) => {
      if (kind === "live-events") setEvents(null)
      else setAvailability(null)
      const result = await request<LiveResult>("/" + kind + "?" + new URLSearchParams(query))
      if (current()) { if (kind === "live-events") setEvents(result); else setAvailability(result) }
    })
  }
  function prepare(input: CalendarReviewInput) {
    return perform(async (current) => {
      const key = JSON.stringify(input)
      if (intent.current?.key !== key) intent.current = { key, operationId: crypto.randomUUID() }
      const result = await request<{ action: CalendarReviewedAction }>("/actions", { command: "prepare", operationId: intent.current.operationId, expectedOrgId: summary.activeOrgId, input })
      if (current()) { setReview(result.action); update(result.action) }
    })
  }
  function act(action: CalendarReviewedAction, command: "execute" | "cancel" | "reconcile") {
    return perform(async (current) => {
      try {
        const result = await request<{ action: CalendarReviewedAction }>("/actions/" + encodeURIComponent(action.operationId), { command, expectedOrgId: summary.activeOrgId, payloadHash: action.payloadHash })
        if (current()) { setReview(result.action); update(result.action); if (result.action.state === "canceled") intent.current = null }
      } catch (failure) {
        if (failure instanceof Error && ACCESS_LOSS.has(failure.message)) throw failure
        if (current() && command === "execute") {
          const uncertain = { ...action, state: "unknown" as const }
          setReview(uncertain); update(uncertain)
          setError("The event result is unconfirmed. Check the result before creating another event.")
          return
        }
        throw failure
      }
    })
  }
  function reopen(action: CalendarReviewedAction) {
    return perform(async (current) => {
      const result = await request<{ action: CalendarReviewedAction }>("/actions/" + encodeURIComponent(action.operationId) + "?" + new URLSearchParams({ expectedOrgId: summary.activeOrgId }))
      if (current()) { setReview(result.action); update(result.action) }
    })
  }
  return { pending, privacyEpoch, error, events, availability, actions, review, invalidateReview, clearRead, read, prepare, act, reopen, refreshActions }
}
