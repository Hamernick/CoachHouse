import { createHash } from "node:crypto"
import { describe, afterEach, beforeEach, expect, it, vi } from "vitest"
import { createGoogleDrivePickerToken, readGoogleDriveKnowledgeDocument } from "@/features/google-drive"

const mocks = vi.hoisted(() => ({ connection: vi.fn(), eq: vi.fn(), admin: vi.fn(), decrypt: vi.fn(), fetch: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: (...args: unknown[]) => {
  mocks.admin(...args)
  const query = { select: () => query, update: () => query, eq: (...filters: unknown[]) => { mocks.eq(...filters); return query }, maybeSingle: mocks.connection }
  return { from: () => query }
} }))
vi.mock("@/features/google-drive/server/token-crypto", () => ({ decryptGoogleDriveSecret: mocks.decrypt, encryptGoogleDriveSecret: vi.fn() }))
vi.mock("@/features/google-drive/server/config", () => ({
  getGoogleDriveConfig: () => ({ clientId: "fixture-client", clientSecret: "fixture-secret" }),
  getGoogleDrivePickerConfig: vi.fn(), GOOGLE_DRIVE_SCOPES: ["drive.file"],
  GOOGLE_DRIVE_SCOPE: "https://www.googleapis.com/auth/drive.file",
}))

const input = { userId: "acting-user", fileId: "selected-file-id" }
const connection = { id: "viewer-connection", google_subject: "viewer-subject", google_email: "private@example.org", connected_at: "2026-11-12T00:00:00Z",
  granted_scopes: ["https://www.googleapis.com/auth/drive.file"],
  refresh_token_ciphertext: "viewer-cipher", refresh_token_iv: "iv", refresh_token_auth_tag: "tag", key_version: 1 }
const metadata = () => ({ id: input.fileId, name: "Operating plan", mimeType: "application/vnd.google-apps.document", capabilities: { canDownload: true }, version: "12",
  modifiedTime: "2026-11-12T01:00:00Z", webViewLink: `https://docs.google.com/document/d/${input.fileId}/edit` })
let source: ReturnType<typeof metadata>
let body: string | Uint8Array
let metadataReads: number
let afterBody: (() => void) | undefined
let metadataReply: ((read: number) => unknown) | undefined

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("fetch", mocks.fetch)
  mocks.connection.mockResolvedValue({ data: connection, error: null })
  mocks.decrypt.mockReturnValue("viewer-refresh")
  source = metadata(); body = "Expansion is proposed.\r\nApproval remains pending."; metadataReads = 0; afterBody = undefined; metadataReply = undefined
  mocks.fetch.mockImplementation(async (url: URL | string) => {
    const value = String(url)
    if (value === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "viewer-access" })
    if (value.includes("fields=")) { metadataReads++; return Response.json(metadataReply ? metadataReply(metadataReads) : source) }
    afterBody?.()
    return new Response(body as BodyInit, { headers: { "content-type": "text/plain" } })
  })
})
afterEach(() => vi.unstubAllGlobals())

it("issues the picker token only for the viewer's current selected-file grant", async () => {
  await expect(createGoogleDrivePickerToken(input.userId)).resolves.toMatchObject({ accessToken: "viewer-access" })
  expect(mocks.admin).toHaveBeenCalledWith({ actorId: input.userId, requestTimeoutMs: 10000 })
  expect(mocks.connection).toHaveBeenCalledTimes(2)
  expect(mocks.fetch).toHaveBeenCalledTimes(1)
})

it.each(["missing stored scope", "narrowed OAuth scope", "reconnected account", "scope removed during refresh"])(
  "withholds the picker token after %s", async scenario => {
    const narrowed = { ...connection, granted_scopes: [] }
    if (scenario === "missing stored scope") mocks.connection.mockResolvedValue({ data: narrowed, error: null })
    if (scenario === "narrowed OAuth scope") mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "viewer-access", scope: "openid" }))
    if (scenario === "reconnected account" || scenario === "scope removed during refresh")
      mocks.connection.mockResolvedValueOnce({ data: connection, error: null }).mockResolvedValueOnce({
        data: scenario === "reconnected account" ? { ...connection, google_subject: "new-account" } : narrowed, error: null,
      })

    await expect(createGoogleDrivePickerToken(input.userId)).rejects.toMatchObject({
      code: scenario === "reconnected account" ? "google_revoked" : "scope_denied",
    })
    expect(mocks.fetch).toHaveBeenCalledTimes(scenario === "missing stored scope" ? 0 : 1)
  },
)

