"use client"

import type { ReactNode } from "react"
import MoreHorizontalIcon from "lucide-react/dist/esm/icons/more-horizontal"
import PencilIcon from "lucide-react/dist/esm/icons/pencil"
import ArrowRightIcon from "lucide-react/dist/esm/icons/arrow-right"
import DownloadIcon from "lucide-react/dist/esm/icons/download"
import TrashIcon from "lucide-react/dist/esm/icons/trash"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

import { GoogleDriveMark } from "./google-drive-mark"

export function CoreDocumentMenu({
  canEditContent = true,
  title,
  pending,
  onEdit,
  onReplace,
  onRemove,
  onMove,
  onDownload,
  menuClassName,
  menuExtras,
  className,
}: {
  canEditContent?: boolean
  title: string
  pending: boolean
  onEdit: () => void
  onReplace: () => void
  onDownload?: () => void
  menuExtras?: ReactNode
  menuClassName?: string
  onMove?: () => void
  onRemove: () => void
  className?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button

          type="button"
          variant="ghost"
          size="icon"
          className={className ?? "size-11 sm:size-8"}
          disabled={pending}
          aria-label={`Manage ${title}`}
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={menuClassName} align="end"
      >
        <DropdownMenuGroup>
          <DropdownMenuItem className="min-h-11 sm:min-h-9" onSelect={onEdit} disabled={!canEditContent}>
            <PencilIcon aria-hidden="true" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 sm:min-h-9"
            onSelect={onReplace}
          >
            <GoogleDriveMark />
            Replace with Google Drive…
          </DropdownMenuItem>
          {menuExtras}
          {onDownload && <DropdownMenuItem onSelect={onDownload}><DownloadIcon aria-hidden />Download</DropdownMenuItem>}
          {onMove && <DropdownMenuItem onSelect={onMove}><ArrowRightIcon aria-hidden />Move to folder</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="min-h-11 sm:min-h-9"
            variant="destructive"
            onSelect={onRemove}
            disabled={!canEditContent}
          >
            <TrashIcon aria-hidden="true" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
