import { FolderDocumentsFinder } from "@openai/apps-sdk-ui/components/Icon"
import { tileSurface } from "./document-tile"
import { cn } from "@/lib/utils"
import { DocumentThumbnail } from "./document-thumbnail"
import { isEmptyDocumentSlot, type LibraryItem } from "./documents-library-items"
import type { DocumentFolder } from "@/lib/organization/document-library-folders"

function previewPriority(file: LibraryItem) {
  if (file.previewPath && (file.fileType === "image" || file.driveDocument)) return 3
  if (file.contentPreview) return 2
  return file.previewPath && file.fileType === "pdf" ? 1 : 0
}

export function DocumentFolderTilePreview({ files, subfolders, organizationId }: {
  files: LibraryItem[]
  subfolders: DocumentFolder[]
  organizationId?: string
}) {
  const documents = files.filter(file => !file.deleted && !isEmptyDocumentSlot(file) && (!file.driveDocument || file.driveDocument.status === "available"))
    .sort((left, right) => previewPriority(right) - previewPriority(left)).slice(0, 3)
  const pages = [
    ...documents.map(file => ({ id: file.id, name: file.name, file })),
    ...subfolders.slice(0, 3 - documents.length).map(folder => ({ id: folder.id, name: folder.name, file: null })),
  ]
  return <span data-library-surface="" aria-hidden="true" className={cn(tileSurface, "transition-colors group-hover/folder:bg-accent group-data-[library-drag-over=true]/folder:ring-2 group-data-[library-drag-over=true]/folder:ring-inset group-data-[library-drag-over=true]/folder:ring-primary dark:group-hover/folder:bg-[#2a2a2a]")}>
    {pages.length === 0 && <FolderDocumentsFinder className="size-[20%] min-h-[26%] dark:text-neutral-100" />}
    {pages.length === 1 && pages[0].file?.fileType === "image" ? <span className="pointer-events-none absolute inset-0 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/folder:-translate-y-[5px]">
      <DocumentThumbnail item={pages[0].file} organizationId={organizationId} compact={false} tile />
    </span> : pages.map(({ id, name, file }, i) => <span key={id} className={cn(
      "pointer-events-none absolute left-1/2 h-[84%] w-[65%] overflow-hidden rounded-t-xl border border-foreground/10 bg-card text-card-foreground shadow-sm",
      "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.25,1,0.5,1)]",
      i === 0 && "top-[32%] z-10 -translate-x-1/2 motion-safe:group-hover/folder:-translate-y-[5px]",
      i === 1 && "top-[35%] -translate-x-[62%] -rotate-3 motion-safe:group-hover/folder:-translate-x-[64%] motion-safe:group-hover/folder:-translate-y-[3px] motion-safe:group-hover/folder:-rotate-5",
      i === 2 && "top-[35%] -translate-x-[38%] rotate-3 motion-safe:group-hover/folder:-translate-x-[36%] motion-safe:group-hover/folder:-translate-y-[3px] motion-safe:group-hover/folder:rotate-5",
    )}>
      {file ? <>
        <span className="block truncate px-2 pt-2 text-left text-[10px] font-medium">{name}</span>
        <DocumentThumbnail item={file} organizationId={organizationId} compact={false} />
      </> : <span className="flex items-center gap-1.5 px-2 pt-2 text-xs"><FolderDocumentsFinder className="size-3" /><span className="truncate">{name}</span></span>}
    </span>)}
  </span>
}
