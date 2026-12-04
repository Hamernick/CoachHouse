"use client"

import { useWorkspaceWindowHeader } from "@/components/workspace/workspace-window-header-slots"
import { toast } from "@/lib/toast"
import { useDocumentFilesDrop } from "./documents-tab/hooks/use-document-slot-drop"
import { Button } from "@/components/ui/button"

import { FeatureUpgradeNotice } from "@/components/paywall/feature-upgrade-notice"

import { useMemo, useRef, useState } from "react"

import { useCoreDocumentSource } from "@/components/roadmap/core-document-source/use-core-document-source"
import { useDocumentFolders } from "./documents-tab/hooks/use-document-folders"
import { useProfileDocumentLibrary } from "./documents-tab/hooks/use-profile-document-library"
import { ParticleNoteDocumentDialog, useNoteDocuments } from "@/features/workspace-particles/client"
import { useCreateOrganizationNote } from "./documents-tab/hooks/use-create-organization-note"
import { useOrganizationDeepLinkFocus } from "../organization-deep-link-focus"
import {
  DocumentsBanner,
  DocumentsLibraryGrid,
  DocumentsStorageUsage,
  DocumentsToolbar,
  PolicyEditorDialog,
} from "./documents-tab/components"
import type {
  DocumentsLibraryFileType,
  DocumentsLibrarySource,
  DocumentsLibraryTab,
} from "./documents-tab/components/documents-library-grid"
import type { DocumentsViewMode } from "./documents-tab/components/documents-toolbar-types"
import { useDocumentsTabController } from "./documents-tab/hooks"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { ExternalLink, Pencil, Trash2 } from "lucide-react"
import { useGoogleDriveLibrary } from "./documents-tab/hooks/use-google-drive-library"
import { useOrganizationDocumentFiles } from "./documents-tab/hooks/use-organization-document-files"
import type { DocumentsTabProps } from "./documents-tab/types"

export type {
  DocumentsOption,
  DocumentsPolicyEntry,
  DocumentsRoadmapSection,
} from "./documents-tab/types"

export function DocumentsTab(props: DocumentsTabProps) {
  return (
    <ScopedDocumentsTab
      key={`${props.userId}:${props.organizationId}:${props.workspaceCanvasId ?? "default"}`}
      {...props}
    />
  )
}

