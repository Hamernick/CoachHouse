import { expect, test, type Page } from "@playwright/test"
import type { CalendarReviewedAction, CalendarReviewInput } from "../../../src/features/google-calendar/reviewed-types"
import type { WorkbenchEvent } from "../../../src/features/google-calendar/hooks/use-calendar-workbench"

const orgId = "11111111-1111-4111-8111-111111111111"
const calendarId = "personal@example.test"
const event = { id: "existing-event", etag: '"etag-before"', status: "confirmed", summary: "Existing series", start: { dateTime: "2026-11-20T09:00:00-05:00", timeZone: "America/New_York" }, end: { dateTime: "2026-11-20T10:00:00-05:00", timeZone: "America/New_York" }, recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"], attendees: [{ email: "guest@example.test", responseStatus: "accepted" }] }
async function mockApi(page: Page, options: { unknown?: boolean; rejected?: boolean; delayRead?: boolean; revokedExecute?: boolean; event?: WorkbenchEvent } = {}) {
  const selectedEvent = options.event ?? event
  const actions = new Map<string, CalendarReviewedAction>()
  const prepared: CalendarReviewInput[] = []
  const connectBodies: unknown[] = []
  let dispatches = 0
  let reconciles = 0
  await page.route("**/api/integrations/google-calendar/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.split("/google-calendar/")[1]
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
    if (path === "connection") return json({ activeOrgId: orgId, configured: true, connected: true, enabled: true, status: "connected", email: "owner@example.test", selectedCalendars: [{ id: calendarId, name: "Personal calendar", timeZone: "America/New_York" }], exportOrgId: null, canExport: false, timeZone: "America/New_York", lastSyncedAt: null, error: null, syncing: false })
    if (path === "connect") { connectBodies.push(request.postDataJSON()); return json({ code: "provider_unavailable" }, 503) }
    if (path === "calendars") return json({ calendars: [{ id: calendarId, name: "Personal calendar", timeZone: "America/New_York" }] })
    if (path === "live-events") {
      if (options.delayRead) await new Promise((resolve) => setTimeout(resolve, 700))
      return json({ complete: true, checkedAt: "2026-11-13T17:00:00Z", from: url.searchParams.get("from"), to: url.searchParams.get("to"), timeZone: url.searchParams.get("timeZone"), calendars: [{ calendarId, status: "complete", events: [selectedEvent] }] })
    }
    if (path === "availability") return json({ code: "availability_permission_required" }, 403)
    if (path === "actions" && request.method() === "GET") return json({ actions: url.searchParams.get("expectedOrgId") === orgId ? [...actions.values()] : [] })
    if (path === "actions" && request.method() === "POST") {
      const body = request.postDataJSON()
      prepared.push(body.input)
      const input = body.input as CalendarReviewInput
      const action: CalendarReviewedAction = {
        operationId: body.operationId, orgId, payloadHash: `hash-${body.operationId}`, state: "reviewed", createdAt: "2026-11-13T17:00:00Z", updatedAt: "2026-11-13T17:00:00Z", result: null,
        payload: { ...input, actorId: "actor", orgId, googleSubject: "subject", connectionRevision: "revision", eventId: input.eventId ?? "created-event", expectedEtag: input.expectedEtag ?? null, operationId: body.operationId, baseline: input.kind === "update" ? { ...selectedEvent, preservationHash: "a".repeat(64) } : null, sendUpdates: "all", payloadHash: `hash-${body.operationId}` },
      }
      actions.set(action.operationId, action); return json({ action })
    }
    const operationId = path.split("/")[1]
    const action = actions.get(operationId)
    if (!action) return json({ code: "not_found" }, 404)
    if (request.method() === "GET") return json({ action })
    const body = request.postDataJSON()
    if (body.command === "cancel") { action.state = "canceled"; return json({ action }) }
    if (body.command === "execute") {
      if (options.revokedExecute) return json({ code: "reconnect_required" }, 409)
      dispatches++
      action.state = options.unknown ? "unknown" : options.rejected ? "rejected" : "confirmed"
    } else if (body.command === "reconcile") { reconciles++; action.state = "confirmed" }
    action.result = action.state === "confirmed" ? { state: "confirmed", receipt: { eventId: action.payload.eventId, calendarId, etag: '"etag-after"', htmlLink: "https://calendar.google.com/calendar/event?eid=confirmed", confirmedAt: "2026-11-13T17:00:01Z" } } : { state: action.state === "rejected" ? "rejected" : "unknown", code: options.rejected ? "google_412" : "provider_unavailable" }
    actions.set(operationId, action)
    return json({ action })
  })
  return { actions, prepared, connectBodies, counts: () => ({ dispatches, reconciles }) }
}
async function fillDraft(page: Page, title = "Reviewed event") {
  await page.getByLabel("Event title", { exact: true }).fill(title)
  await page.getByLabel("Starts at (with UTC offset)", { exact: true }).fill("2026-11-20T09:00:00-05:00")
  await page.getByLabel("Ends at (with UTC offset)", { exact: true }).fill("2026-11-20T10:00:00-05:00")
}

