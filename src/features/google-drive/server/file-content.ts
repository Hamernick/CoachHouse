import "server-only"
import { getGoogleDriveFile } from "./google-api"
import { GoogleDriveError } from "../types"
import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { markdownToHtmlLite } from "@/lib/markdown/simple"

const LIMIT = 15 * 1024 * 1024
const THUMBNAIL_LIMIT = 5 * 1024 * 1024

async function readBoundedResponse(response: Response, limit: number) {
  if (Number(response.headers.get("content-length")) > limit)
    throw new GoogleDriveError("invalid", 413)
  const reader = response.body?.getReader()
  if (!reader) throw new GoogleDriveError("provider_unavailable", 503)
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) {
        await reader.cancel()
        throw new GoogleDriveError("invalid", 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks)
}

export async function downloadGoogleDriveThumbnail(
  accessToken: string,
  fileId: string
) {
  const file = await getGoogleDriveFile(accessToken, fileId)
  if (file.status === "trashed" || !file.thumbnailLink)
    throw new GoogleDriveError("file_not_authorized", 403)
  const response = await fetch(file.thumbnailLink, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  })
  if (!response.ok) throw new GoogleDriveError("file_not_authorized", 403)
  const contentType = response.headers.get("content-type")?.split(";")[0]
  if (!contentType?.startsWith("image/"))
    throw new GoogleDriveError("provider_unavailable", 503)
  return {
    bytes: await readBoundedResponse(response, THUMBNAIL_LIMIT),
    contentType,
  }
}

export async function downloadGoogleDriveDocument(
  accessToken: string,
  fileId: string
) {
  const file = await getGoogleDriveFile(accessToken, fileId)
  if (file.status === "trashed")
    throw new GoogleDriveError("file_not_authorized", 403)
  const native = file.mimeType === "application/vnd.google-apps.document"
  if (!native && !/\.(docx?|md|markdown)$/i.test(file.name))
    throw new GoogleDriveError("invalid", 400)
  const url = new URL(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}${native ? "/export" : ""}`
  )
  if (native)
    url.searchParams.set(
      "mimeType",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
  else {
    url.searchParams.set("alt", "media")
    url.searchParams.set("supportsAllDrives", "true")
  }
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  })
  if (!response.ok) throw new GoogleDriveError("file_not_authorized", 403)
  return {
    name: native ? `${file.name}.docx` : file.name,
    bytes: await readBoundedResponse(response, LIMIT),
    sourceUrl: file.webViewLink,
  }
}

export async function downloadGoogleDriveDocumentContent(
  accessToken: string,
  fileId: string
) {
  const file = await getGoogleDriveFile(accessToken, fileId)
  if (file.status !== "available")
    throw new GoogleDriveError("file_not_authorized", 403)
  const native = file.mimeType === "application/vnd.google-apps.document"
  const markdown = /\.(md|markdown)$/i.test(file.name)
  const plain = file.mimeType === "text/plain" || /\.txt$/i.test(file.name)
  if (!native && !markdown && !plain)
    throw new GoogleDriveError("unsupported_preview", 415)
  const url = new URL(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}${native ? "/export" : ""}`
  )
  if (native) url.searchParams.set("mimeType", "text/html")
  else {
    url.searchParams.set("alt", "media")
    url.searchParams.set("supportsAllDrives", "true")
  }
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  })
  if (!response.ok) throw new GoogleDriveError("file_not_authorized", 403)
  const text = (await readBoundedResponse(response, LIMIT)).toString("utf8")
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const html = native
    ? text.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
    : markdown
      ? markdownToHtmlLite(escaped)
      : `<p>${escaped.replace(/\r?\n/g, "<br>")}</p>`
  return { content: sanitizeHtml(html), name: file.name }
}

const exportFormats: Record<string, [string, string]> = {
  "application/vnd.google-apps.document": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  "application/vnd.google-apps.spreadsheet": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  "application/vnd.google-apps.presentation": ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"],
  "application/vnd.google-apps.drawing": ["application/pdf", ".pdf"],
}

export async function openDriveDownload(token: string, fileId: string, signal: AbortSignal) {
  const file = await getGoogleDriveFile(token, fileId, signal)
  if (file.status !== "available" || !file.canDownload) throw new GoogleDriveError("file_not_authorized", 403)
  const format = exportFormats[file.mimeType]
  if (file.mimeType.startsWith("application/vnd.google-apps.") && !format) throw new GoogleDriveError("unsupported_preview", 415)
  const url = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + (format ? "/export" : ""))
  if (format) url.searchParams.set("mimeType", format[0])
  else { url.searchParams.set("alt", "media"); url.searchParams.set("supportsAllDrives", "true") }
  const response = await fetch(url, {
    headers: { authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  })
  if (!response.ok || !response.body) throw new GoogleDriveError("file_not_authorized", 403)
  const name = format && !file.name.toLowerCase().endsWith(format[1]) ? file.name + format[1] : file.name
  return new Response(response.body, { headers: {
    "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(name),
  } })
}
