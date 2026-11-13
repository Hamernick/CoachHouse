import { useState } from "react"
import { createRoot } from "react-dom/client"
import { useGoogleCalendarController } from "../../../src/features/google-calendar/hooks/use-google-calendar-controller"
import { GoogleCalendarDialog } from "../../../src/features/google-calendar/components/google-calendar-dialog"
import { CalendarEventWorkbench } from "../../../src/features/google-calendar/components/calendar-event-workbench"
import { Button } from "../../../src/components/ui/button"
import type { CalendarSummary } from "../../../src/features/google-calendar/types"
import "../../../src/app/globals.css"
const initial: CalendarSummary = { activeOrgId: "11111111-1111-4111-8111-111111111111", configured: true, connected: true, enabled: true, status: "connected", email: "owner@example.test", selectedCalendars: [{ id: "personal@example.test", name: "Personal calendar", timeZone: "America/New_York" }], exportOrgId: null, canExport: false, timeZone: "America/New_York", lastSyncedAt: null, error: null, syncing: false }
function ConnectedDialogFixture() {
  const controller = useGoogleCalendarController()
  const [open, setOpen] = useState(true)
  return <GoogleCalendarDialog open={open} onOpenChange={setOpen} controller={controller} />
}
function Fixture() {
  const [summary, setSummary] = useState(initial)
  const [open, setOpen] = useState(true)
  if (new URLSearchParams(window.location.search).has("controller")) return <ConnectedDialogFixture />
  if (new URLSearchParams(window.location.search).has("dialog")) return <GoogleCalendarDialog open={open} onOpenChange={setOpen} controller={{ summary, error: null, pending: false, refresh: async () => {}, perform: async () => true }} />
  return <main className="mx-auto w-full max-w-lg p-4"><h1 className="text-lg font-medium">Calendar review acceptance</h1><Button variant="outline" onClick={() => setSummary({ ...initial, activeOrgId: "22222222-2222-4222-8222-222222222222", email: "other@example.test" })}>Switch workspace</Button><CalendarEventWorkbench key={summary.activeOrgId} summary={summary} /></main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
