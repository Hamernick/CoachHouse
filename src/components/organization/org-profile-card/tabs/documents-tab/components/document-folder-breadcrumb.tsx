import { Fragment } from "react"
import { FolderOpen } from "lucide-react"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { DocumentFolderButton } from "./document-folder-button"
import type { DocumentFolder } from "@/lib/organization/document-library-folders"

export function DocumentFolderBreadcrumb({ folders, current, open, dragType, drop }: {
  dragType: string; drop: (destination: string | null) => ((id: string) => Promise<boolean>) | undefined
  folders: DocumentFolder[]; current: DocumentFolder; open: (id: string | null) => void
}) {
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const parents: DocumentFolder[] = []
  let parentId = current.parentId
  while (parentId) {
    const parent = byId.get(parentId)
    if (!parent) break
    parents.push(parent)
    parentId = parent.parentId
  }
  return <Breadcrumb aria-label="Folder path" className="min-w-0 flex-1">
    <BreadcrumbList>
      <BreadcrumbItem><BreadcrumbLink asChild><DocumentFolderButton breadcrumb name="Files" open={() => open(null)} dragType={dragType} onFile={drop(null)} /></BreadcrumbLink></BreadcrumbItem>
      {parents.reverse().map(parent => <Fragment key={parent.id}>
        <BreadcrumbSeparator />
        <BreadcrumbItem className="min-w-0 max-w-full">
          <BreadcrumbLink asChild><DocumentFolderButton breadcrumb name={parent.name} open={() => open(parent.id)} dragType={dragType} onFile={drop(parent.id)} /></BreadcrumbLink>
        </BreadcrumbItem>
      </Fragment>)}
      <BreadcrumbSeparator />
      <BreadcrumbItem className="min-w-0 max-w-full">
        <FolderOpen aria-hidden className="size-4 shrink-0" />
        <h2 className="min-w-0 truncate" title={current.name}><BreadcrumbPage>{current.name}</BreadcrumbPage></h2>
      </BreadcrumbItem>
    </BreadcrumbList>
  </Breadcrumb>
}
