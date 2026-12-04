"use server"

import { createHash } from "node:crypto"
import { z } from "zod"
import { saveRoadmapSectionAction } from "@/actions/roadmap"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { resolveDocumentCapabilities } from "@/lib/organization/document-capabilities"
import { filterAiDocumentCopies } from "@/lib/organization/document-ai-copies"
import { readOrganizationProfileForProjection } from "@/lib/organization/profile-read"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { escapeHtml, plainTextToNarrativeHtml } from "@/lib/roadmap/organization-narratives"
import { resolveCoreDocumentSource } from "@/lib/roadmap/core-document-source"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { emailRecipientsSchema, type EmailRecipients } from "@/lib/roadmap/email-recipients"
import { managedEmailDraftSchema } from "./lib/managed-communication-draft"
import { parseManagedDocumentDraft } from "./lib/managed-document-draft"
import { verifiedPublicGrantDocument, publicGrantDocumentReceipt } from "./server/saved-public-grant-document"
import { binaryDocumentProvenance, documentSourceRevision, renderDocumentDownload, sameExportSource, type BinaryDocumentProvenance } from "./server/managed-document-download"
import type { saveGrantFile } from "./server/generated-grant-file"
import { readResearchRun } from "./server/research-run"

const request = z.strictObject({ organizationId: z.uuid(), canvasId: z.uuid().nullable(), runId: z.uuid() })
const unavailable = { error: "Document unavailable. Reopen the chat and check your access." }

async function authorizedDraft(input: unknown) {
  const { organizationId, canvasId, runId } = request.parse(input)
  const { activeOrg, supabase, user } = await resolveAuthenticatedAppContext()
  if (activeOrg.orgId !== organizationId) throw new Error("Workspace changed.")
  const snapshot = await readResearchRun(runId, { mode: "new_objective", revision: 0, organizationId, canvasId }, { requireManagedChat: true })
  const result = snapshot.result
  const draft = snapshot.status === "succeeded" && result?.responseKind === "answer"
    ? parseManagedDocumentDraft(result.summary) : null
  if (!draft || !result) throw new Error("The completed document draft is unavailable.")
  const origin = { organizationId, userId: user.id, runId, canvasId }
  const grantDocument = result.sources.length ? await verifiedPublicGrantDocument(origin, result) : null
  return { ...origin, supabase, sectionId: "chat-document-" + runId, draft, sourceCount: result.sources.length, grantDocument }
}

async function readSavedDraft(scope: Awaited<ReturnType<typeof authorizedDraft>>) {
  const { supabase, userId, organizationId, sectionId } = scope
  if (scope.sourceCount && !scope.grantDocument) throw Error("Document source unavailable")
  const promoted = scope.grantDocument ? await publicGrantDocumentReceipt(scope, scope.grantDocument) : null
  const access = await resolveDocumentCapabilities(supabase, userId, organizationId)
  if ("error" in access || access.access.orgId !== organizationId) throw new Error("Document access changed.")
  const current = await readOrganizationProfileForProjection(access.access.supabase, organizationId, userId, AbortSignal.timeout(10000))
  if (current.error || !current.data) throw new Error("Document could not be loaded.")
  const saved = resolveRoadmapSections(current.data.profile ?? {}).find(section => section.id === sectionId)
  if (!saved) {
    if (promoted?.state === "saved") throw Error("Document changed")
    return null
  }
  if (promoted && (promoted.state !== "saved" || saved.lastUpdated !== promoted.updatedAt || saved.isPublic)) throw Error("Document changed")
  const [allowed] = await filterAiDocumentCopies([saved], organizationId, userId)
  if (!allowed || resolveCoreDocumentSource(allowed) !== "editor") throw new Error("Document access changed.")
  const isGrantDraft = scope.grantDocument?.documentKind === "grant_plan"
  const fileVersions = isGrantDraft ? (access.capabilities.canEdit ? "edit" as const : "read" as const) : null
  return { ...allowed, fileVersions, canEdit: access.capabilities?.canEdit === true }
}

