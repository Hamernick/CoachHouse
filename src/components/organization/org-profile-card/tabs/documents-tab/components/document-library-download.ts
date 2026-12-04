import { documentFolderLibrary, type DocumentFolder } from "@/lib/organization/document-library-folders"
import { profileDocumentLibrarySchema } from "@/lib/organization/document-library-schema"
import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { saveDownloadBlob } from "@/lib/download-file"
import { documentLibraryUrl, type DocumentLibraryScope } from "../hooks/use-document-library-read"
import { isEmptyDocumentSlot, type LibraryItem } from "./documents-library-items"

const safeName = (name: string) => Array.from(name, char =>
  char.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(char) ? "_" : char
).join("").replace(/^[. ]+|[. ]+$/g, "") || "Untitled"
const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

async function read(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal, cache: "no-store" })
  if (!res.ok) throw new Error(res.status === 403 || res.status === 401 ? "You no longer have download access to this file." : "The file could not be downloaded. Check your access and try again.")
  return res
}

async function sourceFile(item: LibraryItem, scope: DocumentLibraryScope, signal: AbortSignal) {
  const get = (path: string) => read(documentLibraryUrl(path, scope), signal)
  let response: Response
  let filename: string
  if (item.driveDocument || item.coreDriveSource) {
    if (item.coreDriveSource && item.row?.source === "roadmap") {
      const params = new URLSearchParams({ sectionId: item.row.section.id, userId: scope.userId,
        revision: item.row.section.lastUpdated ?? "", fileId: item.coreDriveSource.fileId, download: "true" })
      response = await get("/api/integrations/google-drive/roadmap-content?" + params)
    } else if (item.driveDocument) {
      response = await get("/api/integrations/google-drive/documents/" + encodeURIComponent(item.driveDocument.id))
    } else throw new Error("The Drive source is unavailable.")
    filename = decodeURIComponent(response.headers.get("content-disposition")?.match(/filename\*=UTF-8''(.+)$/i)?.[1] ?? "") || item.name
  } else if (item.previewPath) {
    const downloadFlag = item.uploadedFile ? "true" : "1"
    const source = await (await get(item.previewPath + "&download=" + downloadFlag)).json()
    if (typeof source.url !== "string") throw new Error("The file is unavailable.")
    response = await read(source.url, signal)
    filename = item.uploadedFile?.name ?? (item.row?.source === "upload" ? item.row.document?.name :
      item.row?.source === "policy" ? item.row.policy.document?.name : null) ?? item.name
  } else if (item.note) {
    const { readNote } = await import("@/features/workspace-particles/client")
    const note = await readNote(item.note, scope.organizationId, signal, scope.userId)
    response = new Response(note.body.content, { headers: { "content-type": "text/plain;charset=utf-8" } })
    filename = item.name + ".txt"
  } else {
    const profile = profileDocumentLibrarySchema.parse(await (await get("/api/account/organization-document-library")).json())
    if (profile.userId !== scope.userId || profile.organizationId !== scope.organizationId) throw new Error("Your workspace changed.")
    if (item.row?.source === "roadmap") {
      const id = item.row.section.id
      const section = profile.roadmapSections.find(s => s.id === id)
      if (!section || (section.documentSource ?? (section.driveSource ? "google_drive" : "editor")) === "google_drive" || !section.hasContent && !section.content) throw new Error("The document is unavailable.")
      const headers = ["category","description","costType","unit","units","costPerUnit","totalCost"] as const
      const table = section.budgetRows?.length ? "<table><thead><tr>" + ["Category","Description","Cost type","Unit","Units","Cost per unit","Total cost"].map(h => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" +
        section.budgetRows.map(row => "<tr>" + headers.map(key => "<td>" + escape(row[key]) + "</td>").join("") + "</tr>").join("") + "</tbody></table>" : ""
      response = new Response('<!doctype html><meta charset="utf-8"><title>' + escape(section.title) + "</title><h1>" + escape(section.title) + "</h1>" + sanitizeHtml(section.content ?? "") + table)
      filename = item.name + ".html"
    } else if (item.row?.source === "policy") {
      const id = item.row.policy.id
      const policy = profile.policyEntries.find(p => p.id === id)
      if (!policy || policy.document?.path) throw new Error("The policy changed. Reopen Files and try again.")
      response = new Response([policy.title, policy.summary, policy.categories.join(", "), policy.status].join("\n\n"))
      filename = item.name + ".txt"
    } else throw new Error("This file has no content to download.")
  }
  const extension = filename.match(/\.[\w-]{1,12}$/)?.[0] ?? ""
  if (item.displayName) filename = item.displayName + (item.displayName.toLowerCase().endsWith(extension.toLowerCase()) ? "" : extension)
  return { name: safeName(filename), response }
}

export async function readChatAttachment(item: LibraryItem, scope: DocumentLibraryScope, signal: AbortSignal) {
  const { name, response } = await sourceFile(item, scope, signal)
  signal.throwIfAborted()
  const reader = response.body?.getReader()
  if (!reader) throw new Error("This file is empty.")
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 8000) {
        await reader.cancel()
        throw new Error("Chat attachments support up to 2,000 characters.")
      }
      chunks.push(new Uint8Array(value))
    }
  } finally { reader.releaseLock() }
  if (!size) throw new Error(item.note ? "This note is empty. Add text before attaching it to chat." : "This file is empty.")
  return new File(chunks, name, { type: "text/plain" })
}