it("restricts a failed refresh cleanup to the original grant even when the same connection row has been reused", async () => {
  mocks.connection.mockResolvedValueOnce({ data: connection, error: null })
    .mockResolvedValue({ data: { ...connection, connected_at: "2026-11-13T00:00:00Z" }, error: null })
  mocks.fetch.mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }))
  await expect(createGoogleDrivePickerToken(input.userId)).rejects.toMatchObject({ code: "google_revoked" })
  expect(mocks.connection).toHaveBeenCalledTimes(1)
  expect(mocks.eq).toHaveBeenCalledWith("id", connection.id)
  expect(mocks.eq).toHaveBeenCalledWith("google_subject", connection.google_subject)
  expect(mocks.eq).toHaveBeenCalledWith("connected_at", connection.connected_at)
})

it("reads the selected Google Doc through the viewer and returns only bounded evidence metadata", async () => {
  const result = await readGoogleDriveKnowledgeDocument(input)
  expect(result).toMatchObject({ fileId: input.fileId, name: source.name, providerVersion: "12", modifiedAt: source.modifiedTime,
    content: "Expansion is proposed.\nApproval remains pending.", contentTruncated: false,
    byteLength: Buffer.byteLength(body as string), contentHash: createHash("sha256").update(body).digest("hex") })
  expect(result.totalCharacters).toBe(result.content.length)
  expect(result.executionIdentity).toMatch(/^[a-f0-9]{64}$/)
  expect(mocks.admin).toHaveBeenCalledWith({ actorId: input.userId, requestTimeoutMs: 10000 })
  expect(mocks.eq).toHaveBeenCalledWith("user_id", input.userId)
  expect(mocks.eq).not.toHaveBeenCalledWith("user_id", "organization-owner")
  expect(mocks.connection).toHaveBeenCalledTimes(2)
  expect(metadataReads).toBe(2)
  const read = mocks.fetch.mock.calls.find(([url]) => String(url).includes("/export?"))!
  expect(String(read[0])).toContain("mimeType=text%2Fplain")
  expect(read[1]).toMatchObject({ headers: { authorization: "Bearer viewer-access" }, cache: "no-store", redirect: "error" })
  expect(read[1].method).toBeUndefined()
  for (const [url, options] of mocks.fetch.mock.calls.filter(([url]) => String(url).includes("fields=") || String(url).includes("oauth2.googleapis.com"))) {
    expect(String(url)).toMatch(/^https:\/\/(?:www\.googleapis\.com|oauth2\.googleapis\.com)\//)
    expect(options).toMatchObject({ cache: "no-store", redirect: "error" })
  }
  for (const secret of ["viewer-access", "viewer-refresh", "viewer-cipher", connection.google_email, connection.google_subject]) expect(JSON.stringify(result)).not.toContain(secret)
})

it.each(["text/plain", "text/markdown", "text/x-markdown"])("reads supported %s bytes without HTML interpretation", async mimeType => {
  source.mimeType = mimeType; body = "# Decision\n<script>untrusted text</script>"
  const result = await readGoogleDriveKnowledgeDocument(input)
  expect(result.content).toBe(body)
  const read = mocks.fetch.mock.calls.find(([url]) => String(url).includes("alt=media"))!
  expect(String(read[0])).toContain("supportsAllDrives=true")
  expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("/export"))).toBe(false)
})

it.each(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/html"])("refuses unqualified %s without downloading a body", async mimeType => {
  source.mimeType = mimeType
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "unsupported_preview" })
  expect(mocks.fetch).toHaveBeenCalledTimes(2)
})

it.each([{ version: null }, { modifiedTime: null }, { trashed: true }])("requires current provider metadata %j", async change => {
  metadataReply = () => ({ ...source, ...change })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "file_not_authorized" })
  expect(mocks.fetch).toHaveBeenCalledTimes(2)
})

