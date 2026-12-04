import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { afterEach, expect, it, vi } from "vitest"
import { handleFormResponseSheetCopy } from "@/features/organization-forms/server/response-export-route"
import type { reviewFormResponseSheetCopy as copyService } from "@/features/organization-forms/server/reviewed-sheet-copy"

async function reviewFormResponseSheetCopy(input: unknown): ReturnType<typeof copyService> {
  const request = new Request("http://localhost/api/forms/responses/export", {method:"POST",
    headers:{origin:"http://localhost","sec-fetch-site":"same-origin","content-type":"application/json"},
    body:JSON.stringify(input)})
  return (await handleFormResponseSheetCopy(request)).json()
}
import {
  createSheetCopyTransport,
  sheetCopySnapshot,
} from "@/features/google-drive/server/reviewed-sheet-copy"

const fixture = vi.hoisted(() => ({
  manager: "10000000-0000-4000-8000-000000000001",
  user: "10000000-0000-4000-8000-000000000001",
  version: "10000000-0000-4000-8000-000000000080",
  connection: "10000000-0000-4000-8000-000000005599",
}))
const socket = process.env.FORM_SHEET_FIXTURE_SOCKET
function sql(query: string) {
  const port = process.env.FORM_SHEET_FIXTURE_PORT ?? ""
  if (
    !socket?.startsWith("/tmp/ch-managed-worksheet-http-") ||
    !/^\d{4,5}$/.test(port)
  )
    throw Error("Dedicated test cluster required")
  return execFileSync(
    "psql",
    [
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      socket,
      "-p",
      port,
      "-U",
      "postgres",
      "-d",
      "workspace_sharing_fixture_form_sheetcopy_1201",
    ],
    { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }
  ).trim()
}
const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'"
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: fixture.user } } }) },
  }),
}))
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      const actor = String(args.p_actor_id)
      const role =
        "set role service_role; set request.jwt.claim.role='service_role'; set request.headers=" +
        quote(JSON.stringify({ "x-coach-house-actor-id": actor })) +
        ";"
      try {
        if (name === "organization_form_response_export")
          return {
            data: JSON.parse(
              sql(
                role +
                  "select public.organization_form_response_export(" +
                  quote(actor) +
                  "," +
                  quote(String(args.p_version_id)) +
                  ");"
              )
            ),
          }
        if (name === "pending_form_sheet_copy") {
          const value = sql(role + "select public.pending_form_sheet_copy(" + quote(actor) + "," + quote(String(args.p_version_id)) + ");")
          return { data: value ? JSON.parse(value) : null }
        }
        if (name !== "review_form_sheet_copy") throw Error("Unexpected RPC")
        return {
          data: JSON.parse(
            sql(
              role +
                "select public.review_form_sheet_copy(" +
                quote(actor) +
                "," +
                quote(JSON.stringify(args.p_command)) +
                "::jsonb);"
            )
          ),
        }
      } catch {
        return { data: null, error: { code: "42501" } }
      }
    },
  }),
}))
vi.mock("@/features/google-drive/actions", () => ({
  sheetCopySnapshot: (rows: (string | number)[][]) => sheetCopySnapshot(rows),
  openFormResponseSheetDestination: async (_actor: string, file: string) => ({
    connectionId: fixture.connection,
    connectedAt: "2026-12-01T00:00:00Z",
    identity: "b".repeat(64),
    name: "Review copy",
    ...createSheetCopyTransport("synthetic", file, AbortSignal.timeout(10000)),
  }),
}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fixture.user = fixture.manager
})