export async function readLibraryFile(item: LibraryItem, scope: DocumentLibraryScope, signal: AbortSignal, byteLimit?: number) {
  const { name, response } = await sourceFile(item, scope, signal)
  const blob = byteLimit === undefined ? await response.blob() : await readBoundedBlob(response, byteLimit)
  signal.throwIfAborted()
  return new File([blob], name, { type: blob.type || item.uploadedFile?.mimeType || "" })
}

async function readBoundedBlob(response: Response, byteLimit: number) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("This file is empty.")
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > byteLimit) throw new Error("Choose a spreadsheet under 1 MB.")
      chunks.push(new Uint8Array(value))
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  return new Blob(chunks, { type: response.headers.get("content-type") ?? "" })
}

export async function downloadLibraryFile(item: LibraryItem, scope: DocumentLibraryScope, signal: AbortSignal) {
  const file = await readLibraryFile(item, scope, signal)
  saveDownloadBlob(file, file.name)
}

export async function downloadLibraryFolder(id: string, files: LibraryItem[], scope: DocumentLibraryScope, canvas: string, signal: AbortSignal) {
  const load = async () => documentFolderLibrary.parse(await (await read(documentLibraryUrl("/api/account/document-folders?canvas=" + encodeURIComponent(canvas), scope), signal)).json())
  const directory = await load()
  const byId = new Map(files.map(file => [file.id, file]))
  const root = directory.folders.find(folder => folder.id === id)
  if (!root) throw new Error("This folder is unavailable.")
  let remaining = 128 * 1024 * 1024
  const entries: Record<string, Uint8Array<ArrayBuffer>> = Object.create(null)
  const visited = new Set<string>()
  async function collect(folder: DocumentFolder, path: string) {
    if (visited.has(folder.id)) throw new Error("Invalid folder hierarchy.")
    visited.add(folder.id)
    entries[path + "/"] = new Uint8Array()
    const names = new Set<string>()
    function unique(name: string) {
      const dot = name.lastIndexOf(".")
      let result = name
      for (let i = 2; names.has(result.toLowerCase()); i++)
        result = dot > 0 ? name.slice(0,dot) + " (" + i + ")" + name.slice(dot) : name + " (" + i + ")"
      names.add(result.toLowerCase())
      return path + "/" + result
    }
    for (const child of directory.folders.filter(f => f.parentId === folder.id)) await collect(child, unique(safeName(child.name)))
    for (const key of folder.items) {
      const file = byId.get(key)
      if (!file) throw new Error("The folder contents changed. Reopen Files and try again.")
      if (isEmptyDocumentSlot(file) || file.deleted) continue
      const { name, response } = await sourceFile({ ...file, displayName: directory.aliases[key] }, scope, signal)
      if (!response.body) throw new Error("The file content is unavailable.")
      const reader = response.body.getReader()
      const chunks: Uint8Array<ArrayBuffer>[] = []
      try {
        while (true) {
          signal.throwIfAborted()
          const chunk = await reader.read()
          if (chunk.done) break
          remaining -= chunk.value.length
          if (remaining < 0) throw new Error("This folder exceeds the 128 MB ZIP limit. Download its subfolders separately.")
          chunks.push(new Uint8Array(chunk.value))
        }
      } finally { await reader.cancel().catch(() => undefined) }
      entries[unique(name)] = new Uint8Array(await new Blob(chunks).arrayBuffer())
    }
  }
  await collect(root, safeName(root.name))
  const signature = (folders: DocumentFolder[]) => JSON.stringify(folders.filter(f => visited.has(f.id) || f.parentId && visited.has(f.parentId)))
  if (signature(directory.folders) !== signature((await load()).folders)) throw new Error("The folder changed during download. Try again.")
  const { zipSync } = await import("fflate")
  signal.throwIfAborted()
  saveDownloadBlob(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), safeName(root.name) + ".zip")
}
