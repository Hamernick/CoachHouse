import { DocumentsLibraryTypeIcon } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-type-icon"
import { resolveDocumentsLibraryFileType } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { formatBytes } from "@/components/organization/org-profile-card/tabs/documents-tab/helpers"

export function TaskDocumentLabel({ file }: { file: Pick<File, "name" | "type" | "size"> }) {
  return <>
    <span className="shrink-0 [&>svg]:size-5">
      <DocumentsLibraryTypeIcon type={resolveDocumentsLibraryFileType(file.type, file.name)} />
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
      <span className="truncate text-sm font-medium" title={file.name}>{file.name}</span>
      <span className="text-xs text-muted-foreground">{file.size ? formatBytes(file.size) : "0 B"}</span>
    </span>
  </>
}
