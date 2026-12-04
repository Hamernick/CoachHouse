"use client"

import { useMemo } from "react"
import {
  buildLibraryItems,
  isEmptyDocumentSlot,
} from "../components/documents-library-items"
import {
  buildPolicyRows,
  buildRoadmapRows,
  buildUploadRows,
} from "./use-documents-index-row-builders"
import { useGoogleDriveLibrary } from "./use-google-drive-library"
import { useOrganizationDocumentFiles } from "./use-organization-document-files"
import { useProfileDocumentLibrary } from "./use-profile-document-library"
import { useNoteDocuments } from "@/features/workspace-particles/client"
import type { DocumentLibraryScope } from "./use-document-library-read"

const empty: never[] = []

export function useWorkspaceFileLibrary(scope: DocumentLibraryScope) {
  const profile = useProfileDocumentLibrary(scope, "")
  const files = useOrganizationDocumentFiles(scope)
  const drive = useGoogleDriveLibrary({ scope, enabled: false, inWorkspace: true, filesOnly: true })
  const notes = useNoteDocuments(scope)
  const data = profile.data
  const documents = drive.documents.length ? drive.documents : empty
  const uploads = files.files.length ? files.files : empty
  const noteItems = notes.notes.length ? notes.notes : empty
  const items = useMemo(() => {
    const rows = data ? [
      ...buildUploadRows(data.documents),
      ...buildPolicyRows({
        policiesState: data.policyEntries,
        programLabelById: new Map(data.policyProgramOptions.map(({ id, label }) => [id, label])),
        peopleLabelById: new Map(data.policyPeopleOptions.map(({ id, label }) => [id, label])),
      }),
      ...buildRoadmapRows(data.roadmapSections),
    ] : []
    return buildLibraryItems(rows, documents, uploads, false, noteItems)
      .filter(item => !item.deleted && !isEmptyDocumentSlot(item))
  }, [data, documents, uploads, noteItems])
  const canUpload = files.hasStorageAccess
  const uploadFiles = files.uploadFiles
  const loading = profile.loading || files.loading || drive.loading || notes.loading
  const failed = Boolean(profile.error || files.error || drive.error || notes.error)
  const { refresh: refreshProfile } = profile
  const { reload: refreshFiles } = files
  const { refresh: refreshDrive } = drive
  const { reload: refreshNotes } = notes
  return useMemo(() => ({
    items, canUpload, uploadFiles, loading, failed,
    refresh() {
      refreshProfile()
      refreshFiles()
      refreshDrive()
      refreshNotes()
    },
  }), [items, canUpload, uploadFiles, loading, failed, refreshProfile, refreshFiles, refreshDrive, refreshNotes])
}