test("review, explicit confirmation and reload preserve one event receipt", async ({ page }) => {
  const api = await mockApi(page)
  await page.goto("/")
  await fillDraft(page)
  await page.getByLabel("Participant emails (optional)").fill("guest@example.test")
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByText("Ready for confirmation", { exact: true })).toBeVisible()
  await expect(page.getByText("Google will notify all participants.", { exact: false })).toBeVisible()
  expect(api.counts().dispatches).toBe(0)
  await page.getByRole("button", { name: "Confirm event", exact: true }).click()
  await expect(page.getByRole("link", { name: "Open confirmed event in Google Calendar" })).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: "Reviewed event · Confirmed in Google Calendar" }).click()
  await expect(page.getByRole("link", { name: "Open confirmed event in Google Calendar" })).toBeVisible()
  expect(api.counts().dispatches).toBe(1)
  expect(api.actions.size).toBe(1)
})

test("editing after review removes confirmation and creates a fresh reviewed intent", async ({ page }) => {
  const api = await mockApi(page)
  await page.goto("/"); await fillDraft(page)
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
  await page.getByLabel("Event title", { exact: true }).fill("Revised event")
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
  expect(api.actions.size).toBe(2)
  expect(api.prepared.map((input) => input.patch.summary)).toEqual(["Reviewed event", "Revised event"])
  expect(api.counts().dispatches).toBe(0)
})