async function privateEditorSource(scope: Awaited<ReturnType<typeof authorizedDraft>>, format: FileFormat) {
  if (scope.sourceCount || scope.grantDocument) return null
  const procedure = format === "pptx" ? "private_editor_presentation_source" : "private_editor_pdf_source"
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.userId }).rpc(procedure, {
    p_org: scope.organizationId, p_actor: scope.userId, p_canvas: scope.canvasId, p_run: scope.runId,
  })
  if (error) return null
  return z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/), canEdit: z.boolean() }).safeParse(data).data ?? null
}

type DocumentReference = { id: string; title: string; emailHtml?: string; emailRecipients?: EmailRecipients }
type DocumentUnavailable = { error: string }

function documentReference(section: DocumentReference & { content?: string }, email = false) {
  return { id: section.id, title: section.title, ...(email && section.emailRecipients ? { emailRecipients: section.emailRecipients } : {}),
    ...(email && typeof section.content === "string" ? { emailHtml: sanitizeHtml(section.content) } : {}) }
}

export async function readManagedDocument(input: unknown): Promise<{ document: DocumentReference | null } | DocumentUnavailable> {
  try {
    const scope = await authorizedDraft(input)
    const saved = await readSavedDraft(scope)
    return { document: saved ? documentReference(saved, scope.draft.kind === "email_draft") : null }
  } catch { return unavailable }
}

const emailEditSchema = managedEmailDraftSchema.omit({ kind: true }).extend({ recipients: emailRecipientsSchema.optional() })

export async function saveManagedDocument(input: unknown, emailEdit?: z.infer<typeof emailEditSchema>): Promise<{ document: DocumentReference } | DocumentUnavailable> {
  try {
    const scope = await authorizedDraft(input)
    const { organizationId, userId, sectionId, draft, sourceCount, grantDocument } = scope
    const email = draft.kind === "email_draft"
    if (emailEdit !== undefined && (!email || sourceCount)) return unavailable
    const edited = emailEdit === undefined ? null : emailEditSchema.parse(emailEdit)
    if (sourceCount) {
      if (!grantDocument) return { error: "This draft uses sources with separate access. It cannot be saved as a standalone document yet." }
      const access = await resolveDocumentCapabilities(scope.supabase, userId, organizationId)
      if ("error" in access || access.access.orgId !== organizationId || !access.capabilities.canEdit) return unavailable
      const { data, error } = await access.access.supabase.from("organizations").select("profile,updated_at").eq("user_id", organizationId).maybeSingle()
      if (error || !data?.updated_at) return unavailable
      const profile = data.profile ?? {}
      if (typeof profile !== "object" || Array.isArray(profile)) return unavailable
      const receipt = await publicGrantDocumentReceipt(scope, grantDocument, {
        profile, revision: data.updated_at, support: "supportAccess" in access.access && access.access.supportAccess === true,
      })
      if (receipt.state !== "saved") return unavailable
      const saved = await readSavedDraft(scope)
      return saved ? { document: documentReference(saved, email) } : unavailable
    }
    const content = draft.kind === "presentation_draft"
      ? draft.body.trim().split(/\r?\n[ \t]*\r?\n+/).map(block => {
          const [heading, ...lines] = block.trim().split(/\r?\n/)
          return `<h2>${escapeHtml(heading)}</h2>` + (lines.length ? plainTextToNarrativeHtml(lines.join("\n")) : "")
        }).join("")
      : plainTextToNarrativeHtml(edited?.body ?? draft.body)
    const saved = await saveRoadmapSectionAction({
      expectedOrganizationId: organizationId, expectedUserId: userId, expectedLastUpdated: null, sectionId,
      createOnly: true, ...(edited?.recipients ? { emailRecipients: edited.recipients } : {}), ...(email ? { particleKind: "email" } : {}), title: edited?.subject ?? draft.title, content, isPublic: false, status: "in_progress",
    })
    if ("error" in saved || saved.section.id !== sectionId) return { error: "Save could not be confirmed. Retry to recover the same document." }
    if (edited && (saved.section.title !== edited.subject || sanitizeHtml(saved.section.content) !== sanitizeHtml(content) ||
      JSON.stringify(saved.section.emailRecipients) !== JSON.stringify(edited.recipients)))
      return { error: "A different version is already saved. Copy your edits before reopening the draft." }
    return { document: documentReference(saved.section, email) }
  } catch { return unavailable }
}

