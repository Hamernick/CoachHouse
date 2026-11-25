"use client"

import {
  buildLibraryItems,
  isEmptyDocumentSlot,
  type LibraryItem,
} from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import {
  buildPolicyRows,
  buildRoadmapRows,
  buildUploadRows,
} from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-documents-index-row-builders"
import { useGoogleDriveLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-google-drive-library"
import { useOrganizationDocumentFiles } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-organization-document-files"
import { useProfileDocumentLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-profile-document-library"
import { useNoteDocuments } from "@/features/workspace-particles/client"
import { useEffect, useRef, useState } from "react"
import { stripHtml } from "@/lib/markdown/convert"
import type { ComposerContextReference } from "@/lib/workspace/composer-context"
import type { ComposerFileLibraryScope } from "@/components/workspace/work-composer-context"
import type { NewObjectiveTarget } from "../research-types"
import { searchWorkspaceComposerFileContents } from "../context-actions"

export function useComposerFileLibrary(scope: ComposerFileLibraryScope) {
  const profile = useProfileDocumentLibrary(scope, "")
  const files = useOrganizationDocumentFiles(scope)
  const drive = useGoogleDriveLibrary({ scope, enabled: false, inWorkspace: true })
  const notes = useNoteDocuments(scope)
  const data = profile.data
  const rows = data ? [
    ...buildUploadRows(data.documents),
    ...buildPolicyRows({
      policiesState: data.policyEntries,
      programLabelById: new Map(data.policyProgramOptions.map(({ id, label }) => [id, label])),
      peopleLabelById: new Map(data.policyPeopleOptions.map(({ id, label }) => [id, label])),
    }),
    ...buildRoadmapRows(data.roadmapSections),
  ] : []
  const items = buildLibraryItems(rows, drive.documents, files.files, false, notes.notes)
    .filter(item => !item.deleted && !isEmptyDocumentSlot(item))
  return {
    items,
    loading: profile.loading || files.loading || drive.loading || notes.loading,
    failed: Boolean(profile.error || files.error || drive.error || notes.error),
    refresh() {
      profile.refresh()
      files.reload()
      drive.refresh()
      notes.reload()
    },
  }
}

export function composerFileReference(item: LibraryItem): ComposerContextReference | undefined {
  if (item.uploadedFile) return { id: `file:${item.uploadedFile.id}`, revision: item.updatedAt }
  if (item.row?.source === "roadmap") return { id: `document:${item.row.section.id}`, revision: item.updatedAt }
}

export function matchesComposerFile(item: LibraryItem, query: string, hits: ReadonlyMap<string, string | null>) {
  if (!query || item.name.toLocaleLowerCase().includes(query)) return true
  const reference = composerFileReference(item)
  if (reference && hits.get(reference.id) === reference.revision) return true
  const body = item.row?.source === "roadmap" && !item.coreDriveSource
    ? stripHtml(item.row.section.content ?? "") : item.note?.summary ?? item.row?.description ?? ""
  return body.replace(/\s+/g, " ").toLocaleLowerCase().includes(query)
}

export function useComposerFileContentMatches(target: NewObjectiveTarget, scope: string, query: string, enabled: boolean) {
  const targetRef = useRef(target)
  targetRef.current = target
  const [result, setResult] = useState<{ scope: string; query: string; matches: ComposerContextReference[] }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const matches = await searchWorkspaceComposerFileContents(targetRef.current, query)
        if (active) setResult({ scope, query, matches })
      } catch {
        if (active) setResult({ scope, query, matches: [] })
      }
    }, 400)
    return () => { active = false; clearTimeout(timer) }
  }, [scope, query, enabled])
  const current = enabled && result?.scope === scope && result.query === query ? result : null
  return { hits: new Map(current?.matches.map(match => [match.id, match.revision])), searching: enabled && !current }
}
