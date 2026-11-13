import "server-only"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { OAuth2Client } from "google-auth-library"
import { GoogleMailError, type MailConnection } from "../types"
import { mailConfig, MAIL_SCOPES, MAIL_READ_SCOPE, MAIL_SEND_SCOPE } from "./config"
import { encryptMailSecret, decryptMailSecret, type EncryptedMailSecret } from "./token-crypto"
import { getMailConnection, mailStore } from "./store"
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const aad = (actorId: string) => `google-mail:connection:${actorId}`
type Actor = { actorId: string; orgId: string }
async function tokenRequest(body: URLSearchParams) {
  let response: Response
  try { response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000) }) }
  catch { throw new GoogleMailError("provider_unavailable", 503) }
  if (!response.ok) throw new GoogleMailError(response.status === 400 || response.status === 401 ? "reconnect_required" : "provider_unavailable", 409)
  const reader = response.body?.getReader()
  if (!reader) throw new GoogleMailError("provider_unavailable", 503)
  const parts: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break
      size += part.value.byteLength
      if (size > 32768) { await reader.cancel(); throw new Error() }
      parts.push(part.value)
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string }
  } catch { throw new GoogleMailError("provider_unavailable", 503) }
  finally { reader.releaseLock() }
}
export async function startMailConnection(actor: Actor) {
  const config = mailConfig(), state = randomBytes(32).toString("base64url"), verifier = randomBytes(64).toString("base64url")
  await mailStore(actor, { op: "intent", stateHash: hash(state), encryptedVerifier: encryptMailSecret(verifier, `google-mail:intent:${actor.actorId}:${actor.orgId}`), expiresAt: new Date(Date.now() + 600000).toISOString() })
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", scope: MAIL_SCOPES.join(" "), access_type: "offline", include_granted_scopes: "true", prompt: "consent select_account", state, code_challenge: hashBase64(verifier), code_challenge_method: "S256" }).toString()
  return url.toString()
}
const hashBase64 = (value: string) => createHash("sha256").update(value).digest("base64url")
export async function completeMailConnection(actor: Actor, state: string, code: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !code || code.length > 4096 || /[\x00-\x20\x7f]/.test(code)) throw new GoogleMailError("invalid_state")
  const config = mailConfig()
  const intent = await mailStore(actor, { op: "consumeIntent", stateHash: hash(state) }) as { encryptedVerifier: EncryptedMailSecret; expectedRevision: string | null; completionToken: string }
  if (!intent) throw new GoogleMailError("invalid_state")
  const tokens = await tokenRequest(new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, code, code_verifier: decryptMailSecret(intent.encryptedVerifier, `google-mail:intent:${actor.actorId}:${actor.orgId}`), grant_type: "authorization_code" }))
  if (!tokens.access_token || !tokens.id_token) throw new GoogleMailError("authorization_denied", 403)
  const scopes = (tokens.scope ?? "").split(" ")
  if (![MAIL_READ_SCOPE, MAIL_SEND_SCOPE].every(scope => scopes.includes(scope))) throw new GoogleMailError("permission_required", 403)
  let subject: string, email: string
  try {
    const ticket = await new OAuth2Client(config.clientId).verifyIdToken({ idToken: tokens.id_token, audience: config.clientId })
    const payload = ticket.getPayload()
    if (!payload?.sub || !payload.email || !payload.email_verified) throw new Error()
    subject = payload.sub; email = payload.email
  } catch { throw new GoogleMailError("authorization_denied", 403) }
  const existing = await getMailConnection(actor.actorId, actor.orgId)
  const refresh = tokens.refresh_token ?? (existing?.subject === subject && existing.refreshSecret ? decryptMailSecret(existing.refreshSecret as EncryptedMailSecret, aad(actor.actorId)) : null)
  if (!refresh) throw new GoogleMailError("missing_refresh_token", 409)
  const connection: MailConnection = { actorId: actor.actorId, subject, email, revision: randomUUID(), status: "connected", scopes, refreshSecret: encryptMailSecret(refresh, aad(actor.actorId)) }
  await mailStore(actor, { op: "connect", connection, expectedRevision: intent.expectedRevision, completionToken: intent.completionToken })
}
export async function mailAccessToken(connection: MailConnection) {
  const config = mailConfig()
  if (connection.status !== "connected" || !connection.refreshSecret || ![MAIL_READ_SCOPE, MAIL_SEND_SCOPE].every(scope => connection.scopes.includes(scope))) throw new GoogleMailError("reconnect_required", 409)
  const tokens = await tokenRequest(new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: decryptMailSecret(connection.refreshSecret as EncryptedMailSecret, aad(connection.actorId)), grant_type: "refresh_token" }))
  if (!tokens.access_token || (tokens.scope && ![MAIL_READ_SCOPE, MAIL_SEND_SCOPE].every(scope => tokens.scope!.split(" ").includes(scope)))) throw new GoogleMailError("reconnect_required", 409)
  return tokens.access_token
}