test("unknown result survives reload and reconciles without a second dispatch", async ({ page }) => {
  const api = await mockApi(page, { unknown: true })
  await page.goto("/"); await fillDraft(page)
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await page.getByRole("button", { name: "Confirm event", exact: true }).click()
  await expect(page.getByRole("button", { name: "Check result", exact: true })).toBeVisible()
  await expect(page.getByLabel("Event title", { exact: true })).toBeDisabled()
  await page.reload()
  await page.getByRole("button", { name: "Reviewed event · Result unconfirmed" }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Check result", exact: true }).click()
  await expect(page.getByRole("link", { name: "Open confirmed event in Google Calendar" })).toBeVisible()
  expect(api.counts()).toEqual({ dispatches: 1, reconciles: 1 })
})

test("title update binds series identity and preserves participants and recurrence", async ({ page }) => {
  const api = await mockApi(page, { rejected: true })
  await page.goto("/")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByLabel("Event title", { exact: true }).fill("Renamed series")
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByText("Whole recurring series", { exact: false })).toBeVisible()
  expect(api.prepared[0]).toEqual({ kind: "update", calendarId, eventId: "existing-event", expectedEtag: '"etag-before"', scope: "series", patch: { summary: "Renamed series" } })
  await page.getByRole("button", { name: "Confirm event", exact: true }).click()
  await expect(page.getByText("Change rejected", { exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Open confirmed event in Google Calendar" })).toHaveCount(0)
  expect(api.counts().dispatches).toBe(1)
})

for (const selected of [
  { scope: "event", label: "Single event", event: { ...event, recurrence: undefined } },
  { scope: "series", label: "Whole recurring series", event },
  { scope: "instance", label: "Only this instance", event: { ...event, recurrence: undefined, recurringEventId: "parent-series", originalStartTime: event.start } },
] as const) {
  test(`discarded recurring draft cannot change selected ${selected.scope} review scope`, async ({ page }) => {
    const api = await mockApi(page, { event: selected.event })
    await page.goto("/")
    await fillDraft(page, "Discarded draft")
    await page.getByLabel("Participant emails (optional)").fill("discarded@example.test")
    await page.getByLabel("Recurrence rule (optional)").fill("RRULE:FREQ=DAILY;COUNT=2")
    await page.getByRole("button", { name: "Read current events", exact: true }).click()
    page.once("dialog", (dialog) => dialog.accept())
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await expect(page.getByLabel("Event title", { exact: true })).toHaveValue(event.summary)
    await page.getByLabel("Event title", { exact: true }).fill("Renamed selected event")
    await page.getByRole("button", { name: "Review event", exact: true }).click()
    await expect(page.getByText("Ready for confirmation", { exact: true })).toBeVisible()
    await expect(page.getByText(selected.label, { exact: false })).toBeVisible()
    expect(api.prepared).toEqual([{ kind: "update", calendarId, eventId: event.id, expectedEtag: event.etag, scope: selected.scope, patch: { summary: "Renamed selected event" } }])
    expect(api.counts().dispatches).toBe(0)
  })
}

test("canceling discard keeps the recurring creation draft intact", async ({ page }) => {
  const api = await mockApi(page, { event: { ...event, recurrence: undefined } })
  await page.goto("/")
  await fillDraft(page, "Keep recurring draft")
  await page.getByLabel("Participant emails (optional)").fill("kept@example.test")
  await page.getByLabel("Recurrence rule (optional)").fill("RRULE:FREQ=DAILY;COUNT=2")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  page.once("dialog", (dialog) => dialog.dismiss())
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(page.getByLabel("Event title", { exact: true })).toHaveValue("Keep recurring draft")
  await expect(page.getByLabel("Participant emails (optional)")).toHaveValue("kept@example.test")
  await expect(page.getByLabel("Recurrence rule (optional)")).toHaveValue("RRULE:FREQ=DAILY;COUNT=2")
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByText("Whole recurring series", { exact: false })).toBeVisible()
  expect(api.prepared).toEqual([{ kind: "create", calendarId, scope: "series", patch: { summary: "Keep recurring draft", start: event.start, end: event.end, attendees: [{ email: "kept@example.test" }], recurrence: ["RRULE:FREQ=DAILY;COUNT=2"] } }])
  expect(api.counts().dispatches).toBe(0)
})

test("cancel before dispatch remains canceled after reopen", async ({ page }) => {
  const api = await mockApi(page)
  await page.goto("/"); await fillDraft(page)
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await page.getByRole("button", { name: "Cancel review", exact: true }).click()
  await expect(page.getByText("Canceled before dispatch", { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: "Reviewed event · Canceled before dispatch" }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toHaveCount(0)
  expect(api.counts().dispatches).toBe(0)
})

test("availability permission refusal stays explicit and workspace switch suppresses late data", async ({ page }) => {
  await mockApi(page, { delayRead: true })
  await page.goto("/")
  await page.getByRole("button", { name: "Check availability", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("does not have permission to check availability")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  await page.getByRole("button", { name: "Switch workspace", exact: true }).click()
  await page.waitForTimeout(900)
  await expect(page.getByText("Existing series", { exact: true })).toHaveCount(0)
})

test("keyboard validation and mobile layout stay usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  await page.goto("/")
  await page.getByRole("button", { name: "Review event", exact: true }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("alert")).toContainText("Enter a title")
  await expect(page.getByLabel("Event title", { exact: true })).toBeFocused()
  await fillDraft(page)
  await page.getByLabel("Event title", { exact: true }).press("Enter")
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: "test-results/p06-calendar/mobile-review.png", fullPage: true })
})


test("existing Calendar dialog keeps settings and protects an unsaved event draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  await page.goto("/?dialog=1")
  await expect(page.getByRole("dialog", { name: "Google Calendar", exact: true })).toBeVisible()
  await expect(page.getByText("Calendars to display", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Sync now", exact: true })).toBeAttached()
  await fillDraft(page)
  page.once("dialog", (dialog) => dialog.dismiss())
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Google Calendar", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: "test-results/p06-calendar/dialog-mobile-review.png", fullPage: true })
})


test("returned coverage stays bound to the requested range", async ({ page }) => {
  await mockApi(page, { delayRead: true })
  await page.goto("/")
  await page.getByLabel("Read from (with UTC offset)").fill("2026-11-01T00:00:00-04:00")
  await page.getByLabel("Read until (with UTC offset)").fill("2026-11-03T00:00:00-05:00")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  await expect(page.getByLabel("Read from (with UTC offset)")).toBeDisabled()
  await expect(page.getByLabel("Read until (with UTC offset)")).toBeDisabled()
  await expect(page.getByText("Range: 2026-11-01T00:00:00-04:00 – 2026-11-03T00:00:00-05:00 (America/New_York)", { exact: true })).toBeVisible()
  await page.getByLabel("Read from (with UTC offset)").fill("2026-11-02T00:00:00-05:00")
  await expect(page.getByText("Existing series", { exact: true })).toHaveCount(0)
})

test("revocation clears private event and review content without dispatch or replacement", async ({ page }) => {
  const api = await mockApi(page, { revokedExecute: true })
  await page.goto("/")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByLabel("Event title", { exact: true }).fill("Private renamed event")
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await page.getByRole("button", { name: "Confirm event", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Reconnect Google Calendar")
  await expect(page.getByLabel("Event title", { exact: true })).toHaveValue("")
  await expect(page.getByText("Participants and recurrence are preserved.", { exact: false })).toHaveCount(0)
  await expect(page.getByText("Existing series", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Private renamed event ·/ })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Check result", exact: true })).toHaveCount(0)
  expect(api.counts().dispatches).toBe(0)
  expect(api.actions.size).toBe(1)
})


test("permission upgrade is explicit and a canceled departure preserves the draft", async ({ page }) => {
  const api = await mockApi(page)
  await page.goto("/?controller=1")
  await expect(page.getByRole("button", { name: "Allow availability and event changes", exact: true })).toBeVisible()
  expect(api.connectBodies).toHaveLength(0)
  await fillDraft(page, "Unsaved event")
  page.once("dialog", (dialog) => dialog.dismiss())
  await page.getByRole("button", { name: "Allow availability and event changes", exact: true }).click()
  await expect(page.getByLabel("Event title", { exact: true })).toHaveValue("Unsaved event")
  expect(api.connectBodies).toHaveLength(0)
  page.once("dialog", (dialog) => dialog.accept())
  await page.getByRole("button", { name: "Allow availability and event changes", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Google Calendar could not be reached")
  expect(api.connectBodies).toEqual([{ upgrade: true }])
  await expect(page.getByLabel("Event title", { exact: true })).toHaveValue("Unsaved event")
  expect(api.counts().dispatches).toBe(0)
})


for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }, { width: 2560, height: 1440 }]) {
  test(`saved description and location are fully reviewed at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const api = await mockApi(page)
    await page.goto("/"); await fillDraft(page)
    await page.getByRole("button", { name: "Review event", exact: true }).click()
    await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
    const action = [...api.actions.values()][0]
    action.payload.patch.description = "Agenda line one\nAgenda line two <b>literal markup</b>"
    action.payload.patch.location = "Conference room " + "A".repeat(300)
    await page.reload()
    await page.getByRole("button", { name: "Reviewed event · Ready for confirmation", exact: true }).click()
    await expect(page.getByText("Description: " + action.payload.patch.description, { exact: true })).toBeVisible()
    await expect(page.getByText("Location: " + action.payload.patch.location, { exact: true })).toBeVisible()
    expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true)
    expect(api.counts().dispatches).toBe(0)
    const confirm = page.getByRole("button", { name: "Confirm event", exact: true })
    await confirm.focus(); await page.keyboard.press("Enter")
    await expect(page.getByRole("link", { name: "Open confirmed event in Google Calendar" })).toBeVisible()
    expect(api.counts().dispatches).toBe(1)
  })
}

test("saved update explicitly discloses clearing description and location", async ({ page }) => {
  const api = await mockApi(page)
  await page.goto("/")
  await page.getByRole("button", { name: "Read current events", exact: true }).click()
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByRole("button", { name: "Review event", exact: true }).click()
  await expect(page.getByRole("button", { name: "Confirm event", exact: true })).toBeVisible()
  const action = [...api.actions.values()][0]
  action.payload.patch.description = ""; action.payload.patch.location = ""
  await page.reload()
  await page.getByRole("button", { name: "Existing series · Ready for confirmation", exact: true }).click()
  await expect(page.getByText("Description: Clear description", { exact: true })).toBeVisible()
  await expect(page.getByText("Location: Clear location", { exact: true })).toBeVisible()
  await expect(page.getByText("Whole recurring series", { exact: false })).toBeVisible()
  expect(api.counts().dispatches).toBe(0)
})
