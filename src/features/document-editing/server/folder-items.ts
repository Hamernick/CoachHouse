import "server-only"

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCoreDocumentSectionId, isDocumentsSectionVisible } from "@/lib/organization/core-document-uploads"
import { DOCUMENTS } from "@/lib/organization/core-document-definitions"
import { profileDocumentLibrarySchema } from "@/lib/organization/document-library-schema"
import { filterDocumentFileAudience } from "@/lib/organization/document-file-audience"
import { resolveActiveOrganization } from "@/lib/organization/active-org"
import { resolveOrganizationDocumentAccess } from "@/lib/organization/document-access"
import { handleNotesGet } from "@/features/workspace-particles/server"
import { GoogleDriveError, listGoogleDriveDocuments, requireGoogleDriveContext } from "@/features/google-drive"
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route"
import { handleProfileDocumentLibraryGet } from "./profile-library"

/** References carry no title, contents, or grant. Check the source on every read and add. */
export async function visibleFolderItems(request: NextRequest, org: string, actor: string, candidates: string[]) {
  const url = new URL(request.url)
  url.search = new URLSearchParams({ organizationId: org, expectedUserId: actor }).toString()
  const headers = new Headers(request.headers)
  headers.delete("if-none-match")
  const read = new NextRequest(url, { headers, signal: request.signal })
  const allowed = new Set<string>()
  const needs = (prefix: string) => candidates.some(key => key.startsWith(prefix + ":"))
  const work: Promise<void>[] = []
  if (needs("uploaded")) work.push((async () => {
    const db = createSupabaseRouteHandlerClient(read, NextResponse.next())
    const ids = [...new Set(candidates.filter(key => key.startsWith("uploaded:")).map(key => key.slice(9)).filter(id => z.uuid().safeParse(id).success))]
    for (let i = 0; i < ids.length; i += 100) {
      const result = await db.from("organization_document_files").select("id,storage_path").eq("org_id", org)
        .is("document_kind", null).is("deleted_at", null).like("storage_path", org + "/library/%").in("id", ids.slice(i, i + 100))
      if (result.error) throw new Error("Files unavailable")
      for (const file of await filterDocumentFileAudience(result.data, actor)) {
        const section = getCoreDocumentSectionId(file.storage_path)
        if (!file.storage_path.split("/").includes("..") && (!section || isDocumentsSectionVisible(section))) allowed.add("uploaded:" + file.id)
      }
    }
  })())
  if (needs("policy") || needs("upload") || needs("roadmap")) work.push((async () => {
    const response = await handleProfileDocumentLibraryGet(read)
    if (response.status === 403) return
    if (!response.ok) throw new Error("Library unavailable")
    const library = profileDocumentLibrarySchema.parse(await response.json())
    for (const section of library.roadmapSections) if (isDocumentsSectionVisible(section.id)) allowed.add("roadmap:" + section.id)
    for (const policy of library.policyEntries) allowed.add("policy:" + policy.id)
    for (const item of DOCUMENTS) if (library.documents[item.key]?.path) allowed.add("upload:" + item.kind)
  })())
  if (needs("note") || needs("organization-note") || needs("workspace-note")) work.push((async () => {
    const response = await handleNotesGet(read, { resolveActiveOrganization, resolveOrganizationDocumentAccess })
    if (response.status === 403) return
    if (!response.ok) throw new Error("Notes unavailable")
    const { notes } = z.object({ notes: z.array(z.object({ id: z.string() })) }).parse(await response.json())
    for (const note of notes) allowed.add(note.id)
  })())
  if (needs("drive")) work.push((async () => {
    try {
      const context = await requireGoogleDriveContext(read, NextResponse.next())
      if (context.organization.orgId !== org) return
      const documents = await listGoogleDriveDocuments(context.supabase, org)
      await context.recheck()
      for (const item of documents) if (item.status === "available") allowed.add("drive:" + item.id)
    } catch (error) {
      if (!(error instanceof GoogleDriveError && error.status === 403)) throw error
    }
  })())
  await Promise.all(work)
  return allowed
}
