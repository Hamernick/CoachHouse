import { useOrganizationDocumentFiles } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-organization-document-files"

const initial = [
  { id: "packet", name: "Board packet", fileType: "pdf", updatedAt: null },
  { id: "notes", name: "Meeting notes", fileType: "document", contentPreview: "Board meeting notes", href: "/documents/meeting-notes", row: { source: "roadmap", section: { content: "<h2>Workshop agenda</h2><p>" + "Workshop notes. ".repeat(80) + "</p><ul><li>Closing discussion</li></ul>" } }, updatedAt: null },
  { id: "budget", name: "Budget", fileType: "spreadsheet", updatedAt: null },
]

export function useWorkspaceFileLibrary(scope: { organizationId: string; userId: string }) {
  const storage = useOrganizationDocumentFiles(scope)
  const extra = location.search.includes("file-drops") ? [{id: "uploaded:fixture", name: "Canvas photo", fileType: "document", updatedAt: null}] : []
  return { items: [...initial, ...extra, ...storage.files.map(file => ({ id: "uploaded:" + file.id, name: file.name, fileType: "document", updatedAt: file.updatedAt }))],
    canUpload: storage.hasStorageAccess, uploadFiles: storage.uploadFiles }
}