type HtmlDownload = { filename: string; content: string }
type VersionAccess = { fileVersions: "edit" | "read" | null }
type PresentationDownload = Awaited<ReturnType<typeof import("./server/managed-document-presentation").renderManagedDocumentPresentation>> & VersionAccess & { provenance: BinaryDocumentProvenance }
type PdfDownload = VersionAccess & { filename: string; bytes: Uint8Array; provenance: BinaryDocumentProvenance }

export async function exportManagedDocument(input: unknown, format?: "html"): Promise<HtmlDownload | DocumentUnavailable>
export async function exportManagedDocument(input: unknown, format: "pdf", expectedSourceRevision?: string): Promise<PdfDownload | DocumentUnavailable>
export async function exportManagedDocument(input: unknown, format: "pptx", expectedSourceRevision?: string): Promise<PresentationDownload | DocumentUnavailable>
export async function exportManagedDocument(input: unknown, format: "html" | "pdf" | "pptx" = "html", expectedSourceRevision?: string) {
  try {
    if (format !== "html" && format !== "pdf" && format !== "pptx") return unavailable
    const scope = await authorizedDraft(input)
    const saved = await readSavedDraft(scope)
    if (!saved || (expectedSourceRevision !== undefined &&
      (format === "html" || expectedSourceRevision !== documentSourceRevision(saved)))) return unavailable
    if (format !== "html") {
      const download = await renderDocumentDownload(saved, format)
      const latestScope = await authorizedDraft(input)
      if (latestScope.userId !== scope.userId) return unavailable
      const latest = await readSavedDraft(latestScope)
      if (!latest || !sameExportSource(saved, latest)) return unavailable
      if ("error" in download) return download
      let fileVersions = latest.fileVersions
      if (!fileVersions && !latest.isPublic) {
        // Preview/download remain available when private versioning is unsupported.
        const source = await privateEditorSource(latestScope, format).catch(() => null)
        if (source) fileVersions = latest.canEdit && source.canEdit ? "edit" : "read"
      }
      return { ...download, fileVersions, provenance: binaryDocumentProvenance(scope, saved, format, download.bytes) }
    }
    const title = plainTextToNarrativeHtml(saved.title)
    return { filename: saved.slug + ".html", content: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Workspace document</title></head><body>'
      + title + sanitizeHtml(saved.content ?? "") + "</body></html>" }
  } catch { return unavailable }
}

const fileVersionRequest = request.extend({ requestId: z.uuid() })
const fileVersionSave = fileVersionRequest.extend({ requestId: z.uuid().optional(), expectedSourceRevision: z.string().regex(/^[a-f0-9]{64}$/) })

async function savedFileSource(identity: z.infer<typeof request>, format: FileFormat) {
  const scope = await authorizedDraft(identity)
  const section = await readSavedDraft(scope)
  if (!section || section.isPublic) throw Error("Private source unavailable")
  const digest = scope.grantDocument?.documentKind === "grant_plan" ? scope.grantDocument.binding.digest
    : (await privateEditorSource(scope, format))?.digest
  if (!digest) throw Error("Private source unavailable")
  return { section, scope: { organizationId: scope.organizationId, canvasId: scope.canvasId, userId: scope.userId,
    runId: scope.runId, digest } }
}

type FileFormat = "pdf" | "pptx"
type SavedFileVersion<F extends FileFormat> = Awaited<ReturnType<typeof saveGrantFile<F>>>

