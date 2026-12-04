"use client"

import { WORKSPACE_LIBRARY_ENTRY_TYPE } from "@/lib/workspace/library-entry-drag"
import { getDocumentEditorHref } from "@/lib/workspace/editor-navigation"
import { SPREADSHEET_MAX_BYTES } from "@/lib/workspace/spreadsheet-file"

import { useMemo, useRef, useState, type ReactNode } from "react"
import dynamic from "next/dynamic"
import { IconWorld } from "@tabler/icons-react"

import { CoreDocumentMenu } from "@/components/roadmap/core-document-source/core-document-menu"
import type { useCoreDocumentSource } from "@/components/roadmap/core-document-source/use-core-document-source"
import { Button } from "@/components/ui/button"
import {
  ParticleNoteDocumentDialog,
  type NoteDocument,
} from "@/features/workspace-particles/client"
import { Empty } from "@/components/ui/empty"
import { CoreChoiceDialog } from "./documents-core-choice-dialog"
import { rowMenu } from "./document-list-row"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Upload } from "lucide-react"
import { tileAction, tileMenu } from "./document-tile"
import { fileMenuExtras, RenameLibraryFileDialog, useLibraryDownloads } from "./document-library-menu-actions"
import { DocumentsLibrarySkeleton } from "./documents-library-skeleton"
import { DocumentsLibraryCard } from "./documents-library-card"
import { ORGANIZATION_DOCUMENT_ACCEPT } from "@/lib/organization/document-storage"
import { EmptyFolderFilePicker } from "./empty-folder-file-picker"
import { DocumentFolderBrowser } from "./document-folder-browser"
import type { DocumentFolders } from "../hooks/use-document-folders"
import { DocumentsSelectionToolbar } from "./documents-selection-toolbar"
import type { DriveLibraryDocument } from "../hooks/use-google-drive-library"
import { useDocumentsLibrarySelection } from "../hooks/use-documents-library-selection"
import type { OrganizationDocumentFile } from "../hooks/use-organization-document-files"
import type {
  DocumentDefinition,
  DocumentIndexRow,
  DocumentsPolicyEntry,
} from "../types"
import {
  buildLibraryItems,
  canFileInFolder,
  isEmptyDocumentSlot,
  isLibrarySpreadsheet,
  type LibraryItem,
  type DocumentsLibraryTab,
  type DocumentsLibrarySource,
  type DocumentsLibraryFileType,
} from "./documents-library-items"
export type {
  DocumentsLibraryTab,
  DocumentsLibrarySource,
  DocumentsLibraryFileType,
} from "./documents-library-items"


const DocumentPreviewDialog = dynamic(
  () =>
    import("./document-preview-dialog").then(
      (module) => module.DocumentPreviewDialog
    ),
  // Keep the library mounted while the optional viewer chunk loads.
  { loading: () => null }
)

type DocumentsLibraryGridProps = {
  onUploadFiles?: (files: File[]) => void
  onAddFromDrive?: () => void
  drivePending?: boolean
  folders?: DocumentFolders
  organizationId?: string
  notes?: readonly NoteDocument[]
  hasStorageAccess: boolean
  coreSource: ReturnType<typeof useCoreDocumentSource>
  loadingItems?: boolean
  viewMode?: "grid" | "list"
  viewerAvatar?: string
  renderRowActions?: (row: DocumentIndexRow) => ReactNode
  allRows?: DocumentIndexRow[]
  rows: DocumentIndexRow[]
  driveDocuments: DriveLibraryDocument[]
  uploadedFiles: OrganizationDocumentFile[]
  searchQuery: string
  uploadingFiles: boolean
  uploadingCoreSectionId: string | null
  onUploadCoreDocument: (sectionId: string, file: File) => Promise<void>
  tab: DocumentsLibraryTab
  source: DocumentsLibrarySource
  fileType: DocumentsLibraryFileType
  showDeleted: boolean
  canEdit: boolean
  editMode: boolean
  onEditPolicy: (policy: DocumentsPolicyEntry) => void
  onViewPolicyDocument: (policy: DocumentsPolicyEntry) => Promise<void>
  onUpload: (definition: DocumentDefinition, file: File) => Promise<void>
  uploadingKind: string | null
  onViewUpload: (
    definition: Extract<DocumentIndexRow, { source: "upload" }>["definition"]
  ) => Promise<void>
  onViewUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onDownloadUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onDownloadUpload: (
    definition: Extract<DocumentIndexRow, { source: "upload" }>["definition"]
  ) => Promise<void>
  onDeleteUpload: (
    definition: Extract<DocumentIndexRow, { source: "upload" }>["definition"],
    options?: { confirm?: boolean }
  ) => Promise<void>
  onDownloadPolicyDocument: (policy: DocumentsPolicyEntry) => Promise<void>
  onRemovePolicyDocument: (
    policy: DocumentsPolicyEntry,
    options?: { confirm?: boolean }
  ) => Promise<void>
  onDetachDriveDocument: (documentId: string) => Promise<void>
  pendingUploadedFileIds: string[]
  onTrashUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onRestoreUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onPermanentlyDeleteUploadedFile: (
    file: OrganizationDocumentFile
  ) => Promise<void>
  onReset: () => void
}

