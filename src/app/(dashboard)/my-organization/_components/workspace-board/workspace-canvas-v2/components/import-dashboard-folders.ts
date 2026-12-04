import type { DocumentFolderCommand } from "@/lib/organization/document-library-folders"

export type DroppedEntry = FileSystemEntry | File

/** Read handles synchronously while the browser still exposes the drag data store. */
export function captureDashboardDrop(transfer: DataTransfer): DroppedEntry[] {
  const items = Array.from(transfer.items ?? []).filter(item => item.kind === "file")
  if (!items.length) return Array.from(transfer.files)
  return items.flatMap((item): DroppedEntry[] => {
    const entry = item.webkitGetAsEntry?.() ?? item.getAsFile()
    return entry ? [entry] : []
  })
}

export function isDroppedFolder(entry: DroppedEntry): entry is FileSystemDirectoryEntry {
  return "isDirectory" in entry && entry.isDirectory
}

type Operations = {
  write: (command: Extract<DocumentFolderCommand, { action: "create" | "add" }>) => Promise<void>
  upload: (file: File) => Promise<string | undefined>
  active: () => boolean
}

export async function importDashboardFolders(roots: DroppedEntry[], ops: Operations) {
  const pinned: string[] = []
  const errors: string[] = []
  let files = 0, folders = 0, unfiled = 0

  async function visit(entry: DroppedEntry, parentId: string | null, parentPath: string) {
    if (!ops.active()) return
    const path = parentPath ? parentPath + "/" + entry.name : entry.name
    try {
      if (isDroppedFolder(entry)) {
        const folderId = crypto.randomUUID()
        await ops.write({ action: "create", name: entry.name, folderId, parentId })
        folders++
        if (!parentId) pinned.push("folder:" + folderId)
        const reader = entry.createReader()
        while (ops.active()) {
          const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
          if (!batch.length) break
          for (const child of batch) await visit(child, folderId, path)
        }
        return
      }
      const file = "isFile" in entry
        ? await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
        : entry
      if (!ops.active()) return
      const id = await ops.upload(file)
      if (!id) throw new Error("Upload failed.")
      files++
      const key = "uploaded:" + id
      if (!parentId) pinned.push(key)
      else {
        try { await ops.write({ action: "add", folderId: parentId, items: [key] }) }
        catch (cause) { unfiled++; throw cause }
      }
    } catch (cause) {
      errors.push(path + (cause instanceof Error ? " — " + cause.message : ""))
    }
  }

  for (const root of roots) await visit(root, null, "")
  return { pinned, errors, files, folders, unfiled }
}
