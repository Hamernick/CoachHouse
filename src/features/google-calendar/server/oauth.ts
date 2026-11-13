import "server-only"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { CalendarError, type EncryptedCalendarSecret } from "../types"
import {
  calendarConfig,
  CALENDAR_EXPORT_SCOPE,
  CALENDAR_LIST_SCOPE,
  CALENDAR_READ_SCOPE,
  CALENDAR_AVAILABILITY_SCOPE,
  CALENDAR_WRITE_SCOPE,
} from "./config"
import { encryptCalendarSecret, decryptCalendarSecret } from "./token-crypto"
import { exchangeCalendarCode, refreshCalendarToken } from "./google-api"
import {
  asJson,
  checked,
  emptyCalendarState,
  getConnection,
  stateOf,
  updateConnection,
  type Connection,
} from "./store"
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const aad = (userId: string) => "google-calendar:connection:" + userId

export async function startCalendarConnection(userId: string, upgrade = false) {
  const config = calendarConfig()
  const existing = upgrade ? await getConnection(userId) : null
  if (upgrade && (!existing?.refresh_secret || existing.status !== "connected")) throw new CalendarError("reconnect_required", 409)
  const state = randomBytes(32).toString("base64url")
  const verifier = randomBytes(64).toString("base64url")
  const intentValues = {
        user_id: userId,
        state_sha256: hash(state),
        verifier: asJson(
          encryptCalendarSecret(verifier, "google-calendar:intent:" + userId)
        ),
        expires_at: new Date(Date.now() + 600000).toISOString(),
        requested_capabilities: upgrade ? ["availability", "events"] : [],
        expected_google_subject: existing?.google_subject ?? null,
        expected_connection_revision: existing?.revision ?? null,
  }
  checked(await createSupabaseAdminClient().from("google_calendar_oauth_intents").upsert(intentValues))
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: [
      "openid",
      "email",
      CALENDAR_READ_SCOPE,
      CALENDAR_LIST_SCOPE,
      CALENDAR_EXPORT_SCOPE,
      ...(upgrade ? [CALENDAR_AVAILABILITY_SCOPE, CALENDAR_WRITE_SCOPE] : []),
    ].join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString()
  return url.toString()
}
export async function completeCalendarConnection(
  userId: string,
  state: string,
  code: string
) {
  if (
    !/^[a-zA-Z0-9_-]{43}$/.test(state) ||
    !code ||
    code.length > 4096 ||
    /[\x00-\x20\x7f]/.test(code)
  )
    throw new CalendarError("invalid_state")
  const admin = createSupabaseAdminClient()
  // DELETE RETURNING atomically consumes state; replay and concurrent callbacks fail.
  const intent = checked(
    await admin
      .from("google_calendar_oauth_intents")
      .delete()
      .eq("user_id", userId)
      .eq("state_sha256", hash(state))
      .gt("expires_at", new Date().toISOString())
      .select("*")
      .maybeSingle()
  )
  if (!intent) throw new CalendarError("invalid_state")
  const existing = await getConnection(userId)
  const metadata = z.object({
    requested_capabilities: z.array(z.enum(["availability", "events"])).default([]),
    expected_google_subject: z.string().nullable().optional(), expected_connection_revision: z.string().uuid().nullable().optional(),
  }).safeParse(intent)
  if (!metadata.success) throw new CalendarError("invalid_state", 409)
  const upgrade = metadata.data.requested_capabilities.length > 0
  if (upgrade && (!existing?.refresh_secret || existing.status !== "connected" || existing.google_subject !== metadata.data.expected_google_subject || existing.revision !== metadata.data.expected_connection_revision)) throw new CalendarError("connection_changed", 409)
  const result = await exchangeCalendarCode(
    code,
    decryptCalendarSecret(
      intent.verifier as unknown as EncryptedCalendarSecret,
      "google-calendar:intent:" + userId
    )
  )
  if (upgrade) {
    if (result.subject !== metadata.data.expected_google_subject) throw new CalendarError("connection_changed", 409)
    const required = metadata.data.requested_capabilities.map((capability) => capability === "events" ? CALENDAR_WRITE_SCOPE : CALENDAR_AVAILABILITY_SCOPE)
    if (!result.scopes.includes("https://www.googleapis.com/auth/calendar") && !required.every((scope) => result.scopes.includes(scope))) throw new CalendarError("upgrade_permission_denied", 403)
  }
  let refresh = result.tokens.refresh_token
  if (
    !refresh &&
    existing?.google_subject === result.subject &&
    existing.refresh_secret
  )
    refresh = decryptCalendarSecret(
      existing.refresh_secret as unknown as EncryptedCalendarSecret,
      aad(userId)
    )
  if (!refresh) throw new CalendarError("missing_refresh_token", 409)
  const sameAccount = existing?.google_subject === result.subject
  const values = {
    user_id: userId,
    google_subject: result.subject,
    google_email: result.email,
    refresh_secret: asJson(encryptCalendarSecret(refresh, aad(userId))),
    granted_scopes: result.scopes,
    status: "connected",
    enabled: upgrade ? Boolean(existing?.enabled) : false,
    export_org_id: sameAccount ? existing.export_org_id : null,
    state: asJson(sameAccount ? stateOf(existing) : emptyCalendarState()),
    revision: randomUUID(),
    last_error: null,
    lease_id: null,
    lease_expires_at: null,
    last_synced_at: sameAccount ? existing.last_synced_at : null,
    updated_at: new Date().toISOString(),
  }
  if (existing) await updateConnection(existing, values)
  else checked(await admin.from("google_calendar_connections").insert(values))
}
export async function cancelCalendarConnectionIntent(userId: string, state: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(state)) return
  checked(await createSupabaseAdminClient().from("google_calendar_oauth_intents").delete().eq("user_id", userId).eq("state_sha256", hash(state)))
}
export async function accessToken(row: Connection) {
  if (!row.refresh_secret || row.status !== "connected")
    throw new CalendarError("reconnect_required", 409)
  try {
    return await refreshCalendarToken(
      decryptCalendarSecret(
        row.refresh_secret as unknown as EncryptedCalendarSecret,
        aad(row.user_id)
      )
    )
  } catch (error) {
    if (error instanceof CalendarError && error.code === "reconnect_required")
      await updateConnection(
        row,
        {
          status: "reconnect_required",
          enabled: false,
          refresh_secret: null,
          last_error: error.code,
        },
        true
      )
    throw error
  }
}