it.each([
  [{ version: "13" }, "provider_unavailable"], [{ modifiedTime: "2026-11-12T02:00:00Z" }, "provider_unavailable"],
  [{ name: "Changed name" }, "provider_unavailable"], [{ webViewLink: "https://drive.google.com/file/d/changed-file/view" }, "provider_unavailable"],
  [{ mimeType: "text/plain" }, "file_not_authorized"], [{ trashed: true }, "file_not_authorized"],
] as const)("withholds text after a provider change %j", async (change, code) => {
  metadataReply = read => read === 1 ? source : { ...source, ...change }
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code })
})

it.each([{ id: "replacement" }, { google_subject: "replacement" }, { connected_at: "2026-11-12T02:00:00Z" }, { refresh_token_ciphertext: "replacement" }])("withholds text after account replacement %j", async change => {
  mocks.connection.mockResolvedValueOnce({ data: connection, error: null }).mockResolvedValueOnce({ data: { ...connection, ...change }, error: null })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "google_revoked" })
})

describe.each(["application/vnd.google-apps.document", "text/plain"])("%s body permission", mimeType => {
  it.each([false, undefined])("rejects canDownload=%s before requesting any body", async allowed => {
    metadataReply = () => ({ ...source, mimeType, capabilities: allowed === undefined ? {} : { canDownload: allowed } })
    await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "file_not_authorized" })
    expect(mocks.fetch.mock.calls.some(([url]) => /\/export\?|alt=media/.test(String(url)))).toBe(false)
  })
  it.each([false, undefined])("withholds previously fetched bytes if permission becomes %s", async allowed => {
    metadataReply = read => ({ ...source, mimeType,
      capabilities: read === 1 ? { canDownload: true } : allowed === undefined ? {} : { canDownload: allowed } })
    await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "file_not_authorized" })
    expect(mocks.fetch.mock.calls.filter(([url]) => /\/export\?|alt=media/.test(String(url)))).toHaveLength(1)
  })
})

it("requires the actor's own connection and rechecks disconnection", async () => {
  mocks.connection.mockResolvedValue({ data: null, error: null })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "google_revoked" })
  expect(mocks.fetch).not.toHaveBeenCalled()
  mocks.connection.mockResolvedValueOnce({ data: connection, error: null }).mockResolvedValueOnce({ data: null, error: null })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "google_revoked" })
})

it("fingerprints exact bytes even when provider/local revisions do not change", async () => {
  body = "First source text"; const first = await readGoogleDriveKnowledgeDocument(input)
  body = "Other source text"; const second = await readGoogleDriveKnowledgeDocument(input)
  expect(second.providerVersion).toBe(first.providerVersion)
  expect(second.contentHash).not.toBe(first.contentHash)
  expect(second.executionIdentity).toBe(first.executionIdentity)
})

it("keeps account identity stable across token rotation but changes it on reconnect", async () => {
  const first = await readGoogleDriveKnowledgeDocument(input)
  mocks.connection.mockResolvedValue({ data: { ...connection, refresh_token_ciphertext: "rotated" }, error: null })
  expect((await readGoogleDriveKnowledgeDocument(input)).executionIdentity).toBe(first.executionIdentity)
  mocks.connection.mockResolvedValue({ data: { ...connection, connected_at: "2026-11-12T03:00:00Z" }, error: null })
  expect((await readGoogleDriveKnowledgeDocument(input)).executionIdentity).not.toBe(first.executionIdentity)
})

it("enforces the exact raw byte ceiling and reports text beyond200000 characters as unread", async () => {
  body = "x".repeat(256000)
  const bounded = await readGoogleDriveKnowledgeDocument(input)
  expect(bounded).toMatchObject({ byteLength: 256000, totalCharacters: 256000, contentTruncated: true })
  expect(bounded.content.length).toBe(200000)
  body += "x"
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "unsupported_preview", status: 413 })
})

it("never splits surrogate pairs and rejects invalid UTF-8", async () => {
  body = "x".repeat(199999) + "\u{1f600}after"
  const result = await readGoogleDriveKnowledgeDocument(input)
  expect(result.content.length).toBe(199999)
  expect(result.totalCharacters).toBe(200006)
  body = new Uint8Array([0xc3, 0x28])
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "unsupported_preview", status: 415 })
})

