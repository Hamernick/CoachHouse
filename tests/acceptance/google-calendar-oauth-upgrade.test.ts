import { beforeEach, describe, expect, it, vi } from "vitest"
import { CalendarError } from "@/features/google-calendar/types"
import { cancelCalendarConnectionIntent, completeCalendarConnection, startCalendarConnection } from "@/features/google-calendar/server/oauth"
import { CALENDAR_AVAILABILITY_SCOPE, CALENDAR_EXPORT_SCOPE, CALENDAR_LIST_SCOPE, CALENDAR_READ_SCOPE, CALENDAR_WRITE_SCOPE, hasCalendarReadScopes } from "@/features/google-calendar/server/config"

const mocks = vi.hoisted(() => ({ db: vi.fn(), get: vi.fn(), update: vi.fn(), exchange: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/env", () => ({ env: { GOOGLE_CALENDAR_ENABLED: "true", GOOGLE_CALENDAR_CLIENT_ID: "calendar-client", GOOGLE_CALENDAR_CLIENT_SECRET: "private", GOOGLE_CALENDAR_REDIRECT_URI: "http://localhost/api/integrations/google-calendar/callback", GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEYS: "configured", GOOGLE_CALENDAR_TOKEN_ENCRYPTION_CURRENT_VERSION: "v1" } }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: mocks.db }))
vi.mock("@/features/google-calendar/server/google-api", () => ({ exchangeCalendarCode: mocks.exchange, refreshCalendarToken: vi.fn() }))
vi.mock("@/features/google-calendar/server/token-crypto", () => ({ encryptCalendarSecret: (value: string, aad: string) => ({ value, aad }), decryptCalendarSecret: (secret: { value: string }, _aad: string) => secret.value }))
vi.mock("@/features/google-calendar/server/store", () => ({
  asJson: (value: unknown) => value, checked: (result: { data: unknown; error: unknown }) => { if (result.error) throw new Error("database"); return result.data },
  emptyCalendarState: () => ({ selected: [], caches: {}, destinations: {} }), getConnection: mocks.get,
  stateOf: (row: { state: unknown }) => row.state, updateConnection: mocks.update,
}))
type Row = { user_id: string; google_subject: string; google_email: string; status: string; enabled: boolean; revision: string; refresh_secret: { value: string }; state: object; export_org_id: string; last_synced_at: string; granted_scopes: string[] }
let row: Row
let intents: Record<string, unknown>[]
const actor = "33333333-3333-4333-8333-333333333333"
const scopes = [CALENDAR_READ_SCOPE, CALENDAR_LIST_SCOPE, CALENDAR_EXPORT_SCOPE]
const upgraded = [...scopes, CALENDAR_AVAILABILITY_SCOPE, CALENDAR_WRITE_SCOPE]
const result = (grants = upgraded, subject = "subject") => ({ tokens: { access_token: "access", refresh_token: "new-refresh" }, subject, email: "person@example.test", scopes: grants })
async function begin(upgrade = true) {
  const url = new URL(await startCalendarConnection(actor, upgrade))
  return { url, state: url.searchParams.get("state")! }
}
beforeEach(() => {
  vi.resetAllMocks(); intents = []
  row = { user_id: actor, google_subject: "subject", google_email: "person@example.test", status: "connected", enabled: true, revision: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", refresh_secret: { value: "old-refresh" }, state: { selected: [{ id: "personal" }], caches: { retained: true }, destinations: { organization: { calendarId: "export", events: {} } } }, export_org_id: "organization", last_synced_at: "2026-11-12T00:00:00Z", granted_scopes: scopes }
  mocks.get.mockImplementation(async () => structuredClone(row))
  mocks.exchange.mockResolvedValue(result())
  mocks.update.mockImplementation(async (original: Row, values: Partial<Row>) => {
    if (original.revision !== row.revision) throw new CalendarError("sync_busy", 409)
    row = { ...row, ...values }; return structuredClone(row)
  })
  mocks.db.mockReturnValue({ from: () => {
    const filters: ((item: Record<string, unknown>) => boolean)[] = []
    const chain = {
      upsert: async (values: Record<string, unknown>) => { intents = [structuredClone(values)]; return { data: null, error: null } },
      delete: () => chain,
      eq: (key: string, value: unknown) => { filters.push((item) => item[key] === value); return chain },
      gt: (key: string, value: string) => { filters.push((item) => String(item[key]) > value); return chain },
      select: () => chain,
      maybeSingle: async () => execute(true),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(execute(false)).then(resolve),
    }
    function execute(single: boolean) {
      const found = intents.filter((item) => filters.every((filter) => filter(item)))
      intents = intents.filter((item) => !found.includes(item))
      return { data: single ? found[0] ?? null : found, error: null }
    }
    return chain
  } })
})

describe("optional Calendar permission upgrade", () => {
  it("keeps ordinary Connect scopes unchanged and records no upgrade binding", async () => {
    const { url } = await begin(false)
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(["openid", "email", ...scopes])
    expect(intents[0]).toMatchObject({ requested_capabilities: [], expected_google_subject: null, expected_connection_revision: null })
    expect(mocks.update).not.toHaveBeenCalled()
  })
  it("requests only explicit availability/event capabilities with actor/account/revision, PKCE and one-time state", async () => {
    const { url, state } = await begin()
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(["openid", "email", ...upgraded])
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    expect(state).toHaveLength(43); expect(url.searchParams.get("code_challenge")).toHaveLength(43)
    expect(intents[0]).toMatchObject({ user_id: actor, requested_capabilities: ["availability", "events"], expected_google_subject: "subject", expected_connection_revision: row.revision })
    expect(JSON.stringify(intents[0])).not.toContain(state)
  })
  it("successful same-account upgrade retains settings, enabled state and export identity while invalidating reviews", async () => {
    const before = structuredClone(row), { state } = await begin()
    await completeCalendarConnection(actor, state, "code")
    expect(row).toMatchObject({ state: before.state, enabled: true, export_org_id: before.export_org_id, granted_scopes: upgraded, google_subject: before.google_subject })
    expect(row.revision).not.toBe(before.revision)
    expect(intents).toHaveLength(0)
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
    expect(mocks.exchange).toHaveBeenCalledTimes(1)
  })
  it.each([{ grants: scopes }, { grants: [...scopes, CALENDAR_AVAILABILITY_SCOPE] }, { grants: [...scopes, CALENDAR_WRITE_SCOPE] }])("partial or declined grants preserve the existing valid connection", async ({ grants }) => {
    const before = structuredClone(row), { state } = await begin()
    mocks.exchange.mockResolvedValue(result(grants))
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "upgrade_permission_denied" })
    expect(row).toEqual(before); expect(intents).toHaveLength(0)
  })
  it("cancel consumes only the exact actor intent and preserves credentials/settings", async () => {
    const before = structuredClone(row), { state } = await begin()
    await cancelCalendarConnectionIntent("other-actor", state)
    expect(intents).toHaveLength(1)
    await cancelCalendarConnectionIntent(actor, state)
    expect(intents).toHaveLength(0); expect(row).toEqual(before)
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
  })
  it("rejects an account switch without mixing tokens", async () => {
    const before = structuredClone(row), { state } = await begin()
    mocks.exchange.mockResolvedValue(result(upgraded, "different-subject"))
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "connection_changed" })
    expect(row).toEqual(before)
  })
  it("refuses changed connection revision before exchanging the code", async () => {
    const { state } = await begin(); row.revision = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "connection_changed" })
    expect(mocks.exchange).not.toHaveBeenCalled()
  })
  it("a concurrent disconnect wins over the in-flight callback", async () => {
    const { state } = await begin()
    mocks.exchange.mockImplementation(async () => { row = { ...row, enabled: false, status: "disconnected", revision: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }; return result() })
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "sync_busy" })
    expect(row.status).toBe("disconnected"); expect(row.enabled).toBe(false)
  })
  it("expired intents and provider failure leave the connection unchanged", async () => {
    const before = structuredClone(row), { state } = await begin()
    intents[0].expires_at = "2000-01-01T00:00:00Z"
    await expect(completeCalendarConnection(actor, state, "code")).rejects.toMatchObject({ code: "invalid_state" })
    const fresh = await begin(); mocks.exchange.mockRejectedValue(new CalendarError("provider_unavailable", 503))
    await expect(completeCalendarConnection(actor, fresh.state, "code")).rejects.toMatchObject({ code: "provider_unavailable" })
    expect(row).toEqual(before)
  })
  it("upgrade requires an existing connected account", async () => {
    row.status = "disconnected"
    await expect(begin()).rejects.toMatchObject({ code: "reconnect_required" })
    expect(intents).toHaveLength(0)
  })
  it("honors full Calendar grant semantics without treating write-only as FreeBusy access", async () => {
    expect(hasCalendarReadScopes(["https://www.googleapis.com/auth/calendar"])).toBe(true)
    expect(hasCalendarReadScopes([CALENDAR_WRITE_SCOPE, CALENDAR_LIST_SCOPE])).toBe(true)
    expect(hasCalendarReadScopes([CALENDAR_WRITE_SCOPE])).toBe(false)
    const { state } = await begin(); mocks.exchange.mockResolvedValue(result(["https://www.googleapis.com/auth/calendar"]))
    await completeCalendarConnection(actor, state, "code")
    expect(row.granted_scopes).toEqual(["https://www.googleapis.com/auth/calendar"])
  })
})
