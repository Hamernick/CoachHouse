import "server-only"
import { readFormRequestBody } from "./form-request-body"
import { reviewFormResponseSheetCopy } from "./reviewed-sheet-copy"
import { z } from "zod"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { exportAllFormResponses, exportFormResponsePage, FormResponseExportSizeError } from "../lib/form-response-export"
import { FormIntakeError, runFormIntake } from "./intake-service"

import { readAllFormResponses } from "./response-export-service"
import { assertFormCardScope } from "./form-card-scope"

const querySchema = z.strictObject({ versionId: z.uuid(), before: z.uuid().optional(), scope: z.literal("all").optional(),
  pageId: z.uuid().optional(), placementId: z.uuid().optional(),
}).refine(value => (!value.scope || !value.before) && Boolean(value.pageId) === Boolean(value.placementId))
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", Vary: "Cookie, Origin, Sec-Fetch-Site" }
const failed = (status: number, error: string) => Response.json({ error }, { status, headers })

export async function handleFormResponseExport(request: Request) {
  const url = new URL(request.url)
  // Only the application initiates downloads. No public or cross-site export URLs.
  if (request.headers.get("sec-fetch-site") !== "same-origin" ||
    (request.headers.has("origin") && request.headers.get("origin") !== url.origin))
    return failed(403, "Open responses to export this page.")
  const query = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!query.success || url.searchParams.size !== Object.keys(query.data).length)
    return failed(400, "Invalid export request.")
  try {
    const session = await createSupabaseServerClient()
    const { data, error } = await session.auth.getUser()
    if (error || !data.user) return failed(401, "Sign in to export responses.")
    // This canonical reader locks and checks the current form-specific authority.
    // No organization-owner shortcut, client answer upload, or cached browser data.
    const { versionId, before, scope, pageId, placementId } = query.data
    if (pageId && placementId) await assertFormCardScope(session, data.user.id, { pageId, placementId }, versionId)
    const page = scope === "all" ? await readAllFormResponses(data.user.id, versionId)
      : await runFormIntake(data.user.id, { action: "responses", versionId, ...(before ? { before } : {}) })
    const csv = scope === "all" ? exportAllFormResponses(page, versionId) : exportFormResponsePage(page, versionId)
    return new Response(csv, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="responses-${query.data.versionId}-${query.data.scope ?? query.data.before ?? "latest"}.csv"` } })
  } catch (error) {
    if (error instanceof FormResponseExportSizeError) return failed(413, "These responses are too large to export. No file was downloaded.")
    if (error instanceof FormIntakeError && [400, 401, 403].includes(error.status))
      return failed(error.status, error.status === 400 ? "Refresh responses before exporting." : "Response access is no longer available.")
    // No answers, identifiers from the body, or provider errors in logs/errors.
    return failed(503, "Unable to export responses. Try again.")
  }
}

export async function handleFormResponseSheetCopy(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") !== "same-origin" ||
      request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return failed(403, "Open the form to export responses.")
  let input: unknown
  try { input = await readFormRequestBody(request, 4096) }
  catch (error) { return failed(error instanceof FormIntakeError ? error.status : 400, "Invalid copy request.") }
  const result = await reviewFormResponseSheetCopy(input)
  const status = result.state === "unavailable" ? 403 : result.state === "changed" ? 409 : result.state === "uncertain" ? 202 : 200
  return Response.json(result, {status, headers})
}
