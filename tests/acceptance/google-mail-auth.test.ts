import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { MailConnection } from "@/features/google-mail/types"

const mocks = vi.hoisted(() => ({ env: {} as Record<string, string | undefined>, store: vi.fn(), connection: vi.fn(), verify: vi.fn(), client: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/env", () => ({ env: mocks.env }))
vi.mock("@/features/google-mail/server/store", () => ({ mailStore: mocks.store, getMailConnection: mocks.connection }))
vi.mock("google-auth-library", () => ({ OAuth2Client: class { constructor(id: string) { mocks.client(id) } verifyIdToken(input: unknown) { return mocks.verify(input) } } }))
import { startMailConnection, completeMailConnection, mailAccessToken } from "@/features/google-mail/server/oauth"
import { mailConfig, mailConfigured, MAIL_READ_SCOPE, MAIL_SEND_SCOPE } from "@/features/google-mail/server/config"
import { encryptMailSecret, decryptMailSecret } from "@/features/google-mail/server/token-crypto"

const actor = { actorId: "10000000-0000-4000-8000-000000000001", orgId: "20000000-0000-4000-8000-000000000001" }
const scopes = ["openid", "email", MAIL_READ_SCOPE, MAIL_SEND_SCOPE].join(" ")
const completionToken = "30000000-0000-4000-8000-000000000001"
const secret = "private-client-secret"
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>
let intent: Record<string, unknown> | null
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
function connection(): MailConnection {
  return { actorId: actor.actorId, subject: "google-subject", email: "sender@example.test", revision: "old-revision", status: "connected", scopes: scopes.split(" "), refreshSecret: encryptMailSecret("private-refresh", `google-mail:connection:${actor.actorId}`) }
}
async function begin() { return new URL(await startMailConnection(actor)).searchParams.get("state")! }
function tokenResponse(extra: object = {}) { return response({ access_token: "private-access", refresh_token: "private-refresh", id_token: "private-id-token", scope: scopes, ...extra }) }

beforeEach(() => {
  vi.clearAllMocks()
  for (const key of Object.keys(mocks.env)) delete mocks.env[key]
  Object.assign(mocks.env, { GOOGLE_MAIL_ENABLED: "true", GOOGLE_MAIL_CLIENT_ID: "client-id", GOOGLE_MAIL_CLIENT_SECRET: secret, GOOGLE_MAIL_REDIRECT_URI: "http://localhost:3153/api/integrations/google-mail/callback", GOOGLE_MAIL_TOKEN_ENCRYPTION_CURRENT_VERSION: "v1", GOOGLE_MAIL_TOKEN_ENCRYPTION_KEYS: JSON.stringify({ v1: Buffer.alloc(32, 7).toString("base64") }) })
  intent = null
  mocks.store.mockImplementation(async (_actor, command) => {
    if (command.op === "intent") { intent = command; return { created: true } }
    if (command.op === "consumeIntent") {
      if (!intent || intent.stateHash !== command.stateHash) return null
      const value = { ...intent, expectedRevision: null, completionToken }; intent = null; return value
    }
    return null
  })
  mocks.connection.mockResolvedValue(null)
  mocks.verify.mockResolvedValue({ getPayload: () => ({ sub: "google-subject", email: "sender@example.test", email_verified: true }) })
  fetchMock = vi.fn<typeof fetch>().mockResolvedValue(tokenResponse())
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe("Gmail OAuth and credential boundaries", () => {
  it("creates one hashed, encrypted, actor/org-bound PKCE intent with narrow scopes", async () => {
    const before = Date.now(), url = new URL(await startMailConnection(actor))
    const command = mocks.store.mock.calls[0][1]
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
    expect(url.searchParams.get("scope")).toBe(scopes)
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    expect(command.stateHash).toBe(createHash("sha256").update(url.searchParams.get("state")!).digest("hex"))
    const verifier = decryptMailSecret(command.encryptedVerifier, `google-mail:intent:${actor.actorId}:${actor.orgId}`)
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"))
    expect(JSON.stringify(command)).not.toContain(verifier)
    expect(Date.parse(command.expiresAt)).toBeGreaterThanOrEqual(before + 599000)
    expect(Date.parse(command.expiresAt)).toBeLessThanOrEqual(Date.now() + 600000)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("passes the consumed first-connect completion token, PKCE and validated Google identity to persistence", async () => {
    const state = await begin(), encryptedIntent = intent!.encryptedVerifier
    await completeMailConnection(actor, state, "authorization-code")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://oauth2.googleapis.com/token")
    expect(init).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" })
    const params = init!.body as URLSearchParams
    expect(params.get("code_verifier")).toBe(decryptMailSecret(encryptedIntent as Parameters<typeof decryptMailSecret>[0], `google-mail:intent:${actor.actorId}:${actor.orgId}`))
    expect(params.get("client_secret")).toBe(secret)
    expect(mocks.client).toHaveBeenCalledWith("client-id")
    expect(mocks.verify).toHaveBeenCalledWith({ idToken: "private-id-token", audience: "client-id" })
    const command = mocks.store.mock.calls.find(([, value]) => value.op === "connect")![1]
    expect(command).toMatchObject({ completionToken, expectedRevision: null, connection: { actorId: actor.actorId, subject: "google-subject", email: "sender@example.test", status: "connected" } })
    expect(decryptMailSecret(command.connection.refreshSecret, `google-mail:connection:${actor.actorId}`)).toBe("private-refresh")
    expect(JSON.stringify(command)).not.toContain("private-refresh")
  })

  it("consumes state before token dispatch and refuses callback replay", async () => {
    const state = await begin()
    await completeMailConnection(actor, state, "code")
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("does not reuse an intent after token exchange failure", async () => {
    const state = await begin()
    fetchMock.mockRejectedValue(new Error(secret))
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ message: "provider_unavailable" })
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(["short", "a".repeat(44), "a".repeat(42) + "!"])("rejects malformed state before consuming or exchanging: %s", async state => {
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
    expect(mocks.store).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([MAIL_READ_SCOPE, MAIL_SEND_SCOPE, ""])("requires both granted Gmail scopes: %s", async scope => {
    const state = await begin(); fetchMock.mockResolvedValue(tokenResponse({ scope }))
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "permission_required" })
    expect(mocks.verify).not.toHaveBeenCalled()
    expect(mocks.store.mock.calls.some(([, command]) => command.op === "connect")).toBe(false)
  })

  it("rejects token audience verification failure without revealing provider secrets", async () => {
    const state = await begin(); mocks.verify.mockRejectedValue(new Error("bad audience " + secret))
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "authorization_denied", message: "authorization_denied" })
  })

  it.each([{ sub: "sub", email: "sender@example.test", email_verified: false }, { sub: "sub", email_verified: true }, { email: "sender@example.test", email_verified: true }])("rejects incomplete/unverified identity", async payload => {
    const state = await begin(); mocks.verify.mockResolvedValue({ getPayload: () => payload })
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "authorization_denied" })
  })

  it("reuses a refresh secret only for the same verified Google subject", async () => {
    const state = await begin(); mocks.connection.mockResolvedValue(connection()); fetchMock.mockResolvedValue(tokenResponse({ refresh_token: undefined }))
    await completeMailConnection(actor, state, "code")
    expect(mocks.store.mock.calls.some(([, command]) => command.op === "connect")).toBe(true)
  })

  it("cannot transfer the old refresh secret to a different account", async () => {
    const state = await begin(); mocks.connection.mockResolvedValue({ ...connection(), subject: "other-subject" }); fetchMock.mockResolvedValue(tokenResponse({ refresh_token: undefined }))
    await expect(completeMailConnection(actor, state, "code")).rejects.toMatchObject({ code: "missing_refresh_token" })
  })

  it("binds encrypted credentials to the actor and detects ciphertext tampering", () => {
    const encrypted = encryptMailSecret("credential", "actor-one")
    expect(decryptMailSecret(encrypted, "actor-one")).toBe("credential")
    expect(() => decryptMailSecret(encrypted, "actor-two")).toThrow("reconnect_required")
    expect(() => decryptMailSecret({ ...encrypted, ciphertext: Buffer.from("changed").toString("base64") }, "actor-one")).toThrow("reconnect_required")
  })

  it("supports old-key decryption after explicit key rotation", () => {
    const encrypted = encryptMailSecret("credential", "actor")
    mocks.env.GOOGLE_MAIL_TOKEN_ENCRYPTION_KEYS = JSON.stringify({ v1: Buffer.alloc(32, 7).toString("base64"), v2: Buffer.alloc(32, 8).toString("base64") })
    mocks.env.GOOGLE_MAIL_TOKEN_ENCRYPTION_CURRENT_VERSION = "v2"
    expect(decryptMailSecret(encrypted, "actor")).toBe("credential")
    expect(encryptMailSecret("new", "actor").keyVersion).toBe("v2")
  })

  it("fails closed for malformed or missing encryption configuration", () => {
    mocks.env.GOOGLE_MAIL_TOKEN_ENCRYPTION_KEYS = '{"v1":"invalid"}'
    expect(() => encryptMailSecret(secret, "actor")).toThrow("not_configured")
  })

  it("refreshes only a connected account with both scopes", async () => {
    expect(await mailAccessToken(connection())).toBe("private-access")
    expect((fetchMock.mock.calls[0][1]!.body as URLSearchParams).get("grant_type")).toBe("refresh_token")
    fetchMock.mockClear()
    await expect(mailAccessToken({ ...connection(), scopes: [MAIL_READ_SCOPE] })).rejects.toMatchObject({ code: "reconnect_required" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("rejects scope loss in a refresh response", async () => {
    fetchMock.mockResolvedValue(tokenResponse({ scope: MAIL_READ_SCOPE }))
    await expect(mailAccessToken(connection())).rejects.toMatchObject({ code: "reconnect_required" })
  })

  it.each([400, 401])("requires reconnect on token refusal %s without exposing provider text", async status => {
    fetchMock.mockResolvedValue(response({ error: secret }, status))
    await expect(mailAccessToken(connection())).rejects.toMatchObject({ message: "reconnect_required" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("bounds token response bytes while streaming and cancels overflow", async () => {
    const cancel = vi.fn()
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(32769)) }, cancel })))
    await expect(mailAccessToken(connection())).rejects.toMatchObject({ code: "provider_unavailable" })
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it("normalizes failed token body reads without exposing errors", async () => {
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ start(c) { c.error(new Error(secret)) } })))
    await expect(mailAccessToken(connection())).rejects.toMatchObject({ message: "provider_unavailable" })
  })

  it.each(["http://external.test/api/integrations/google-mail/callback", "https://example.test/wrong", "https://user:pass@example.test/api/integrations/google-mail/callback", "https://example.test/api/integrations/google-mail/callback?secret=x"])("rejects unsafe callback configuration: %s", redirect => {
    mocks.env.GOOGLE_MAIL_REDIRECT_URI = redirect
    expect(mailConfigured()).toBe(false)
    expect(() => mailConfig()).toThrow("not_configured")
  })

  it("remains unavailable unless explicitly enabled", () => {
    mocks.env.GOOGLE_MAIL_ENABLED = "false"
    expect(mailConfigured()).toBe(false)
  })
})