it.skipIf(!socket)(
  "copies a complete reviewed publication in normal columns and reconciles an uncertain Google write without redispatch",
  async () => {
    vi.stubEnv("WORKSPACE_FORM_SHEETS_EXPORT_ENABLED", "1")
    const file = "chosen-spreadsheet",
      address = {
        operationId: randomUUID(),
        versionId: fixture.version,
        spreadsheetId: file,
      }
    const google = {
      writes: 0,
      reads: 0,
      visible: false,
      tab: null as Record<string, unknown> | null,
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toMatch(
          /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/chosen-spreadsheet:/
        )
        const body = JSON.parse(String(init.body))
        if (url.includes(":batchUpdate?")) {
          google.writes++
          const [add, metadata, fill] = body.requests
          const properties = add.addSheet.properties,
            rows = fill.updateCells.rows
          expect(fill.updateCells.start.sheetId).toBe(properties.sheetId)
          expect(rows).toHaveLength(52)
          expect(rows[0].values[5].userEnteredValue.stringValue).toMatch(
            /^Name \[/
          )
          expect(
            rows.map(
              (row: { values: { userEnteredValue: unknown }[] }) =>
                row.values[5].userEnteredValue
            )
          ).toEqual(
            expect.arrayContaining([
              { stringValue: "=1+1" },
              { stringValue: "0007" },
            ])
          )
          google.tab = {
            properties,
            developerMetadata: [
              metadata.createDeveloperMetadata.developerMetadata,
            ],
            data: [{ rowData: rows }],
          }
          throw Error("Acknowledgement lost after commit")
        }
        google.reads++
        return Response.json({
          spreadsheetId: file,
          sheets: google.visible ? [google.tab] : [],
        })
      })
    )
    const pending = { action: "pending", versionId: fixture.version }
    expect(await reviewFormResponseSheetCopy(pending)).toEqual({ state: "idle" })
    const preview = await reviewFormResponseSheetCopy({
      ...address,
      action: "prepare",
    })
    expect(preview).toMatchObject({
      state: "review",
      responseCount: 51,
      access: "spreadsheet_readers",
    })
    if (preview.state === "review") expect(preview.columns).toEqual(expect.arrayContaining([expect.stringContaining("Response ID")]))
    expect(google.writes).toBe(0)
    if (preview.state !== "review") throw Error("Expected preview")
    const confirm = {
      ...address,
      action: "confirm",
      reviewedDigest: preview.reviewedDigest,
      shareWithSpreadsheetReaders: true,
    }
    expect(
      await reviewFormResponseSheetCopy({
        ...confirm,
        reviewedDigest: "0".repeat(64),
      })
    ).toEqual({ state: "changed" })
    expect(await reviewFormResponseSheetCopy(confirm)).toMatchObject({
      state: "uncertain",
    })
    expect(await reviewFormResponseSheetCopy(confirm)).toMatchObject({
      state: "uncertain",
    })
    expect(google.writes).toBe(1)
    expect(await reviewFormResponseSheetCopy(pending)).toEqual({ state: "uncertain", operationId: address.operationId, spreadsheetId: address.spreadsheetId })
    google.visible = true
    const originalTab = google.tab
    google.tab = { ...originalTab, developerMetadata: [] }
    expect(
      await reviewFormResponseSheetCopy({ ...address, action: "recover" })
    ).toMatchObject({ state: "uncertain" })
    google.tab = originalTab
    expect(
      await reviewFormResponseSheetCopy({ ...address, action: "recover" })
    ).toMatchObject({
      state: "delivered",
      responseCount: 51,
      sheetId: preview.sheetId,
    })
    expect(await reviewFormResponseSheetCopy(pending)).toEqual({ state: "idle" })
    fixture.user = "10000000-0000-4000-8000-000000000012"
    expect(
      await reviewFormResponseSheetCopy({ ...address, action: "recover" })
    ).toEqual({ state: "unavailable" })
    expect(google.writes).toBe(1)
    expect(
      sql(
        "select state from public.organization_form_sheet_copies where operation_id=" +
          quote(address.operationId)
      )
    ).toBe("verified")
  }
)

it("requires an editable native Google Sheet from the connected file grant", async () => {
  const { getGoogleDriveFile } =
    await import("@/features/google-drive/server/google-api")
  const id = "chosen-spreadsheet"
  const metadata = {
    id,
    name: "Review copy",
    trashed: false,
    webViewLink: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    mimeType: "application/vnd.google-apps.spreadsheet",
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ...metadata, capabilities: { canEdit: false } })
    )
    .mockResolvedValueOnce(
      Response.json({
        ...metadata,
        mimeType: "text/plain",
        capabilities: { canEdit: true },
      })
    )
    .mockResolvedValueOnce(
      Response.json({ ...metadata, capabilities: { canEdit: true } })
    )
  vi.stubGlobal("fetch", fetcher)
  for (let attempt = 0; attempt < 2; attempt++)
    await expect(
      getGoogleDriveFile("synthetic", id, AbortSignal.timeout(1000), true)
    ).rejects.toMatchObject({ code: "file_not_authorized" })
  await expect(
    getGoogleDriveFile("synthetic", id, AbortSignal.timeout(1000), true)
  ).resolves.toMatchObject({ id, name: metadata.name })
  expect(
    fetcher.mock.calls.every(([url]) =>
      String(url).includes("capabilities(canDownload,canEdit)")
    )
  ).toBe(true)
})
