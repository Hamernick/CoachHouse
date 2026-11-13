import "server-only"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route"
import { resolveActiveOrganization } from "@/lib/organization/active-org"
import { GoogleMailError } from "../types"
import { mailStore } from "./store"
import { startMailConnection, completeMailConnection } from "./oauth"
import { mailSummary, searchMail, readMail, saveMailDraft, approveMail, sendMail, recoverMail, reopenMail, publicMailRecord } from "./service"
const id = z.uuid(), revision = z.number().int().positive(), digest = z.string().regex(/^[a-f0-9]{64}$/)
const mutationSchemas = {
  connect: z.strictObject({ organizationId: id }).transform(body => ({ ...body, operation: "connect" as const })),
  disconnect: z.strictObject({ organizationId: id }).transform(body => ({ ...body, operation: "disconnect" as const })),
  create: z.strictObject({ organizationId: id, id, draft: z.unknown() }).transform(body => ({ ...body, operation: "create" as const })),
  edit: z.strictObject({ organizationId: id, id, revision, draft: z.unknown() }).transform(body => ({ ...body, operation: "edit" as const })),
  approve: z.strictObject({ organizationId: id, id, revision }).transform(body => ({ ...body, operation: "approve" as const })),
  send: z.strictObject({ organizationId: id, id, revision, digest }).transform(body => ({ ...body, operation: "send" as const })),
  recover: z.strictObject({ organizationId: id, id }).transform(body => ({ ...body, operation: "recover" as const })),
}
async function context(request: NextRequest, cookies: NextResponse) {
  const supabase = createSupabaseRouteHandlerClient(request, cookies)
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) throw new GoogleMailError("unauthorized", 401)
  const org = await resolveActiveOrganization(supabase, user.id)
  if (org.supportAccess) throw new GoogleMailError("forbidden", 403)
  return { actorId: user.id, orgId: org.orgId }
}
async function boundedBody(request: NextRequest) {
  const maximum = 12 * 1024 * 1024
  if (Number(request.headers.get("content-length") ?? 0) > maximum || !request.body) throw new GoogleMailError("invalid_request", 413)
  const reader = request.body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break
      size += part.value.length
      if (size > maximum) { await reader.cancel(); throw new GoogleMailError("message_too_large", 413) }
      chunks.push(part.value)
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
  } finally { reader.releaseLock() }
}
function failure(error: unknown) {
  const normalized = error instanceof GoogleMailError ? error : error instanceof z.ZodError || error instanceof SyntaxError ? new GoogleMailError("invalid_request", 422) : new GoogleMailError("unavailable", 503)
  return NextResponse.json({ code: normalized.code }, { status: normalized.status, headers: { "cache-control": "no-store" } })
}
export async function mailHandler(request: NextRequest, operation: string) {
  const cookies = new NextResponse()
  let response: NextResponse
  try {
    const read = ["summary", "search", "read", "get"].includes(operation)
    if ((!read && !Object.hasOwn(mutationSchemas, operation)) || request.method !== (read ? "GET" : "POST")) throw new GoogleMailError("method_not_allowed", 405)
    if (!read && request.headers.get("origin") !== request.nextUrl.origin) throw new GoogleMailError("forbidden", 403)
    const actor = await context(request, cookies), params = request.nextUrl.searchParams
    let result: unknown
    if (read) {
      const orgId = params.get("organizationId")
      if ((operation !== "summary" && orgId !== actor.orgId) || (orgId && orgId !== actor.orgId)) throw new GoogleMailError("workspace_changed", 409)
      if (operation === "summary") result = await mailSummary(actor, params.get("cursor") ?? undefined)
      else if (operation === "search") result = await searchMail(actor, params.get("query") ?? "", params.get("pageToken") ?? undefined, request.signal)
      else if (operation === "read") result = await readMail(actor, params.get("id") ?? "", request.signal)
      else result = { record: publicMailRecord(await reopenMail(actor, id.parse(params.get("id")))) }
    } else {
      const schema = mutationSchemas[operation as keyof typeof mutationSchemas]
      const parsed = schema.safeParse(await boundedBody(request))
      if (!parsed.success) throw new GoogleMailError("invalid_request", 422)
      const body = parsed.data
      if (body.organizationId !== actor.orgId) throw new GoogleMailError("workspace_changed", 409)
      if (body.operation === "connect") result = { url: await startMailConnection(actor) }
      else if (body.operation === "disconnect") { await mailStore(actor, { op: "disconnect" }); result = { ok: true } }
      else if (body.operation === "create" && "id" in body && "draft" in body) result = { record: publicMailRecord(await saveMailDraft(actor, body.id, body.draft)) }
      else if (body.operation === "edit" && "draft" in body && "revision" in body) result = { record: publicMailRecord(await saveMailDraft(actor, body.id, body.draft, body.revision)) }
      else if (body.operation === "approve" && "revision" in body) result = { record: publicMailRecord(await approveMail(actor, body.id, body.revision)) }
      else if (body.operation === "send" && "digest" in body) result = { record: publicMailRecord(await sendMail(actor, body.id, body.revision, body.digest, request.signal)) }
      else if (body.operation === "recover" && "id" in body) result = { record: publicMailRecord(await recoverMail(actor, body.id, request.signal)) }
      else throw new GoogleMailError("invalid_request", 422)
    }
    response = NextResponse.json(result, { headers: { "cache-control": "no-store" } })
  } catch (error) { response = failure(error) }
  cookies.cookies.getAll().forEach(cookie => response.cookies.set(cookie))
  return response
}
export async function mailCallback(request: NextRequest) {
  const cookies = new NextResponse()
  let response: NextResponse
  try {
    const actor = await context(request, cookies)
    if (request.nextUrl.searchParams.has("error")) throw new GoogleMailError("authorization_denied", 403)
    await completeMailConnection(actor, request.nextUrl.searchParams.get("state") ?? "", request.nextUrl.searchParams.get("code") ?? "")
    response = NextResponse.redirect(new URL("/workspace?drawer=tools", request.url))
    response.headers.set("cache-control", "no-store")
  } catch (error) { response = failure(error) }
  cookies.cookies.getAll().forEach(cookie => response.cookies.set(cookie))
  return response
}
