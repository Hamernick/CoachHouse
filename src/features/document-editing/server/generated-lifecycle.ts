import "server-only"

import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { permanentlyPurgeDocument, type DocumentCleanupActor } from "./file-cleanup"

const trashReceipt = z.strictObject({ fileId: z.uuid(), deletedAt: z.string().nullable() })

export async function setGeneratedDocumentTrash(
 organizationId: string, actorId: string, fileId: string, versionId: unknown, action: "trash" | "restore",
) {
 const reference = z.uuid().safeParse(versionId)
 if (!reference.success) return { status: 400, body: { error: "A saved document version is required." } }
 const client = createSupabaseAdminClient({ actorId, requestTimeoutMs: 15_000 })
 const { data, error } = await client.rpc("set_generated_document_trash", {
  p_org: organizationId, p_actor: actorId, p_file: fileId, p_version: reference.data, p_action: action,
 })
 const saved = trashReceipt.safeParse(data)
 if (error || !saved.success || saved.data.fileId !== fileId)
  return { status: error?.code === "42501" ? 403 : 409, body: { error: "Unable to update this saved document." } }
 return { status: 200, body: { file: { id: fileId, deletedAt: saved.data.deletedAt } } }
}

export async function purgeExpiredGeneratedDocuments(organizationId: string, actor: DocumentCleanupActor) {
 const client = createSupabaseAdminClient({ actorId: actor.actorId, requestTimeoutMs: 15_000 })
 const { data, error } = await client.rpc("list_expired_generated_document_trash", {
  p_org: organizationId, p_actor: actor.actorId,
 })
 if (error) return
 for (const fileId of data ?? []) await permanentlyPurgeDocument(organizationId, fileId, actor, true)
}