function DocumentsLibraryEmpty({ showDeleted, emptyFolder, dropEnabled, picker, onReset }: {
  showDeleted: boolean
  emptyFolder: boolean
  dropEnabled: boolean
  picker?: ReactNode
  onReset: () => void
}) {
  const title = showDeleted ? "No recently deleted files" : emptyFolder ? "This folder is empty" : "No documents match this view"
  const description = showDeleted ? "Deleted files remain here for 30 days before permanent removal."
    : emptyFolder ? (dropEnabled ? "Drop files here to upload." : undefined)
    : "Adjust the tab, filter, or search to see more files."
  return <div className="py-14">
    <Empty variant="subtle" size="sm" icon={<IconWorld className="size-5" aria-hidden />} title={title} description={description}
      actions={picker ?? <Button type="button" variant="ghost" size="sm" onClick={onReset}>Show all files</Button>} />
  </div>
}

export function DocumentsLibraryGrid({
  folders, onUploadFiles, onAddFromDrive, drivePending,
  organizationId,
  notes = [],
  coreSource,
  hasStorageAccess,
  loadingItems = false,
  viewMode = "grid",
  renderRowActions,
  viewerAvatar,
  rows,
  allRows = rows,
  driveDocuments,
  uploadedFiles,
  searchQuery,
  uploadingFiles,
  uploadingCoreSectionId,
  onUploadCoreDocument,
  tab,
  source,
  fileType,
  showDeleted,
  canEdit,
  editMode,
  onEditPolicy,
  onViewPolicyDocument,
  onViewUpload,
  onUpload,
  uploadingKind,
  onViewUploadedFile,
  onDownloadUploadedFile,
  onDownloadUpload,
  onDeleteUpload,
  onDownloadPolicyDocument,
  onRemovePolicyDocument,
  onDetachDriveDocument,
  pendingUploadedFileIds,
  onTrashUploadedFile,
  onRestoreUploadedFile,
  onPermanentlyDeleteUploadedFile,
  onReset,
}: DocumentsLibraryGridProps) {
  const [folderDragType] = useState(() => "application/x-coach-house-file-" + crypto.randomUUID())
  const [coreChoiceId, setCoreChoice] = useState<string | null>(null)
  const [selectedNoteId, setSelectedNote] = useState<string | null>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const uploadTargetRef = useRef<LibraryItem | null>(null)
  const [previewItemId, setPreviewItem] = useState<string | null>(null)
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null)
  const directory = folders?.library.data
  const aliases = directory?.aliases
  const [renameId, setRenameId] = useState<string | null>(null)
  const previewItems = useMemo(() => buildLibraryItems(allRows, driveDocuments, uploadedFiles, true, notes).map(item =>
    aliases?.[item.id] ? { ...item, name: aliases[item.id], displayName: aliases[item.id] } : item),
    [allRows, driveDocuments, uploadedFiles, notes, aliases])
  const downloadItem = useLibraryDownloads(folders, previewItems)
  const fileScope = folders?.scope
  const renameItem = previewItems.find(item => item.id === renameId)
  const libraryItems = useMemo(() => {
    return buildLibraryItems(rows, driveDocuments, uploadedFiles, true, notes).map(item =>
      aliases?.[item.id] ? { ...item, name: aliases[item.id], displayName: aliases[item.id] } : item
    ).filter(item => {
      if (!item.row && !`${item.name} ${item.note ? item.description : ""}`.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase())) return false
      if (item.deleted !== showDeleted) return false
      if (tab === "images" && item.fileType !== "image") return false
      if (tab === "documents" && item.fileType === "image") return false
      if (source !== "all" && item.source !== source) return false
      if (fileType !== "all" && item.fileType !== fileType) return false
      return true
    })
  }, [aliases, rows, driveDocuments, uploadedFiles, notes, searchQuery, fileType, showDeleted, source, tab])
  const folder = directory?.folders.find(item => item.id === folders?.openId)
  const openId = folders?.openId
  const items = useMemo(() => {
    const starter = directory?.folders.find(entry => entry.id === directory.roadmapFolderId)
    const filed = new Set(directory?.folders.flatMap(entry => entry.items))
    return libraryItems.filter(item => {
      if (item.row?.source === "upload" && isEmptyDocumentSlot(item)) return Boolean(openId && openId === starter?.id)
      if (tab === "favorites") return directory?.favorites.includes(item.id)
      if (openId) return folder?.items.includes(item.id)
      if (item.row?.source === "upload" && starter?.items.includes(item.id)) return false
      return showDeleted || Boolean(searchQuery.trim()) || !filed.has(item.id)
    })
  }, [libraryItems, folder, directory, openId, showDeleted, searchQuery, tab])
  const childFolders = useMemo(() => directory?.folders.filter(child =>
    (tab === "favorites" ? directory.favorites.includes("folder:" + child.id) : (child.parentId ?? null) === (openId ?? null)) && child.name.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase())
  ) ?? [], [directory, openId, searchQuery, tab])
  const selectableItems = useMemo(() => [...items, ...childFolders.map(child => ({ id: child.id, deleted: false }))], [items, childFolders])
  const coreChoice = items.find(item => item.id === coreChoiceId) ?? null
  const previewItem = items.find(item => item.id === previewItemId) ?? null
  const selectedNote = items.find(item => item.id === selectedNoteId)?.note ?? null
  const selection = useDocumentsLibrarySelection({
    items: selectableItems,
    canEdit,
    canEditNative: hasStorageAccess,
    editMode,
    actions: {
      onDeleteUpload,
      onDetachDriveDocument,
      onDownloadPolicyDocument,
      onDownloadUpload,
      onDownloadUploadedFile,
      onPermanentlyDeleteUploadedFile,
      onRemovePolicyDocument,
      onTrashUploadedFile,
    },
  })

  const canUpload =
    hasStorageAccess &&
    canEdit &&
    editMode &&
    !uploadingKind &&
    !uploadingFiles &&
    !selection.pending &&
    selection.selectedIds.length === 0

  function uploadToItem(item: LibraryItem, file: File) {
    if (!canUpload) return
    if (item.row?.source === "upload") void onUpload(item.row.definition, file)
    if (item.row?.source === "roadmap" && isEmptyDocumentSlot(item))
      void onUploadCoreDocument(item.row.section.id, file)
  }

  function openItem(item: LibraryItem, trigger: HTMLButtonElement) {
    if (item.note) {
      setSelectedNote(item.id)
      return
    }
    if (item.coreDriveSource) {
      window.open(
        item.coreDriveSource.webViewLink,
        "_blank",
        "noopener,noreferrer"
      )
      return
    }
    if (item.row?.source === "roadmap" && isEmptyDocumentSlot(item)) {
      setCoreChoice(item.id)
      return
    }
    if (isEmptyDocumentSlot(item)) {
      if (!canUpload || !uploadInputRef.current) return
      uploadTargetRef.current = item
      uploadInputRef.current.accept =
        item.row?.source === "roadmap" ? "" : ORGANIZATION_DOCUMENT_ACCEPT
      uploadInputRef.current.click()
      return
    }
    if (item.row?.source === "roadmap" && item.hasContent && item.href) {
      window.location.assign(item.href)
      return
    }
    if (
      item.previewPath &&
      (item.fileType === "pdf" || item.fileType === "image")
    ) {
      previewTriggerRef.current = trigger
      setPreviewItem(item.id)
      return
    }
    if (item.href) {
      window.open(item.href, "_blank", "noopener,noreferrer")
      return
    }
    if (item.uploadedFile) {
      void onViewUploadedFile(item.uploadedFile)
      return
    }
    if (!item.row) return
    if (item.row.source === "upload") {
      void onViewUpload(item.row.definition)
      return
    }
    if (item.row.source === "policy") {
      if (item.row.policy.document?.path) {
        void onViewPolicyDocument(item.row.policy)
      } else {
        onEditPolicy(item.row.policy)
      }
    }
  }

  const folderBrowser = folders && <DocumentFolderBrowser viewMode={viewMode} organizationId={organizationId} previewItems={previewItems}
    onNavigate={tab === "favorites" ? onReset : undefined} onDownloadFolder={downloadItem} dragType={folderDragType} controller={folders} onAddFromDrive={onAddFromDrive} drivePending={drivePending} items={libraryItems}
    editable={canEdit && editMode} childFolders={childFolders} selectedIds={selection.selectedIds} onToggle={selection.toggle} pending={selection.pending} />
  if (folders && !directory && !showDeleted) return folders.library.error ? folderBrowser : <DocumentsLibrarySkeleton list={viewMode === "list"} />
  let emptyState: ReactNode
  if (!items.length && !childFolders.length) {
    const emptyFolder = folder && folder.items.length === 0 && !showDeleted && !searchQuery.trim() &&
      tab === "all" && source === "all" && fileType === "all"
    const canAdd = emptyFolder && folders?.library.data?.canEdit && canEdit && editMode
    const picker = canAdd ? <EmptyFolderFilePicker key={folder.id} files={libraryItems.filter(canFileInFolder)}
      busy={folders.busy} error={folders.error} clearError={folders.clearError}
      onAdd={id => folders.save({ action: "add", folderId: folder.id, items: [id] })}
      onUpload={hasStorageAccess ? onUploadFiles : undefined} uploading={uploadingFiles}
      onDrive={onAddFromDrive} drivePending={drivePending} /> : undefined
    emptyState = loadingItems && !emptyFolder ? <DocumentsLibrarySkeleton list={viewMode === "list"} /> : <DocumentsLibraryEmpty showDeleted={showDeleted} emptyFolder={Boolean(emptyFolder)}
      dropEnabled={Boolean(canAdd && hasStorageAccess)} picker={picker} onReset={() => { folders?.open(null); onReset() }} />
  }

  return (
    <div className="@container/library-grid">
      <div className={viewMode === "grid" ? "grid grid-cols-2 items-start gap-x-4 gap-y-6 @[38rem]/library-grid:grid-cols-3" : undefined}>
        {selection.selectedItems.length > 0 ? (
          <DocumentsSelectionToolbar
            onClear={selection.clear}
            onOpenFolder={selection.selectedItems.length === 1 && childFolders.some(child => child.id === selection.selectedItems[0].id) ? () => { if (tab === "favorites") onReset(); folders?.open(selection.selectedItems[0].id) } : undefined}
            count={selection.selectedItems.length}
            canDelete={selection.canDelete}
            canDownload={selection.canDownload}
            pending={selection.pending}
            onDelete={() => void selection.remove()}
            onDownload={() => void selection.download()}
          />
        ) : null}
        {folderBrowser}
        {folders && renameItem && directory?.canEdit && canEdit && editMode && <RenameLibraryFileDialog key={renameItem.id} file={renameItem} controller={folders} close={() => setRenameId(null)} />}
        {emptyState && <div className="col-span-full">{emptyState}</div>}
        <CoreChoiceDialog
          item={coreChoice}
          source={coreSource}
          canWrite={hasStorageAccess && canEdit && editMode}
          onClose={() => setCoreChoice(null)}
        />
        <input
          ref={uploadInputRef}
          type="file"
          accept={ORGANIZATION_DOCUMENT_ACCEPT}
          className="hidden"
          aria-label="Upload to document slot"
          disabled={!canUpload}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            const target = items.find(item => item.id === uploadTargetRef.current?.id)
            event.currentTarget.value = ""
            if (file && target) uploadToItem(target, file)
          }}
        />
        {previewItem ? (
          <DocumentPreviewDialog
            organizationId={organizationId}
            item={previewItem}
            returnFocusRef={previewTriggerRef}
            onClose={() => setPreviewItem(null)}
          />
        ) : null}
        {selectedNote && organizationId && (
          <ParticleNoteDocumentDialog
            note={selectedNote}
            organizationId={organizationId}
            editable={canEdit}
            onClose={() => setSelectedNote(null)}
          />
        )}
        <div className={viewMode === "grid" ? "contents" : "grid"}>
          {items.map((item) => {
            const selected = selection.selectedIds.includes(item.id)
            const onMove = folders?.library.data?.canEdit && canEdit && editMode && canFileInFolder(item)
              ? () => { folders.clearError(); folders.startMove(item.id) } : undefined
            const { row, uploadedFile, driveDocument } = item
            const commonExtras = !isEmptyDocumentSlot(item) ? fileMenuExtras(folders, item, canEdit && editMode, id => { folders?.clearError(); setRenameId(id) }) : undefined
            const extras = viewMode === "list" && row ? <>
              {renderRowActions?.(row)}
              {row.source === "upload" && canUpload && <DropdownMenuItem onSelect={() => {
                if (!uploadInputRef.current) return
                uploadTargetRef.current = item
                uploadInputRef.current.accept = ORGANIZATION_DOCUMENT_ACCEPT
                uploadInputRef.current.click()
              }}><Upload aria-hidden />{row.document?.path ? "Replace file" : "Upload file"}</DropdownMenuItem>}
              {commonExtras}
            </> : commonExtras
            const download = folders && !item.deleted && !isEmptyDocumentSlot(item) && (!driveDocument || driveDocument.status === "available") ? () => void downloadItem(item)
              : uploadedFile && !item.deleted ? () => void onDownloadUploadedFile(uploadedFile)
              : row?.source === "upload" && row.document?.path ? () => void onDownloadUpload(row.definition)
              : row?.source === "policy" && row.policy.document?.path ? () => void onDownloadPolicyDocument(row.policy) : undefined
            const remove = !canEdit || !editMode || uploadedFile ? undefined
              : driveDocument ? () => void onDetachDriveDocument(driveDocument.id)
              : hasStorageAccess && row?.source === "upload" && row.document?.path ? () => void onDeleteUpload(row.definition)
              : hasStorageAccess && row?.source === "policy" && row.policy.document?.path ? () => void onRemovePolicyDocument(row.policy) : undefined
            return (
              <DocumentsLibraryCard
                organizationId={organizationId}
                key={item.id}
                folderDragType={!item.deleted && !isEmptyDocumentSlot(item) ? (onMove ? folderDragType : WORKSPACE_LIBRARY_ENTRY_TYPE) : undefined}
                onMove={onMove}
                item={item}
                spreadsheet={fileScope && isLibrarySpreadsheet(item) ? {
                  ...fileScope,
                  read: async signal => (await import("./document-library-download")).readLibraryFile(item, fileScope, signal, SPREADSHEET_MAX_BYTES),
                } : undefined}
                menuExtras={extras}
                onDownload={download}
                onDelete={remove}
                actions={
                  item.row?.source === "roadmap" &&
                  canEdit &&
                  editMode &&
                  !selection.selectedIds.length ? (
                    <CoreDocumentMenu
                      title={item.name} onMove={onMove} menuExtras={extras} onDownload={download} menuClassName={tileMenu}
                      canEditContent={hasStorageAccess || Boolean(item.coreDriveSource)} pending={coreSource.pending}
                      className={viewMode === "grid" ? tileAction + " top-1.5 right-1.5" : rowMenu}
                      onEdit={() => window.open(item.coreDriveSource?.webViewLink ?? getDocumentEditorHref(
                        item.row?.source === "roadmap" ? item.row.section.slug : "", true),
                        item.coreDriveSource ? "_blank" : "_self", "noopener,noreferrer")}
                      onReplace={() => { if (item.row?.source === "roadmap") void coreSource.change(item.row.section, "drive") }}
                      onRemove={() => {
                        if (item.row?.source === "roadmap" && window.confirm(
                          `Delete ${item.name}'s content or link? Its title stays. No Google Drive file is deleted.`
                        )) void coreSource.change(item.row.section, "remove")
                      }}
                    />
                  ) : undefined
                }
                viewMode={viewMode}
                selected={selected}
                selecting={selection.selectedIds.length > 0}
                pending={selection.pending}
                uploading={
                  (item.row?.source === "upload" &&
                    uploadingKind === item.row.definition.kind) ||
                  (item.row?.source === "roadmap" &&
                    uploadingCoreSectionId === item.row.section.id)
                }
                canEdit={
                  canEdit &&
                  (hasStorageAccess ||
                    Boolean(item.driveDocument) ||
                    item.row?.source === "roadmap")
                }
                editMode={editMode}
                onOpen={(trigger) => openItem(item, trigger)}
                onDropFile={
                  canUpload && isEmptyDocumentSlot(item)
                    ? (file) => uploadToItem(item, file)
                    : undefined
                }
                onToggle={() => selection.toggle(item.id)}
                viewerAvatar={viewerAvatar}
                pendingUploadedFileIds={pendingUploadedFileIds}
                onRestoreUploadedFile={onRestoreUploadedFile}
                onTrashUploadedFile={onTrashUploadedFile}
                onPermanentlyDeleteUploadedFile={onPermanentlyDeleteUploadedFile}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
