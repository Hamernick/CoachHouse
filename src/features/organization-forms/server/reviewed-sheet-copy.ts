import "server-only"

import { z } from "zod"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import {
  openFormResponseSheetDestination,
  sheetCopySnapshot,
} from "@/features/google-drive/actions"
import { responseRows } from "../lib/form-response-export"
import { assertFormCardScope } from "./form-card-scope"
import { readAllFormResponses } from "./response-export-service"

const address = {
  card: z.strictObject({ pageId: z.uuid(), placementId: z.uuid() }).optional(),
  operationId: z.uuid(),
  versionId: z.uuid(),
  spreadsheetId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
}
const sha = z.string().regex(/^[a-f0-9]{64}$/)
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pending"), versionId: address.versionId, card: address.card }),
  z.strictObject({ ...address, action: z.literal("prepare") }),
  z.strictObject({
    ...address,
    action: z.literal("confirm"),
    reviewedDigest: sha,
    shareWithSpreadsheetReaders: z.literal(true),
  }),
  z.strictObject({ ...address, action: z.literal("recover") }),
])
const receipt = z.strictObject({
  operationId: z.uuid(),
  sheetId: z.int().positive(),
  rowCount: z.int().positive().max(10001),
  columnCount: z.int().positive(),
  digest: sha,
  state: z.enum(["review", "dispatching", "verified"]),
  dispatch: z.boolean(),
})

export async function reviewFormResponseSheetCopy(input: unknown) {
  const parsed = command.safeParse(input)
  if (
    !parsed.success ||
    process.env.WORKSPACE_FORM_SHEETS_EXPORT_ENABLED !== "1"
  )
    return { state: "unavailable" as const }
  const request = parsed.data
  const { versionId } = request
  let dispatching = false
  try {
    const session = await createSupabaseServerClient()
    const {
      data: { user },
      error: sessionError,
    } = await session.auth.getUser()
    if (!user || sessionError) return { state: "unavailable" as const }
    const actorId = user.id
    const checkCard = async () => { if (request.card) await assertFormCardScope(session, actorId, request.card, versionId) }
    await checkCard()
    const admin = createSupabaseAdminClient({
      actorId,
      requestTimeoutMs: 10_000,
    })
    if (request.action === "pending") {
      const { data, error } = await admin.rpc("pending_form_sheet_copy", { p_actor_id: actorId, p_version_id: versionId })
      if (error) throw new Error("unavailable")
      if (data === null) return { state: "idle" as const }
      const pending = z.strictObject({ operationId: address.operationId, spreadsheetId: address.spreadsheetId }).parse(data)
      return { state: "uncertain" as const, ...pending }
    }
    const { operationId, spreadsheetId } = request
    const destination = await openFormResponseSheetDestination(
      user.id,
      spreadsheetId
    )
    const loadRows = async () => [
      ...responseRows(
        await readAllFormResponses(user.id, versionId),
        versionId
      ),
    ]
    async function record(
      action: "prepare" | "claim" | "read" | "verify",
      snapshot?: ReturnType<typeof sheetCopySnapshot>
    ) {
      await checkCard()
      const { data, error } = await admin.rpc("review_form_sheet_copy", {
        p_actor_id: actorId,
        p_command: {
          action,
          operationId,
          versionId,
          spreadsheetId,
          connectionId: destination.connectionId,
          identity: destination.identity,
          connectedAt: destination.connectedAt,
          ...snapshot,
        },
      })
      if (error)
        throw new Error(error.code === "40001" ? "changed" : "unavailable")
      const result = receipt.parse(data)
      if (result.operationId !== operationId) throw new Error("unavailable")
      return result
    }
    const preparedRows = request.action === "prepare" ? await loadRows() : null
    const initial = preparedRows
      ? await record("prepare", sheetCopySnapshot(preparedRows))
      : await record("read")
    const delivery = {
      operationId,
      spreadsheetId,
      sheetId: initial.sheetId,
      responseCount: initial.rowCount - 1,
    }
    const verified = { state: "delivered" as const, ...delivery }
    if (initial.state === "verified") return verified
    if (initial.state === "review") {
      if (request.action !== "confirm") {
        const rows = preparedRows ?? await loadRows()
        if (sheetCopySnapshot(rows).digest !== initial.digest) return { state: "changed" as const }
        return {
          state: "review" as const,
          ...delivery,
          destinationName: destination.name,
          tabTitle: `Responses ${operationId}`,
          reviewedDigest: initial.digest,
          access: "spreadsheet_readers" as const,
          columns: rows[0].map(String),
        }
      }
      const rows = await loadRows()
      const snapshot = sheetCopySnapshot(rows)
      if (
        request.reviewedDigest !== initial.digest ||
        snapshot.digest !== initial.digest
      )
        return { state: "changed" as const }
      // Only the transaction that wins the durable claim may issue the provider write.
      dispatching = true
      const claim = await record("claim", snapshot)
      if (claim.state === "verified") return verified
      if (claim.dispatch) {
        try {
          await destination.write(claim, rows)
        } catch {
          /* The provider may have committed. Read it back. */
        }
      }
    } else dispatching = true
    if (
      (await destination.matches(initial)) &&
      (await record("verify")).state === "verified"
    )
      return verified
    return { state: "uncertain" as const, operationId }
  } catch (error) {
    if (error instanceof Error && error.message === "changed")
      return { state: "changed" as const }
    if (dispatching && "operationId" in request) return { state: "uncertain" as const, operationId: request.operationId }
    return { state: "unavailable" as const }
  }
}
