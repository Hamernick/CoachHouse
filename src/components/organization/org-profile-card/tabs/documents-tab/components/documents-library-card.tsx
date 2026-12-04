"use client"

import { getDocumentEditorHref } from "@/lib/workspace/editor-navigation"

import Link from "next/link"
import { useContext, useId, type ReactNode } from "react"
import {
  IconDots,
  IconArrowRight,
  IconDownload,
  IconRestore,
  IconTrash,
} from "@tabler/icons-react"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { Button } from "@/components/ui/button"
import { ParticleDocumentLibrarySource } from "@/features/workspace-particles/client"
import { documentParticleReference } from "./documents-particle-reference"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import type { OrganizationDocumentFile } from "../hooks/use-organization-document-files"
import { DocumentTileSelect, tileAction, tileCaption, tileMenu, tileSurface } from "./document-tile"
import { DocumentThumbnail } from "./document-thumbnail"
import { DocumentListIdentity, fileListDetail, listRow, rowCaption, rowDetail, rowMenu, rowThumbnail } from "./document-list-row"
import { useDocumentSlotDrop } from "../hooks/use-document-slot-drop"
import {
  formatCardDate,
  isEmptyDocumentSlot,
  type LibraryItem,
} from "./documents-library-items"

type DocumentsLibraryCardProps = {
  spreadsheet?: import("@/lib/workspace/spreadsheet-file").WorkspaceSpreadsheetFile
  menuExtras?: ReactNode
  onDownload?: () => void
  onDelete?: () => void
  onMove?: () => void
  folderDragType?: string
  organizationId?: string
  actions?: ReactNode
  item: LibraryItem
  viewMode: "grid" | "list"
  selected: boolean
  selecting: boolean
  pending: boolean
  uploading: boolean
  canEdit: boolean
  editMode: boolean
  onOpen: (trigger: HTMLButtonElement) => void
  onDropFile?: (file: File) => void
  onToggle: () => void
  viewerAvatar?: string
  pendingUploadedFileIds: string[]
  onRestoreUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onTrashUploadedFile: (file: OrganizationDocumentFile) => Promise<void>
  onPermanentlyDeleteUploadedFile: (
    file: OrganizationDocumentFile
  ) => Promise<void>
}

