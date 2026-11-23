"use server"

import { z } from "zod"
import { saveRoadmapSectionAction } from "@/actions/roadmap"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { resolveDocumentCapabilities } from "@/lib/organization/document-capabilities"
import { filterAiDocumentCopies } from "@/lib/organization/document-ai-copies"
import { readOrganizationProfileForProjection } from "@/lib/organization/profile-read"
import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { plainTextToNarrativeHtml } from "@/lib/roadmap/organization-narratives"
import { resolveCoreDocumentSource } from "@/lib/roadmap/core-document-source"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { parseManagedDocumentDraft } from "./lib/managed-document-draft"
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
  return { organizationId, supabase, userId: user.id, sectionId: "chat-document-" + runId, draft, sourceCount: result.sources.length }
}

async function readSavedDraft(scope: Awaited<ReturnType<typeof authorizedDraft>>) {
  const { supabase, userId, organizationId, sectionId } = scope
  const access = await resolveDocumentCapabilities(supabase, userId, organizationId)
  if ("error" in access || access.access.orgId !== organizationId) throw new Error("Document access changed.")
  const current = await readOrganizationProfileForProjection(access.access.supabase, organizationId, userId, AbortSignal.timeout(10000))
  if (current.error || !current.data) throw new Error("Document could not be loaded.")
  const saved = resolveRoadmapSections(current.data.profile ?? {}).find(section => section.id === sectionId)
  if (!saved) return null
  const [allowed] = await filterAiDocumentCopies([saved], organizationId, userId)
  if (!allowed || resolveCoreDocumentSource(allowed) !== "editor") throw new Error("Document access changed.")
  return allowed
}

type DocumentReference = { id: string; title: string }
type DocumentUnavailable = { error: string }

function documentReference(section: DocumentReference) {
  return { id: section.id, title: section.title }
}

export async function readManagedDocument(input: unknown): Promise<{ document: DocumentReference | null } | DocumentUnavailable> {
  try {
    const saved = await readSavedDraft(await authorizedDraft(input))
    return { document: saved ? documentReference(saved) : null }
  } catch { return unavailable }
}

export async function saveManagedDocument(input: unknown): Promise<{ document: DocumentReference } | DocumentUnavailable> {
  try {
    const { organizationId, userId, sectionId, draft, sourceCount } = await authorizedDraft(input)
    // New standalone documents have workspace visibility. Source-bound
    // drafts require a destination-aware lineage before they can be copied.
    if (sourceCount) return { error: "This draft uses sources with separate access. It cannot be saved as a standalone document yet." }
    const saved = await saveRoadmapSectionAction({
      expectedOrganizationId: organizationId, expectedUserId: userId, expectedLastUpdated: null, sectionId,
      createOnly: true, title: draft.title, content: plainTextToNarrativeHtml(draft.body), isPublic: false, status: "in_progress",
    })
    if ("error" in saved || saved.section.id !== sectionId) return { error: "Save could not be confirmed. Retry to recover the same document." }
    return { document: documentReference(saved.section) }
  } catch { return unavailable }
}

export async function exportManagedDocument(input: unknown): Promise<{ filename: string; content: string } | DocumentUnavailable> {
  try {
    const saved = await readSavedDraft(await authorizedDraft(input))
    if (!saved) return unavailable
    const title = plainTextToNarrativeHtml(saved.title)
    return { filename: saved.slug + ".html", content: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Workspace document</title></head><body>'
      + title + sanitizeHtml(saved.content ?? "") + "</body></html>" }
  } catch { return unavailable }
}
