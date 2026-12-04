export async function listRoadmapCalendarEvents() {
  return { events: [], orgId: null, canManageCalendar: false }
}

function unexpectedWrite() { throw new Error("Unexpected calendar write") }
export { unexpectedWrite as createRoadmapCalendarEvent, unexpectedWrite as updateRoadmapCalendarEvent, unexpectedWrite as deleteRoadmapCalendarEvent }
