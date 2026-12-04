import { readFileSync } from "node:fs"
import { createClient } from "@supabase/supabase-js"

/** A disposable native Storage process has no gateway prefix. Keep every byte on loopback. */
export function generatedGrantStorage(actor: string) {
  const origin = process.env.GRANT_PDF_STORAGE_ORIGIN
  if (!origin) return {}
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin))
    throw Error("Expected disposable loopback Storage")
  const token = readFileSync(
    process.env.GRANT_PDF_STORAGE_TOKEN_FILE!,
    "utf8"
  ).trim()
  const client = createClient(origin, token, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "x-coach-house-actor-id": actor },
      fetch: (target, options) => {
        const url = new URL(String(target))
        if (url.origin !== origin || !url.pathname.startsWith("/storage/v1/"))
          throw Error("Unexpected Storage request")
        url.pathname = url.pathname.slice("/storage/v1".length)
        return fetch(url, { ...options, redirect: "error" })
      },
    },
  })
  return { storage: client.storage }
}
