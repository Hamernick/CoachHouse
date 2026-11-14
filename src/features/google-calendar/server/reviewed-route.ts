import "server-only"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route"
import { resolveActiveOrganization } from "@/lib/organization/active-org"
import { CalendarError } from "../types"
import { calendarConfig } from "./config"
import { cancelCalendarAction, executeCalendarAction, prepareCalendarAction, readCalendarActions, reconcileCalendarAction } from "./reviewed-events"

const commandSchema = z.object({
  command: z.enum(["prepare", "execute", "cancel", "reconcile"]),
  expectedOrgId: z.string().uuid(), operationId: z.string().uuid().optional(),
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/).optional(), input: z.unknown().optional(),
}).strict()
async function handle(request: NextRequest, operationId?: string) {
  const cookies = new NextResponse()
  let response: NextResponse
  try {
    if (!["GET", "POST"].includes(request.method)) throw new CalendarError("invalid", 405)
    if (request.method === "POST" && request.headers.get("origin") !== request.nextUrl.origin) throw new CalendarError("forbidden", 403)
    if (operationId && !z.string().uuid().safeParse(operationId).success) throw new CalendarError("invalid", 400)
    const supabase = createSupabaseRouteHandlerClient(request, cookies)
    const resolve = async () => {
      const { data: { user }, error } = await supabase.auth.getUser()
      if (error || !user) throw new CalendarError("unauthorized", 401)
      const organization = await resolveActiveOrganization(supabase, user.id)
      if (organization.supportAccess) throw new CalendarError("forbidden", 403)
      return { userId: user.id, orgId: organization.orgId }
    }
    const identity = await resolve()
    calendarConfig()
    const context = { ...identity, signal: request.signal, authorize: async () => {
      const fresh = await resolve()
      if (fresh.userId !== identity.userId || fresh.orgId !== identity.orgId) throw new CalendarError("workspace_changed", 409)
    } }
    let result: unknown
    if (request.method === "GET") {
      if (request.nextUrl.searchParams.get("expectedOrgId") !== identity.orgId) throw new CalendarError("workspace_changed", 409)
      const data = await readCalendarActions(context, operationId)
      result = operationId ? { action: data } : { actions: data }
    } else {
      const text = await request.text()
      if (Buffer.byteLength(text) > 128 * 1024) throw new CalendarError("invalid", 413)
      let body: unknown
      try { body = JSON.parse(text) } catch { throw new CalendarError("invalid", 400) }
      const parsed = commandSchema.safeParse(body)
      if (!parsed.success) throw new CalendarError("invalid", 400)
      const command = parsed.data
      if (command.expectedOrgId !== identity.orgId) throw new CalendarError("workspace_changed", 409)
      if (command.command === "prepare") {
        if (operationId || !command.operationId || command.payloadHash) throw new CalendarError("invalid", 400)
        result = { action: await prepareCalendarAction(context, command.operationId, command.input) }
      } else {
        if (!operationId || !command.payloadHash || command.input !== undefined || command.operationId) throw new CalendarError("invalid", 400)
        const run = command.command === "execute" ? executeCalendarAction : command.command === "cancel" ? cancelCalendarAction : reconcileCalendarAction
        result = { action: await run(context, operationId, command.payloadHash) }
      }
    }
    // POST responses also disclose saved payloads/receipts, including terminal replays.
    if (request.method === "POST") {
      const saved = (result as { action: { operationId: string } }).action
      result = { action: await readCalendarActions(context, saved.operationId) }
    }
    response = NextResponse.json(result, { headers: { "cache-control": "no-store" } })
  } catch (error) {
    const failure = error instanceof CalendarError ? error : new CalendarError("provider_unavailable", 503)
    response = NextResponse.json({ code: failure.code }, { status: failure.status, headers: { "cache-control": "no-store" } })
  }
  cookies.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
  return response
}
export const calendarActionCollection = (request: NextRequest) => handle(request)
export const calendarActionItem = async (request: NextRequest, context: { params: Promise<{ operationId: string }> }) => handle(request, (await context.params).operationId)