function ScopedDocumentsTab({
  workspaceCanvasId = "default",
  organizationId,
  userId,
  documents,
  policyEntries,
  roadmapSections,
  editMode,
  canEdit,
  initialFocusKey,
  focusRequestId,
}: DocumentsTabProps) {
  const folders = useDocumentFolders({ organizationId, userId }, workspaceCanvasId)
  const noteDocuments = useNoteDocuments({ organizationId, userId })
  const refreshKey = useMemo(() => JSON.stringify([documents, policyEntries, roadmapSections]), [documents, policyEntries, roadmapSections])
  const profileLibrary = useProfileDocumentLibrary({ organizationId, userId }, refreshKey)
  const current = profileLibrary.data
  const profileCanEdit = canEdit && Boolean(current?.canEdit)
  const coreSource = useCoreDocumentSource(
    { userId, organizationId },
    () => profileLibrary.refresh()
  )
  const inWindowHeader = useWorkspaceWindowHeader()
  const documentsRootRef = useRef<HTMLElement>(null)
  const noteCreation = useCreateOrganizationNote({ organizationId, userId }, profileCanEdit && editMode)
  const documentFiles = useOrganizationDocumentFiles({ organizationId, userId }, refreshKey)
  const controller = useDocumentsTabController({
    aliases: folders.library.data?.aliases,
    userId,
    library: profileLibrary,
    refreshFiles: documentFiles.reload,
    policyProgramOptions: current?.policyProgramOptions ?? [],
    policyPeopleOptions: current?.policyPeopleOptions ?? [],
    roadmapSections: current?.roadmapSections ?? [],
  })
  const [libraryTab, setLibraryTab] = useState<DocumentsLibraryTab>("all")
  const [viewMode, setViewMode] = useState<DocumentsViewMode>("grid")
  const [librarySource, setLibrarySource] =
    useState<DocumentsLibrarySource>("all")
  const [libraryFileType, setLibraryFileType] =
    useState<DocumentsLibraryFileType>("all")
  const [showDeleted, setShowDeleted] = useState(false)
  const googleDrive = useGoogleDriveLibrary({ scope: { organizationId, userId }, enabled: canEdit && editMode, inWorkspace: inWindowHeader })
  useOrganizationDeepLinkFocus({
    focusKey: initialFocusKey,
    requestId: focusRequestId,
    rootRef: documentsRootRef,
  })

  const resetLibrary = () => {
    controller.clearFilters()
    setLibraryTab("all")
    setLibrarySource("all")
    setLibraryFileType("all")
    setShowDeleted(false)
  }

  const folderId = folders.openId
  const canFileHere = profileCanEdit && editMode && Boolean(folders.library.data?.canEdit &&
    folders.library.data.folders.some(folder => folder.id === folderId))
  async function placeInFolder(destination: string, keys: string[]) {
    for (let start = 0; start < keys.length; start += 100) {
      if (!await folders.save({ action: "add", folderId: destination, items: keys.slice(start, start + 100) })) {
        toast.error("Files were saved to All files. Use Add documents to finish adding them to the folder.")
        return
      }
    }
  }
  async function uploadToSlot(...args: Parameters<typeof controller.handleUpload>) {
    await controller.handleUpload(...args)
    folders.library.revalidate()
  }
  async function uploadHere(files: File[]) {
    if (folderId && !canFileHere) return
    const ids = await documentFiles.uploadFiles(files)
    if (folderId && ids?.length) {
      await placeInFolder(folderId, ids.map(id => "uploaded:" + id))
      documentFiles.revalidate()
    }
  }
  async function addFromDrive() {
    if (folderId && !canFileHere) return
    const ids = await googleDrive.connectOrPick(folderId ? folders.rememberDriveDestination : undefined)
    if (folderId && ids?.length) await placeInFolder(folderId, ids.map(id => "drive:" + id))
  }
  const folderDrop = useDocumentFilesDrop(canFileHere && documentFiles.hasStorageAccess && !documentFiles.uploading
    ? uploadHere : undefined)

  return (
    <section
      ref={documentsRootRef}
      className={folderId ? "min-h-full rounded-lg pb-6 data-[dragging=true]:ring-2 data-[dragging=true]:ring-inset data-[dragging=true]:ring-primary" : "pb-6"}
      onDragEnterCapture={folderId ? folderDrop.handlers.onDragEnter : undefined}
      onDragOverCapture={folderId ? folderDrop.handlers.onDragOver : undefined}
      onDragLeaveCapture={folderId ? folderDrop.handlers.onDragLeave : undefined}
      onDropCapture={folderId ? folderDrop.handlers.onDrop : undefined}
      data-dragging={folderDrop.dragging || undefined}
      aria-labelledby={inWindowHeader ? undefined : "documents-title"}
      aria-label={inWindowHeader ? "Documents" : undefined}
    >
      <DocumentsBanner wide fullWidth={viewMode === "list"} canEdit={profileCanEdit} uploading={documentFiles.uploading}>
        <DocumentsToolbar
          searchQuery={controller.searchQuery}
          tab={libraryTab}
          viewMode={viewMode}
          source={librarySource}
          fileType={libraryFileType}
          showDeleted={showDeleted}
          canEdit={profileCanEdit}
          editMode={editMode}
          canUpload={documentFiles.hasStorageAccess}
          driveConnected={googleDrive.connected}
          drivePending={googleDrive.pending}
          onCreateFolder={folders.library.data?.canEdit ? () => { resetLibrary(); folders.create(true) } : undefined}
          creatingNote={noteCreation.creating}
          onCreateNote={noteCreation.create}
          onSearchQueryChange={controller.setSearchQuery}
          onTabChange={tab => { if (tab === "favorites") { folders.open(null); setShowDeleted(false) }; setLibraryTab(tab) }}
          onViewModeChange={setViewMode}
          onSourceChange={setLibrarySource}
          onFileTypeChange={setLibraryFileType}
          onShowDeletedChange={setShowDeleted}
          onReset={resetLibrary}
          onUploadFiles={uploadHere}
          onGoogleDrive={() => void addFromDrive()}
        />

        {noteCreation.error && <p role="alert" className="py-2 text-sm">{noteCreation.error}</p>}
        {noteCreation.note && <ParticleNoteDocumentDialog note={noteCreation.note} organizationId={organizationId} editable={profileCanEdit && editMode}
          onClose={() => {
            noteCreation.close()
            requestAnimationFrame(() => documentsRootRef.current?.querySelector<HTMLButtonElement>("[data-create-note-trigger]")?.focus())
          }} />}

        {documentFiles.hasStorageAccess ? (
          <DocumentsStorageUsage
            usedBytes={documentFiles.usedBytes}
            limitBytes={documentFiles.limitBytes}
            loading={documentFiles.loading}
          />
        ) : documentFiles.storageAccess === false ? (
          <FeatureUpgradeNotice title="Your files, connected">
            Use Google Drive for free. Upgrade to create and edit documents.
          </FeatureUpgradeNotice>
        ) : null}

        <div id="documents-index" className="mt-4" aria-live="polite">
          <DocumentsLibraryGrid
            loadingItems={profileLibrary.loading || documentFiles.loading || noteDocuments.loading || googleDrive.loading}
            folders={folders}
            onUploadFiles={uploadHere}
            onAddFromDrive={addFromDrive}
            drivePending={googleDrive.pending}
            organizationId={organizationId}
            notes={noteDocuments.notes}
            coreSource={coreSource}
            hasStorageAccess={documentFiles.hasStorageAccess}
            viewMode={viewMode}
            viewerAvatar={current?.viewerAvatar}
            renderRowActions={row => {
              if (row.source === "roadmap") return current?.publicSlug && row.visibility === "public" ? (
                <DropdownMenuItem asChild><a href={`/${current.publicSlug}/roadmap#${row.section.slug}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />Open public page</a></DropdownMenuItem>
              ) : null
              if (row.source === "upload") return row.document?.path && <DropdownMenuItem disabled={controller.viewingKind === row.definition.kind}
                onSelect={() => void controller.handleView(row.definition)}><ExternalLink aria-hidden />View file</DropdownMenuItem>
              const editable = profileCanEdit && editMode && documentFiles.hasStorageAccess
              return <>
                {row.policy.document?.path && <DropdownMenuItem disabled={controller.viewingPolicyDocumentId === row.policy.id}
                  onSelect={() => void controller.viewPolicyDocument(row.policy)}><ExternalLink aria-hidden />View policy file</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => controller.openEditPolicyDialog(row.policy)}><Pencil aria-hidden />{editable ? "Edit" : "View policy"}</DropdownMenuItem>
                {editable && <DropdownMenuItem variant="destructive" disabled={controller.deletingPolicyId === row.policy.id}
                  onSelect={() => void controller.handleDeletePolicy(row.policy)}><Trash2 aria-hidden />Delete policy</DropdownMenuItem>}
              </>
            }}
            rows={current ? controller.filteredRows : []}
            allRows={current ? controller.allRows : []}
            driveDocuments={googleDrive.documents}
            uploadedFiles={documentFiles.files}
            searchQuery={controller.searchQuery}
            uploadingFiles={documentFiles.uploading}
            uploadingCoreSectionId={documentFiles.uploadingCoreSectionId}
            onUploadCoreDocument={async (sectionId, file) => {
              await documentFiles.uploadFiles([file], sectionId)
            }}
            tab={libraryTab}
            source={librarySource}
            fileType={libraryFileType}
            showDeleted={showDeleted}
            canEdit={profileCanEdit}
            editMode={editMode}
            onEditPolicy={controller.openEditPolicyDialog}
            onViewPolicyDocument={controller.viewPolicyDocument}
            onViewUpload={controller.handleView}
            onUpload={uploadToSlot}
            uploadingKind={controller.uploadingKind}
            onViewUploadedFile={documentFiles.openFile}
            onDownloadUploadedFile={documentFiles.downloadFile}
            onDownloadUpload={controller.handleDownload}
            onDeleteUpload={controller.handleDelete}
            onDownloadPolicyDocument={controller.downloadPolicyDocument}
            onRemovePolicyDocument={controller.removePolicyDocumentFile}
            onDetachDriveDocument={googleDrive.detachDocument}
            pendingUploadedFileIds={documentFiles.pendingFileIds}
            onTrashUploadedFile={documentFiles.trashFile}
            onRestoreUploadedFile={documentFiles.restoreFile}
            onPermanentlyDeleteUploadedFile={
              documentFiles.permanentlyDeleteFile
            }
            onReset={resetLibrary}
          />
        </div>

        {(documentFiles.error || googleDrive.error || profileLibrary.error) && (
          <p role="status" className="mt-2 text-sm">
            Documents unavailable.{" "}
            <Button variant="ghost" size="sm" onClick={() => { documentFiles.reload(); googleDrive.refresh(); profileLibrary.refresh() }}>Retry</Button>
          </p>
        )}

        {noteDocuments.error && (
          <p role="status" className="mt-2 text-sm">
            {noteDocuments.error}{" "}
            <Button variant="ghost" size="sm" onClick={noteDocuments.reload}>
              Retry
            </Button>
          </p>
        )}
      </DocumentsBanner>

      {current && (!controller.policyDraft.id || current.policyEntries.some(policy => policy.id === controller.policyDraft.id)) && <PolicyEditorDialog
        readOnly={!profileCanEdit || !documentFiles.hasStorageAccess}
        open={controller.policyDialogOpen}
        onOpenChange={controller.handlePolicyDialogOpenChange}
        draft={controller.policyDraft}
        categoryOptions={controller.categoryOptions}
        peopleOptions={current?.policyPeopleOptions ?? []}
        programOptions={current?.policyProgramOptions ?? []}
        pending={controller.policySavePending}
        pendingDocumentName={controller.policyDocumentPending?.name ?? null}
        pendingDocumentUpload={controller.policyDocumentBusy}
        viewingDocument={
          controller.viewingPolicyDocumentId === controller.policyDraft.id
        }
        onChange={controller.setPolicyDraft}
        onToggleCategory={controller.togglePolicyCategory}
        onCreateCategory={controller.createPolicyCategory}
        onRemoveCategory={controller.removePolicyCategory}
        onSelectDocument={controller.selectPolicyDocument}
        onClearPendingDocument={controller.clearPendingPolicyDocument}
        onRemoveExistingDocument={controller.markPolicyDocumentForRemoval}
        onViewDocument={controller.viewPolicyDraftDocument}
        onSave={controller.handleSavePolicy}
      />}
    </section>
  )
}
