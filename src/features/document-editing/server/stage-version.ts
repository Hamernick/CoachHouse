import "server-only"
import { createHash } from "node:crypto"
import { z } from "zod"
import { assertPrivateOrganizationReadWindow } from "@/lib/organization/private-storage-link"
import { readCompleteBytes } from "./read-local-document"
import { DOCUMENT_EDIT_BYTES } from "../lib/contracts"

import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase"
import { contentHash, readVersionContent } from "./version-reader"
import { DocumentRoomError } from "../lib/room-client"

/** Immutable Storage API upload. Verify a retry's existing object instead of
 * overwriting it. No direct storage.objects writes or fabricated success. */
export async function stageVersionObject(client: SupabaseClient<Database>, orgId: string, path: string, content: string) {
  if(!path.startsWith(`${orgId}/library/versions/`) || path.split("/").includes(".."))
    throw new DocumentRoomError("access","This stage is outside the document library.")
  const bytes=new TextEncoder().encode(content)
  const hash=contentHash(content)
  const uploaded=await client.storage.from("org-documents").upload(path,bytes,{contentType:"text/markdown",upsert:false,cacheControl:"0"})
  if(uploaded.error) {
    if(String(uploaded.error.statusCode)!=="409")
      throw new DocumentRoomError("unavailable","Could not stage this Save. Retry the same request; the original is unchanged.")
    await readVersionContent(client,{storage_path:path,org_id:orgId,size_bytes:bytes.byteLength,content_hash:hash})
  }
  return {hash,size:bytes.byteLength}
}

type Client = SupabaseClient<Database>
type StageAddress = {
  organizationId: string
  fileId: string
  requestId: string
}

function checkAddress({ organizationId, fileId, requestId }: StageAddress) {
  if (
    ![organizationId, fileId, requestId].every(
      (id) => z.uuid().safeParse(id).success
    )
  )
    throw new DocumentRoomError("invalid", "Invalid document stage address.")
}

type GeneratedFormat = "pdf" | "pptx"
const mimeTypes = { pdf: "application/pdf", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" } as const

function generatedPath(address: StageAddress, format: GeneratedFormat) {
  checkAddress(address)
  return `${address.organizationId}/library/versions/${address.fileId}/${address.requestId}.${format}`
}

async function readObject(client: Client, orgId: string, path: string) {
  await assertPrivateOrganizationReadWindow(orgId)
  const result = await client.storage
    .from("org-documents")
    .download(
      path,
      {},
      { cache: "no-store", signal: AbortSignal.timeout(15000) }
    )
    .asStream()
  if (result.error || !result.data)
    throw new DocumentRoomError(
      "unavailable",
      "Could not confirm the staged bytes."
    )
  const bytes = await readCompleteBytes(new Response(result.data))
  await assertPrivateOrganizationReadWindow(orgId)
  return bytes
}

async function uploadReserved(
  client: Client,
  orgId: string,
  path: string,
  bytes: Uint8Array,
  contentType: string,
  verifyUpload: boolean
) {
  const { error } = await client.storage
    .from("org-documents")
    .upload(path, bytes, { contentType, upsert: false, cacheControl: "0" })
  if (error && error.status !== 409 && String(error.statusCode) !== "409")
    throw new DocumentRoomError(
      "unavailable",
      "Could not stage this Save. Retry the same request."
    )
  if (error || verifyUpload) {
    const stored = await readObject(client, orgId, path)
    if (!Buffer.from(bytes).equals(stored))
      throw new DocumentRoomError(
        "conflict",
        "The staged bytes differ from this Save."
      )
  }
  return {
    hash: createHash("sha256").update(bytes).digest("hex"),
    size: bytes.byteLength,
  }
}

/** Stage only bounded application-rendered bytes at the reservation's exact address. */
export async function stageGeneratedDocument(
  client: Client, address: StageAddress, bytes: Uint8Array, format: GeneratedFormat
) {
  const path = generatedPath(address, format)
  const signature = format === "pdf" ? Buffer.from("%PDF-") : Buffer.from([0x50, 0x4b, 0x03, 0x04])
  if (!bytes.length || bytes.length > DOCUMENT_EDIT_BYTES || !Buffer.from(bytes.subarray(0, signature.length)).equals(signature))
    throw new DocumentRoomError("invalid", "This file is outside the supported version format or size.")
  return uploadReserved(client, address.organizationId, path, bytes, mimeTypes[format], true)
}

/** The caller reauthorizes the version receipt both before and after reading. */
export async function readGeneratedDocument(
  client: Client, address: StageAddress, expected: { size: number; hash: string }, format: GeneratedFormat
) {
  const bytes = await readObject(client, address.organizationId, generatedPath(address, format))
  if (bytes.length !== expected.size || createHash("sha256").update(bytes).digest("hex") !== expected.hash)
    throw new DocumentRoomError("conflict", "The saved file failed verification.")
  return bytes
}

// Preserve callers of the original PDF stage and reader.
export const stageGeneratedPdf = (client: Client, address: StageAddress, bytes: Uint8Array) =>
  stageGeneratedDocument(client, address, bytes, "pdf")
export const readGeneratedPdf = (client: Client, address: StageAddress, expected: { size: number; hash: string }) =>
  readGeneratedDocument(client, address, expected, "pdf")
