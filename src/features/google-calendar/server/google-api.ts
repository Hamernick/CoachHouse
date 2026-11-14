import "server-only"
import { OAuth2Client } from "google-auth-library"
import { CalendarError, type CalendarChoice } from "../types"
import {
  calendarConfig,
  hasCalendarReadScopes,
} from "./config"

// Keep the request deadline active through streamed body consumption.
const responseSignals = new WeakMap<Response, AbortSignal>()
const MAX_CALENDAR_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_AUTH_RESPONSE_BYTES = 64 * 1024
async function boundedJson<T>(response: Response, limit: number, callerSignal?: AbortSignal): Promise<T> {
  const signal = responseSignals.get(response) ?? callerSignal
  const reader = response.body?.getReader()
  const cancel = () => { void reader?.cancel().catch(() => {}) }
  signal?.addEventListener("abort", cancel, { once: true })
  try {
    if (signal?.aborted) throw new Error("aborted")
    const length = Number(response.headers.get("content-length"))
    if (Number.isFinite(length) && length > limit) throw new CalendarError("calendar_too_large", 422)
    if (!reader) throw new Error("missing body")
    const chunks: Uint8Array[] = []
    let bytes = 0
    while (true) {
      const { done, value } = await reader.read()
      if (signal?.aborted) throw new Error("aborted")
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) throw new CalendarError("calendar_too_large", 422)
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8")) as T
  } catch (error) {
    cancel()
    if (callerSignal?.aborted) throw new CalendarError("canceled", 499)
    if (error instanceof CalendarError) throw error
    throw new CalendarError("provider_unavailable", 503)
  } finally {
    signal?.removeEventListener("abort", cancel)
    reader?.releaseLock()
  }
}

export async function googleFetch(url: string, init: RequestInit = {}) {
  if (init.signal?.aborted) throw new CalendarError("canceled", 499)
  const signal = init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(10000)])
    : AbortSignal.timeout(10000)
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal,
    })
  } catch {
    if (init.signal?.aborted) throw new CalendarError("canceled", 499)
    throw new CalendarError("provider_unavailable", 503)
  }
  responseSignals.set(response, signal)
  if (response.status === 401)
    throw new CalendarError("reconnect_required", 409)
  if (response.status === 429) throw new CalendarError("rate_limited", 429)
  if (response.status === 403) {
    const failure = await boundedJson<{ error?: { errors?: { reason?: string }[] } }>(response, MAX_AUTH_RESPONSE_BYTES, init.signal ?? undefined)
    const reasons = Array.isArray(failure?.error?.errors)
      ? failure.error.errors.flatMap((item) => typeof item?.reason === "string" ? [item.reason] : [])
      : []
    if (reasons.some((reason: string) => /[Rr]ateLimit|quota/.test(reason)))
      throw new CalendarError("rate_limited", 429)
    throw new CalendarError("calendar_unavailable", 403)
  }
  return response
}
type TokenResponse = {
  access_token?: string
  refresh_token?: string
  id_token?: string
  scope?: string
}
export async function exchangeCalendarCode(code: string, verifier: string) {
  const config = calendarConfig()
  const response = await googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
    }),
  })
  if (!response.ok) throw new CalendarError("authorization_denied")
  const tokens = await boundedJson<TokenResponse>(response, MAX_AUTH_RESPONSE_BYTES)
  if (!tokens.access_token || !tokens.id_token)
    throw new CalendarError("authorization_denied")
  const scopes = (tokens.scope ?? "").split(" ")
  if (
    !hasCalendarReadScopes(scopes)
  )
    throw new CalendarError("scope_denied")
  try {
    const ticket = await new OAuth2Client(config.clientId).verifyIdToken({
      idToken: tokens.id_token,
      audience: config.clientId,
    })
    const payload = ticket.getPayload()
    if (!payload?.sub || !payload.email || !payload.email_verified)
      throw new Error()
    return { tokens, subject: payload.sub, email: payload.email, scopes }
  } catch {
    throw new CalendarError("authorization_denied")
  }
}
export async function refreshCalendarToken(refreshToken: string) {
  const config = calendarConfig()
  const response = await googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  })
  if (response.status === 400)
    throw new CalendarError("reconnect_required", 409)
  if (!response.ok) throw new CalendarError("provider_unavailable", 503)
  const token = await boundedJson<TokenResponse>(response, MAX_AUTH_RESPONSE_BYTES)
  if (!token.access_token) throw new CalendarError("reconnect_required", 409)
  return token.access_token
}
export async function calendarRequest<T>(
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set("authorization", "Bearer " + token)
  headers.set("content-type", "application/json")
  const response = await googleFetch(
    "https://www.googleapis.com/calendar/v3/" + path,
    {
      ...init,
      headers,
    }
  )
  if ([404, 410, 409, 412].includes(response.status))
    throw new CalendarError("google_" + response.status, response.status)
  if (!response.ok) throw new CalendarError("provider_unavailable", 503)
  if (response.status === 204) return undefined as T
  return boundedJson<T>(response, MAX_CALENDAR_RESPONSE_BYTES, init.signal ?? undefined)
}
export async function listCalendarChoices(
  token: string
): Promise<CalendarChoice[]> {
  const choices: CalendarChoice[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 20; page++) {
    const params = new URLSearchParams({
      maxResults: "250",
      minAccessRole: "reader",
      fields: "nextPageToken,items(id,summary,timeZone,deleted)",
    })
    if (pageToken) params.set("pageToken", pageToken)
    const result = await calendarRequest<{
      items?: {
        id: string
        summary?: string
        timeZone?: string
        deleted?: boolean
      }[]
      nextPageToken?: string
    }>(token, "users/me/calendarList?" + params)
    choices.push(
      ...(result.items ?? [])
        .filter((item) => !item.deleted)
        .map((item) => ({
          id: item.id,
          name: item.summary?.slice(0, 500) ?? "Calendar",
          timeZone: item.timeZone ?? "UTC",
        }))
    )
    pageToken = result.nextPageToken
    if (!pageToken) return choices
  }
  throw new CalendarError("calendar_too_large", 422)
}
