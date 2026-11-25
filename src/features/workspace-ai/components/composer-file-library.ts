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
import type { ComposerContextItem } from "@/lib/workspace/composer-context"
import type { ComposerFileLibraryScope } from "@/components/workspace/work-composer-context"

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

export function findComposerFileSource(item: LibraryItem, sources: ReadonlyMap<string, ComposerContextItem>) {
  const source = item.uploadedFile ? sources.get(`file:${item.uploadedFile.id}`) :
    item.row?.source === "roadmap" ? sources.get(`document:${item.row.section.id}`) : undefined
  if (source?.revision === item.updatedAt) return source
}
