import "server-only"

import { OAuth2Client, type TokenPayload } from "google-auth-library"
import { normalizeGoogleDriveWebViewLink } from "../lib"
import { GoogleDriveError, type GoogleDriveErrorCode } from "../types"
import { getGoogleDriveConfig, GOOGLE_DRIVE_SCOPE } from "./config"
import { readBoundedGoogleDriveResponse } from "./knowledge-reader"

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const GOOGLE_REQUEST_TIMEOUT_MS = 10_000
const GOOGLE_REVOKE_TIMEOUT_MS = 5_000

async function boundedGoogleObject(response: Response, signal: AbortSignal) {
  try {
    const parsed: unknown = JSON.parse((await readBoundedGoogleDriveResponse(response, 65536, signal)).toString("utf8"))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid provider metadata")
    signal.throwIfAborted()
    return parsed as Record<string, unknown>
  } catch {
    signal.throwIfAborted()
    throw new GoogleDriveError("provider_unavailable", 503)
  }
}

type TokenResponse = {
  access_token?: string
  refresh_token?: string
  id_token?: string
  scope?: string
}

async function googleRequest(
  url: string,
  init: RequestInit,
  errors: Partial<Record<400 | 403 | 404, GoogleDriveErrorCode>> = {},
) {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      ...(init.signal ? { cache: "no-store", redirect: "error" } : {}),
      signal: init.signal ?? AbortSignal.timeout(GOOGLE_REQUEST_TIMEOUT_MS),
    })
  } catch {
    init.signal?.throwIfAborted()
    throw new GoogleDriveError("provider_unavailable", 503)
  }
  if (!response.ok && init.signal) await response.body?.cancel().catch(() => undefined)
  if (response.status === 401) throw new GoogleDriveError("google_revoked", 409)
  if (response.status === 400 && errors[400]) {
    const code = errors[400]
    throw new GoogleDriveError(code, code === "google_revoked" ? 409 : 400)
  }
  if (response.status === 403 && errors[403]) throw new GoogleDriveError(errors[403], 403)
  if (response.status === 404 && errors[404]) throw new GoogleDriveError(errors[404], 403)
  if (response.status === 403) throw new GoogleDriveError("google_revoked", 409)
  if (response.status === 429) throw new GoogleDriveError("rate_limited", 429)
  if (!response.ok) throw new GoogleDriveError("provider_unavailable", 503)
  return response
}

export async function exchangeGoogleDriveCode(code: string, verifier: string) {
  const config = getGoogleDriveConfig()
  const response = await googleRequest(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      code_verifier: verifier,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
  }, { 400: "authorization_denied" })
  const tokens = (await response.json()) as TokenResponse
  if (!tokens.access_token || !tokens.id_token) {
    throw new GoogleDriveError("authorization_denied", 400)
  }
  const scopes = (tokens.scope ?? "").split(" ").filter(Boolean)
  if (!scopes.includes(GOOGLE_DRIVE_SCOPE)) throw new GoogleDriveError("scope_denied", 400)

  let payload: TokenPayload | undefined
  try {
    const ticket = await new OAuth2Client(config.clientId).verifyIdToken({
      idToken: tokens.id_token,
      audience: config.clientId,
    })
    payload = ticket.getPayload()
  } catch {
    throw new GoogleDriveError("authorization_denied", 400)
  }
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new GoogleDriveError("authorization_denied", 400)
  }
  return { tokens, subject: payload.sub, email: payload.email, scopes }
}

export async function refreshGoogleDriveAccessToken(refreshToken: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const config = getGoogleDriveConfig()
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(GOOGLE_REQUEST_TIMEOUT_MS)]) : undefined
  const response = await googleRequest(TOKEN_URL, {
    method: "POST",
    ...(requestSignal ? { signal: requestSignal } : {}),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
    }),
  }, { 400: "google_revoked" })
  const tokens = (requestSignal ? await boundedGoogleObject(response, requestSignal) : await response.json()) as TokenResponse
  if (signal && tokens.scope !== undefined && !tokens.scope.split(" ").includes(GOOGLE_DRIVE_SCOPE)) throw new GoogleDriveError("scope_denied", 403)
  if (!tokens.access_token) throw new GoogleDriveError("google_revoked", 409)
  return tokens.access_token
}

export async function revokeGoogleDriveToken(token: string) {
  try {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(GOOGLE_REVOKE_TIMEOUT_MS),
    })
  } catch {
    // Local token deletion remains authoritative when Google is unavailable.
  }
}

export async function getGoogleDriveFile(accessToken: string, fileId: string, signal?: AbortSignal, requireEditableSheet = false) {
  signal?.throwIfAborted()
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(GOOGLE_REQUEST_TIMEOUT_MS)]) : undefined
  const fields =
    `id,name,mimeType,modifiedTime,webViewLink,thumbnailLink,driveId,trashed,version,capabilities(${requireEditableSheet ? "canDownload,canEdit" : "canDownload"})`
  const response = await googleRequest(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=${fields}`,
    { headers: { authorization: `Bearer ${accessToken}` },
      ...(requestSignal ? { signal: requestSignal } : {}) },
    { 403: "file_not_authorized", 404: "file_not_authorized" },
  )
  const file = (requestSignal ? await boundedGoogleObject(response, requestSignal) : await response.json()) as Record<string, unknown>
  const webViewLink = normalizeGoogleDriveWebViewLink(file.webViewLink)
  let thumbnailLink: string | null = null
  if (typeof file.thumbnailLink === "string") {
    try {
      const url = new URL(file.thumbnailLink)
      if (
        url.protocol === "https:" &&
        (url.hostname === "googleusercontent.com" ||
          url.hostname.endsWith(".googleusercontent.com"))
      ) {
        thumbnailLink = url.toString()
      }
    } catch {
      thumbnailLink = null
    }
  }
  if (
    file.id !== fileId ||
    typeof file.name !== "string" || file.name.length < 1 || file.name.length > 1024 ||
    typeof file.mimeType !== "string" || file.mimeType.length < 1 || file.mimeType.length > 255 ||
    file.mimeType === "application/vnd.google-apps.folder" ||
    !webViewLink
  ) throw new GoogleDriveError("file_not_authorized", 403)

  if (requireEditableSheet && (file.mimeType !== "application/vnd.google-apps.spreadsheet" ||
      (file.capabilities as { canEdit?: unknown } | null)?.canEdit !== true))
    throw new GoogleDriveError("file_not_authorized", 403)

  return {
    id: fileId,
    name: file.name,
    mimeType: file.mimeType,
    webViewLink,
    thumbnailLink,
    canDownload: (file.capabilities as { canDownload?: boolean } | undefined)?.canDownload === true,
    driveId: typeof file.driveId === "string" ? file.driveId : null,
    version: typeof file.version === "string" && /^\d+$/.test(file.version) ? file.version : null,
    modifiedAt: typeof file.modifiedTime === "string" ? file.modifiedTime : null,
    status: file.trashed === true ? "trashed" : "available",
  } as const
}
