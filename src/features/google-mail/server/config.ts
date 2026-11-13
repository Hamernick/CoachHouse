import "server-only"
import { env } from "@/lib/env"
import { GoogleMailError } from "../types"
export const MAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
export const MAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
export const MAIL_SCOPES = ["openid", "email", MAIL_READ_SCOPE, MAIL_SEND_SCOPE]
export function mailConfig() {
  const { GOOGLE_MAIL_ENABLED: enabled, GOOGLE_MAIL_CLIENT_ID: clientId, GOOGLE_MAIL_CLIENT_SECRET: clientSecret, GOOGLE_MAIL_REDIRECT_URI: redirectUri } = env
  if (enabled !== "true" || !clientId || !clientSecret || !redirectUri || !env.GOOGLE_MAIL_TOKEN_ENCRYPTION_KEYS || !env.GOOGLE_MAIL_TOKEN_ENCRYPTION_CURRENT_VERSION) throw new GoogleMailError("not_configured", 503)
  let url: URL
  try { url = new URL(redirectUri) } catch { throw new GoogleMailError("not_configured", 503) }
  if (!(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname !== "/api/integrations/google-mail/callback") throw new GoogleMailError("not_configured", 503)
  return { clientId, clientSecret, redirectUri }
}
export function mailConfigured() { try { mailConfig(); return true } catch { return false } }
