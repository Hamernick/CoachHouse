import "server-only"

import { createSupabaseServerClient } from "@/lib/supabase/server"
import { readFormRequestBody } from "./form-request-body"
import { publicSharingEnabled } from "@/lib/feature-flags"
import { formCardResponsesCommandSchema, formIntakeCommandSchema } from "../lib"
import { assertFormCardScope } from "./form-card-scope"
import { formSourceCommandSchema } from "../lib/form-source"
import { FormIntakeError, runFormIntake } from "./intake-service"
import { runFormSource } from "./source-service"

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", Vary: "Cookie, Origin" }
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })
function sheetsAccess(actorId: string | null) {
  return actorId && process.env.WORKSPACE_FORM_SHEETS_EXPORT_ENABLED === "1" ? { sheetCopyActor: actorId } : {}
}

export async function handleFormIntake(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return reply({ error: "Invalid form request.", uncertain: false }, 403)
  let writeStarted = false
  try {
    const input = await readFormRequestBody(request)
    const source = formSourceCommandSchema.safeParse(input)
    const parsed = formIntakeCommandSchema.safeParse(input)
    const card = formCardResponsesCommandSchema.safeParse(input)
    if (!source.success && !parsed.success && !card.success) throw new FormIntakeError(400, "Invalid form request.")
    const command = card.success ? card.data : source.success ? source.data : parsed.data!
    // Creation's source ID is bound by the authenticated workspace action, not
    // accepted from this browser-facing intake envelope. Existing source and
    // placement targets remain untrusted IDs authorized by the canonical writer.
    if (command.action === "create_form_source") throw new FormIntakeError(400, "Create this form from the workspace.")
    const anonymous = command.action === "submit" && command.audience === "public"
    if (anonymous && !publicSharingEnabled) throw new FormIntakeError(403, "This form is unavailable.")
    let actorId: string | null = null
    if (!anonymous) {
      const session = await createSupabaseServerClient()
      const { data, error } = await session.auth.getUser()
      if (error || !data.user) throw new FormIntakeError(401, "Sign in to continue.")
      actorId = data.user.id
      if (command.action === "card_responses") {
        await assertFormCardScope(session, data.user.id, command, command.versionId)
        return reply({ ...sheetsAccess(actorId), value: await runFormIntake(data.user.id, {
          action: "responses", versionId: command.versionId, ...(command.before ? { before: command.before } : {}),
        }) })
      }
    }
    writeStarted = source.success ? "operationId" in source.data : (command.action === "accept_viewer" || command.action === "invite_viewer" || command.action === "revoke_viewer" || command.action === "submit" || command.action === "delete_response" || command.action === "correct" || command.action === "recover_form" || command.action === "grant_reviewer" || command.action === "revoke_reviewer")
    return reply({ ...(command.action === "responses" ? sheetsAccess(actorId) : {}), value: source.success ? await runFormSource(actorId, source.data) : await runFormIntake(actorId, parsed.data!) })
  } catch (error) {
    if (error instanceof FormIntakeError) return reply({ error: error.message, uncertain: error.uncertain }, error.status)
    // Never log answers, request bodies, database rows or provider error text.
    return reply({ error: writeStarted ? "Unable to confirm. Retry the same request." : "Unable to load responses.", uncertain: writeStarted }, 503)
  }
}
