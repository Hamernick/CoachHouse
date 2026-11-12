import "server-only"
import { createHash } from "node:crypto"
import { readGoogleDriveKnowledgeDocument } from "@/features/google-drive"
import { readOrganizationProfileForProjection } from "@/lib/organization/profile-read"
import { resolveOrganizationDocumentStorageAccess } from "@/lib/organization/document-storage-access"
import { filterAiDocumentCopies } from "@/lib/organization/document-ai-copies"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { resolveCoreDocumentSource } from "@/lib/roadmap/core-document-source"
import type { RoadmapSection } from "@/lib/roadmap/types"
import { getDocumentEditorHref } from "@/lib/workspace/editor-navigation"
import type { KnowledgeRecord } from "../research-types"
import { loadResearchContext, type ResearchContext } from "./research-context"
import { KnowledgeChangedError } from "./knowledge-failure"

/** Server-only source identity. Never projected into tool content or citations. */
export type DriveKnowledgeRecord = KnowledgeRecord & {
  drive: { fileId: string; bindingFingerprint: string; read?: {
    executionIdentity: string; providerVersion: string; modifiedAt: string | null;
    name: string; mimeType: string; contentHash: string; byteLength: number;
  } }
}
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
export function isDriveKnowledgeRecord(record: KnowledgeRecord): record is DriveKnowledgeRecord {
  return record.id.startsWith("document:") && "drive" in record && Boolean(record.drive)
}

/** Discovery exposes only the existing authorized binding, never a cached body. */
export function driveKnowledgeRecord(section: RoadmapSection): DriveKnowledgeRecord | undefined {
  if (resolveCoreDocumentSource(section) !== "google_drive" || !section.driveSource) return undefined
  return { id: `document:${section.id}`, kind: "document", title: section.title.slice(0,240),
    content: "Linked Google Drive document metadata only; contents have not been read.",
    contentAvailable: false, revision: section.lastUpdated, href: getDocumentEditorHref(section.slug),
    drive: { fileId: section.driveSource.fileId, bindingFingerprint: hash({ id: section.id, title: section.title,
      revision: section.lastUpdated, slug: section.slug, source: section.driveSource }) } }
}

/** Every explicit read rechecks the canonical workspace binding around the
 * viewer-owned provider read. Old editor text is never a Drive fallback. */
export async function readKnowledgeDrive(context: ResearchContext, record: DriveKnowledgeRecord, signal?: AbortSignal): Promise<DriveKnowledgeRecord> {
  const currentBinding = async () => {
    signal?.throwIfAborted()
    const current = await loadResearchContext(context.target, false, { includeDataViewSources: false })
    if (current.user.id !== context.user.id || current.target.organizationId !== context.target.organizationId || current.canvasId !== context.canvasId)
      throw new Error("Document access is unavailable.")
    const access = await resolveOrganizationDocumentStorageAccess({supabase:current.supabase,orgId:current.target.organizationId})
    if ("error" in access || !access.hasStorageAccess) throw new Error("Document access is unavailable.")
    const {data,error} = await readOrganizationProfileForProjection(current.supabase,current.target.organizationId,current.user.id,
      signal ? AbortSignal.any([signal,AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000))
    signal?.throwIfAborted()
    if (error || !data) throw new Error("Document access is unavailable.")
    const section = resolveRoadmapSections(data.profile).find(value => `document:${value.id}` === record.id)
    if (!section || !(await filterAiDocumentCopies([section],current.target.organizationId,current.user.id,
      {organizationId:current.target.organizationId,canvasId:current.canvasId})).length) throw new Error("Document access is unavailable.")
    const fresh = driveKnowledgeRecord(section)
    if (!fresh || fresh.drive.bindingFingerprint !== record.drive.bindingFingerprint) throw new KnowledgeChangedError()
    signal?.throwIfAborted()
    return fresh
  }
  await currentBinding()
  const read = await readGoogleDriveKnowledgeDocument({userId:context.user.id,fileId:record.drive.fileId,signal})
  const fresh = await currentBinding()
  signal?.throwIfAborted()
  if (read.fileId !== fresh.drive.fileId) throw new KnowledgeChangedError()
  return {...fresh,content:read.content.trim() ? read.content : "No readable text was found. Images and unsupported content were not read.",
    contentAvailable:Boolean(read.content.trim()),...(read.content.trim() ? {} : {availability:"empty" as const}),
    contentTruncated:read.contentTruncated,contentScope:"text",
    nativeTextHash:read.contentHash,nativeTextLength:read.totalCharacters,
    drive:{...fresh.drive,read:{executionIdentity:read.executionIdentity,providerVersion:read.providerVersion,
      modifiedAt:read.modifiedAt,name:read.name,mimeType:read.mimeType,contentHash:read.contentHash,byteLength:read.byteLength}}}
}
