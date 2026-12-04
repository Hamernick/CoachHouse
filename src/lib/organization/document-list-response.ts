import "server-only"
import { createHash } from "node:crypto"
import { NextResponse } from "next/server"

/** Call only after projecting the current actor's readable rows and capabilities. */
export function documentListResponse(request: Request, data: unknown, extraHeaders?: HeadersInit) {
  const body = JSON.stringify(data)
  const tag = '"' + createHash("sha256").update(body).digest("base64url") + '"'
  const headers = new Headers(extraHeaders)
  headers.set("Cache-Control", "private, no-store")
  headers.set("ETag", tag)
  if (request.headers.get("if-none-match") === tag) return new NextResponse(null, { status: 304, headers })
  headers.set("Content-Type", "application/json")
  return new NextResponse(body, { headers })
}
