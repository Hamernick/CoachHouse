"use client"

import { getDocumentEditorHref } from "@/lib/workspace/editor-navigation"
import { CoreDocumentChoices } from "@/components/roadmap/core-document-source/core-document-choices"
import type { useCoreDocumentSource } from "@/components/roadmap/core-document-source/use-core-document-source"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import type { LibraryItem } from "./documents-library-items"

export function CoreChoiceDialog({
  item,
  source,
  canWrite,
  onClose,
}: {
  item: LibraryItem | null
  source: ReturnType<typeof useCoreDocumentSource>
  canWrite: boolean
  onClose: () => void
}) {
  const section = item?.row?.source === "roadmap" ? item.row.section : null
  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open && !source.pending) onClose()
      }}
    >
      <DialogContent>
        <DialogTitle className="sr-only">
          Choose a source for {item?.name}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Start a draft in Coach House or link a file from Google Drive.
        </DialogDescription>
        {section && item && (
          <CoreDocumentChoices
            title={item.name}
            canWrite={canWrite}
            pending={source.pending}
            error={source.error}
            onWrite={() =>
              window.location.assign(getDocumentEditorHref(section.slug, true))
            }
            onDrive={() => {
              onClose()
              void source.change(section, "drive")
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