export function DocumentsLibraryCard({
  spreadsheet,
  organizationId,
  folderDragType,
  onMove,
  onDownload,
  menuExtras,
  onDelete,
  actions,
  item,
  viewMode,
  selected,
  selecting,
  pending,
  uploading,
  canEdit,
  editMode,
  onOpen,
  onDropFile,
  onToggle,
  viewerAvatar,
  pendingUploadedFileIds,
  onRestoreUploadedFile,
  onTrashUploadedFile,
  onPermanentlyDeleteUploadedFile,
}: DocumentsLibraryCardProps) {
  const navigation = useContext(WorkspaceChatPanels)
  const missingUpload = isEmptyDocumentSlot(item)
  const drop = useDocumentSlotDrop(onDropFile)
  const dropDescriptionId = useId()
  const cardDate = formatCardDate(item.deletedAt ?? item.updatedAt)
  const detail = viewMode === "list" ? fileListDetail(item) : null
  const card = (
    <article
      {...(missingUpload ? drop.handlers : {})}
      data-document-id={item.id}
      data-document-dropzone={missingUpload || undefined}
      data-dragging-file={(missingUpload && drop.dragging) || undefined}
      data-selected={selected || undefined}
      aria-busy={uploading || undefined}
      className={cn(
        "group/card relative min-w-0",
        viewMode === "list" && listRow,
        viewMode === "grid" && "flex flex-col"
      )}
    >
      {actions}
      <Button
        type="button"
        data-particle-drag-surface="true"
        variant="ghost"
        className={cn(
          "absolute inset-0 z-0 h-auto w-auto rounded-xl border-2 border-transparent p-0 hover:bg-transparent focus-visible:ring-2",

          missingUpload &&
            drop.dragging &&
            "border-primary bg-primary/5 hover:bg-primary/5",

          viewMode === "list" && "rounded-2xl dark:hover:bg-transparent"
        )}
        onClick={(event) =>
          selecting ? onToggle() : onOpen(event.currentTarget)
        }
        aria-label={
          selecting
            ? `${selected ? "Deselect" : "Select"} ${item.name}`
            : uploading
              ? `Uploading ${item.name}…`
              : missingUpload
                ? item.row?.source === "roadmap"
                  ? `Start ${item.name}`
                  : `Upload ${item.name}`
                : `Open ${item.name}`
        }
        aria-describedby={missingUpload ? dropDescriptionId : undefined}
        disabled={
          pending ||
          (item.deleted && !selecting) ||
          (missingUpload && (selecting || !canEdit || !editMode)) ||
          uploading
        }
      />
      <div className={viewMode === "list" ? rowCaption : "contents"}>
      <h3
        title={item.name}
        aria-label={item.name}
        className={cn(
          "pointer-events-none relative z-10",
          viewMode === "list" ? "truncate text-sm leading-5 font-normal" : cn(tileCaption, "order-last")
        )}
      >
        {item.row?.source === "roadmap" && !selecting ? (
          <Link
            data-particle-drag-surface={folderDragType ? "true" : undefined}
            draggable={folderDragType ? false : undefined}
            href={
              item.coreDriveSource?.webViewLink ??
              getDocumentEditorHref(item.row.section.slug)
            }
            target={item.coreDriveSource ? "_blank" : undefined}
            rel={item.coreDriveSource ? "noopener noreferrer" : undefined}
            className="pointer-events-auto relative z-20 min-w-0 truncate hover:underline"
            aria-label={`Open ${item.name}${item.coreDriveSource ? " in Google Drive" : " editor"}`}
          >
            {item.name}
          </Link>
        ) : (
          <span className="truncate" title={item.name}>{item.name}</span>
        )}
      </h3>
      {detail && <span className={rowDetail}>{detail}</span>}
      </div>
      <div
        data-library-surface={viewMode === "grid" ? "" : undefined}
        className={cn(
          "pointer-events-none",
          viewMode === "grid" ? cn(tileSurface,
            missingUpload && "border border-dashed border-muted-foreground/40", drop.dragging && "border-primary bg-accent") :
            cn(rowThumbnail, "[&_svg]:size-5")
        )}
      >
        <DocumentThumbnail organizationId={organizationId} item={item} compact={viewMode === "list"} tile={viewMode === "grid"} />
      </div>
      {cardDate && !missingUpload ? (
        <div
          className={cn(
            "sr-only", viewMode === "list" && "hidden"
          )}
        >
          <span className="truncate tabular-nums">
            {item.deletedAt ? `Deleted ${cardDate}` : cardDate}
          </span>
        </div>
      ) : (
        <div
          id={missingUpload ? dropDescriptionId : undefined}
          className={missingUpload && viewMode === "grid" ? "pointer-events-none absolute inset-x-2 bottom-9 line-clamp-1 text-center text-xs text-muted-foreground" : "sr-only"}
        >
          {missingUpload
            ? uploading
              ? "Uploading…"
              : canEdit && editMode
                ? drop.dragging
                  ? "Drop file here"
                  : item.row?.source === "roadmap"
                    ? "Start writing or choose from Drive"
                    : "Drop file or click to upload"
                : "Not uploaded"
            : null}
        </div>
      )}
      {viewMode === "list" && <DocumentListIdentity mine={item.uploadedFile?.isMine || item.note?.source.kind === "module_note"} avatarUrl={viewerAvatar} />}
      {!actions && !selecting && (menuExtras || onDownload || onMove || onDelete || (item.uploadedFile && canEdit && editMode)) ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={viewMode === "list" ? rowMenu : cn(tileAction, "top-1.5 right-1.5", selected && "sm:opacity-100")}
              disabled={item.uploadedFile && pendingUploadedFileIds.includes(item.uploadedFile.id)}
              aria-label={`Manage ${item.name}`}
            >
              <IconDots className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className={tileMenu}
          >
            <DropdownMenuGroup>
              {menuExtras}
              {onDownload && <DropdownMenuItem onSelect={onDownload}><IconDownload aria-hidden />Download</DropdownMenuItem>}
              {onMove && <DropdownMenuItem onSelect={onMove}><IconArrowRight aria-hidden />Move to folder</DropdownMenuItem>}
              {(onMove || onDownload) && (onDelete || (item.uploadedFile && canEdit && editMode)) && <DropdownMenuSeparator />}
              {onDelete && <DropdownMenuItem variant="destructive" onSelect={onDelete}><IconTrash aria-hidden />Delete</DropdownMenuItem>}
              {item.uploadedFile && canEdit && editMode && (item.deleted ? (
                <>
                  <DropdownMenuItem
                    className="min-h-11 rounded-lg text-base sm:min-h-9 sm:text-sm"
                    onSelect={() =>
                      void onRestoreUploadedFile(item.uploadedFile!)
                    }
                  >
                    <IconRestore className="size-4" aria-hidden />
                    Restore
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    className="min-h-11 rounded-lg text-base sm:min-h-9 sm:text-sm"
                    onSelect={() => {
                      if (
                        window.confirm(
                          `Permanently delete ${item.name}? This cannot be undone.`
                        )
                      ) {
                        void onPermanentlyDeleteUploadedFile(item.uploadedFile!)
                      }
                    }}
                  >
                    <IconTrash className="size-4" aria-hidden />
                    Delete permanently
                  </DropdownMenuItem>
                </>
              ) : (
                <DropdownMenuItem
                  variant="destructive"
                  className="min-h-11 rounded-lg text-base sm:min-h-9 sm:text-sm"
                  onSelect={() => void onTrashUploadedFile(item.uploadedFile!)}
                >
                  <IconTrash className="size-4" aria-hidden />
                  Delete
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {!missingUpload && <DocumentTileSelect drive={Boolean(item.driveDocument || item.coreDriveSource)} name={item.name} selected={selected} onToggle={onToggle} disabled={pending} list={viewMode === "list"} />}
    </article>
  )
  return (
    <ParticleDocumentLibrarySource
      spreadsheet={spreadsheet}
      libraryFile={folderDragType ? { type: folderDragType, id: item.id } : undefined}
      document={documentParticleReference(item)}
      chatAction={navigation && !item.deleted && !missingUpload ? {
        available: () => Boolean(navigation.chatDestination.current?.accepts(item)),
        add: async () => {
          const destination = navigation.chatDestination.current
          if (!destination) throw new Error("Chat is unavailable.")
          await destination.add(item)
        },
      } : undefined}
      layout={viewMode}
      disabled={pending || uploading || selecting}
    >
      {card}
    </ParticleDocumentLibrarySource>
  )
}