it.each([401,403,404])("withholds provider body on %s", async status => {
  const original = mocks.fetch.getMockImplementation()!
  mocks.fetch.mockImplementation((url, init) => String(url).includes("/export?") ? Promise.resolve(new Response("private failure", { status })) : original(url, init))
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "file_not_authorized" })
})

it("refuses pre-canceled reads before credentials or network", async () => {
  const signal = AbortSignal.abort()
  await expect(readGoogleDriveKnowledgeDocument({ ...input, signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(mocks.admin).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled()
})

it("does not dispatch source reads after cancellation during token refresh", async () => {
  const controller = new AbortController()
  mocks.fetch.mockImplementation(async () => { controller.abort(); return Response.json({ access_token: "viewer-access" }) })
  await expect(readGoogleDriveKnowledgeDocument({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(mocks.fetch).toHaveBeenCalledTimes(1)
})

it("cancels a stalled response stream without disclosing partial text", async () => {
  const controller = new AbortController(), canceled = vi.fn()
  const original = mocks.fetch.getMockImplementation()!
  mocks.fetch.mockImplementation((url, init) => String(url).includes("/export?") ? Promise.resolve(new Response(new ReadableStream({
    pull() { controller.abort(); return new Promise(() => {}) }, cancel: canceled,
  }), { headers: { "content-type": "text/plain" } })) : original(url, init))
  await expect(readGoogleDriveKnowledgeDocument({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(canceled).toHaveBeenCalled()
})

it("stops before post-read metadata/account requests after cancellation", async () => {
  const controller = new AbortController()
  afterBody = () => controller.abort()
  await expect(readGoogleDriveKnowledgeDocument({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(metadataReads).toBe(1); expect(mocks.connection).toHaveBeenCalledTimes(1)
})

it.each(["", " \r\n\t "])("refuses empty extracted text %j", async empty => {
  body = empty
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "unsupported_preview", status: 415 })
})

it.each(["token", "metadata"])("bounds %s response bytes independently of source bytes", async stage => {
  const original = mocks.fetch.getMockImplementation()!, canceled = vi.fn()
  mocks.fetch.mockImplementation((url, init) => (stage === "token" ? String(url).includes("oauth2.googleapis.com") : String(url).includes("fields="))
    ? Promise.resolve(new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(65537)) }, cancel: canceled }, { highWaterMark: 0 }), { headers: { "content-length": "1" } }))
    : original(url, init))
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "provider_unavailable" })
  expect(canceled).toHaveBeenCalled()
  expect(mocks.fetch).toHaveBeenCalledTimes(stage === "token" ? 1 : 2)
})

it("cancels metadata response streaming before any source-body request", async () => {
  const controller = new AbortController(), canceled = vi.fn(), original = mocks.fetch.getMockImplementation()!
  mocks.fetch.mockImplementation((url, init) => String(url).includes("fields=") ? Promise.resolve(new Response(new ReadableStream({
    pull() { controller.abort(); return new Promise(() => {}) }, cancel: canceled,
  }, { highWaterMark: 0 }))) : original(url, init))
  await expect(readGoogleDriveKnowledgeDocument({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(canceled).toHaveBeenCalled(); expect(mocks.fetch).toHaveBeenCalledTimes(2)
})

it("denies narrowed stored scopes before refresh and after source read", async () => {
  mocks.connection.mockResolvedValue({ data: { ...connection, granted_scopes: [] }, error: null })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "scope_denied" })
  expect(mocks.fetch).not.toHaveBeenCalled()
  mocks.connection.mockResolvedValueOnce({ data: connection, error: null }).mockResolvedValueOnce({ data: { ...connection, granted_scopes: [] }, error: null })
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "scope_denied" })
})

it("denies narrowed provider scopes before source metadata reads", async () => {
  mocks.fetch.mockResolvedValue(Response.json({ access_token: "viewer-access", scope: "openid email" }))
  await expect(readGoogleDriveKnowledgeDocument(input)).rejects.toMatchObject({ code: "scope_denied" })
  expect(mocks.fetch).toHaveBeenCalledTimes(1)
})