async function saveFileVersion<F extends FileFormat>(input: unknown, format: F): Promise<{ version: SavedFileVersion<F> } | DocumentUnavailable> {
  try {
    const { requestId, expectedSourceRevision, ...identity } = fileVersionSave.parse(input)
    const { scope, section } = await savedFileSource(identity, format)
    const { saveGrantFile } = await import("./server/generated-grant-file")
    // Reopening the preview or retrying after an interrupted save must recover the same version.
    const digest = createHash("sha256").update(JSON.stringify([scope.organizationId, scope.userId, scope.runId, scope.canvasId, format, expectedSourceRevision])).digest("hex")
    const revisionRequestId = requestId ?? [digest.slice(0, 8), digest.slice(8, 12), "8" + digest.slice(13, 16),
      "a" + digest.slice(17, 20), digest.slice(20, 32)].join("-")
    return { version: await saveGrantFile({ ...scope, format }, revisionRequestId, expectedSourceRevision, section) }
  } catch { return { error: `${format.toUpperCase()} Save could not be confirmed. Reopen the document or retry the original request.` } }
}

async function readFileVersion<F extends FileFormat>(input: unknown, format: F) {
  try {
    const { requestId, ...identity } = fileVersionRequest.parse(input)
    const { scope } = await savedFileSource(identity, format)
    const { readGrantFile } = await import("./server/generated-grant-file")
    return await readGrantFile({ ...scope, format }, requestId)
  } catch { return unavailable }
}

const savedFileReference = z.strictObject({ organizationId: z.uuid(), fileId: z.uuid(), versionId: z.uuid() })

async function historyActor(organizationId: string) {
  const { activeOrg, user, supabase } = await resolveAuthenticatedAppContext()
  if (activeOrg.orgId !== organizationId) throw Error("Workspace changed")
  const permission = await resolveDocumentCapabilities(supabase, user.id, organizationId)
  if ("error" in permission || permission.access.orgId !== organizationId || !permission.capabilities.canViewHistory)
    throw Error("Document history unavailable")
  return user.id
}

async function openFileVersion<F extends FileFormat>(value: unknown, format: F) {
  try {
    const { organizationId, fileId, versionId } = savedFileReference.parse(value)
    const actor = await historyActor(organizationId)
    const { openSavedGrantFile } = await import("./server/generated-grant-file")
    return await openSavedGrantFile(format, organizationId, actor, fileId, versionId)
  } catch { return { error: "This saved file version is unavailable." } }
}

const fileHistoryRequest = z.strictObject({
  organizationId: z.uuid(), sectionId: z.string().min(1).max(128),
  beforeSequence: z.int().nonnegative().nullable().default(null), limit: z.int().min(1).max(20).default(20),
})

type SavedFileHistory = Awaited<ReturnType<typeof import("./server/generated-grant-file").listSavedGrantFiles>>

async function listFileVersions(value: unknown, format: "pdf" | "pptx"): Promise<SavedFileHistory | DocumentUnavailable> {
  try {
    const { organizationId, sectionId, beforeSequence, limit } = fileHistoryRequest.parse(value)
    const actor = await historyActor(organizationId)
    const { listSavedGrantFiles } = await import("./server/generated-grant-file")
    return await listSavedGrantFiles(format, organizationId, actor, sectionId, beforeSequence, limit)
  } catch { return { error: "This file history is unavailable." } }
}

export async function saveManagedDocumentPdfVersion(input: unknown) {
  return saveFileVersion(input, "pdf")
}

export async function readManagedDocumentPdfVersion(input: unknown) {
  return readFileVersion(input, "pdf")
}

export async function openSavedDocumentPdfVersion(input: unknown) {
  return openFileVersion(input, "pdf")
}

export async function listSavedDocumentPdfVersions(input: unknown) {
  return listFileVersions(input, "pdf")
}

export async function saveManagedDocumentPptxVersion(input: unknown) {
  return saveFileVersion(input, "pptx")
}

export async function readManagedDocumentPptxVersion(input: unknown) {
  return readFileVersion(input, "pptx")
}

export async function openSavedDocumentPptxVersion(input: unknown) {
  return openFileVersion(input, "pptx")
}

export async function listSavedDocumentPptxVersions(input: unknown) {
  return listFileVersions(input, "pptx")
}
