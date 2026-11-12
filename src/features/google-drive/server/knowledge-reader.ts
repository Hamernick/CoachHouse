import "server-only"
import { createHash } from "node:crypto"
import { GoogleDriveError } from "../types"

const MAX_BYTES = 256000
const MAX_CHARACTERS = 200000

/** Bounded text only. No HTML, external assets, OCR or fallback to cached bodies. */
export async function downloadGoogleDriveKnowledgeText(accessToken: string, file: { id: string; mimeType: string }, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const native = file.mimeType === "application/vnd.google-apps.document"
  if (!native && !["text/plain", "text/markdown", "text/x-markdown"].includes(file.mimeType))
    throw new GoogleDriveError("unsupported_preview", 415)
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}${native ? "/export" : ""}`)
  if (native) url.searchParams.set("mimeType", "text/plain")
  else { url.searchParams.set("alt", "media"); url.searchParams.set("supportsAllDrives", "true") }
  const deadline = signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000)
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", redirect: "error", signal: deadline })
  const bytes = await readBoundedGoogleDriveResponse(response, MAX_BYTES, deadline)
  const byteLength = bytes.byteLength
  let decoded: string
  try { decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes) }
  catch { throw new GoogleDriveError("unsupported_preview", 415) }
  const normalized = decoded.replace(/\r\n?/g, "\n").trim()
  if (!normalized) throw new GoogleDriveError("unsupported_preview", 415)
  let end = Math.min(normalized.length, MAX_CHARACTERS)
  if (end < normalized.length && /[\uD800-\uDBFF]/.test(normalized[end - 1])) end--
  deadline.throwIfAborted()
  return { content: normalized.slice(0, end), contentTruncated: end < normalized.length, totalCharacters: normalized.length,
    contentHash: createHash("sha256").update(bytes).digest("hex"), byteLength }
}

/** Cap raw bytes and cancel every reader, including provider metadata responses. */
export async function readBoundedGoogleDriveResponse(response: Response, maximumBytes: number, signal: AbortSignal) {
  if (signal.aborted || !response.ok) await response.body?.cancel().catch(() => undefined)
  signal.throwIfAborted()
  if ([401, 403, 404].includes(response.status)) throw new GoogleDriveError("file_not_authorized", 403)
  if (!response.ok || !response.body) throw new GoogleDriveError("provider_unavailable", 503)
  const reader = response.body.getReader(), chunks: Buffer[] = []
  let byteLength = 0
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    if (Number(response.headers.get("content-length")) > maximumBytes) throw new GoogleDriveError("unsupported_preview", 413)
    for (;;) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done) break
      byteLength += chunk.value.byteLength
      if (byteLength > maximumBytes) throw new GoogleDriveError("unsupported_preview", 413)
      chunks.push(Buffer.from(chunk.value))
    }
  } finally {
    signal.removeEventListener("abort", cancel)
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  return Buffer.concat(chunks, byteLength)
}
