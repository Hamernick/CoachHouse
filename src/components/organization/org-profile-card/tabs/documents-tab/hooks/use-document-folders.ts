"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { documentFolderLibrary, type DocumentFolderCommand } from "@/lib/organization/document-library-folders"
import { type DocumentListReader, documentLibraryUrl, useDocumentLibraryRead, type DocumentLibraryScope } from "./use-document-library-read"

export function postDocumentFolderCommand(scope: DocumentLibraryScope, canvas: string, command: DocumentFolderCommand) {
  const endpoint = "/api/account/document-folders?canvas=" + encodeURIComponent(canvas)
  return fetch(documentLibraryUrl(endpoint, scope), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
  })
}

export function useFolderDirectory(scope: DocumentLibraryScope, canvas: string) {
  const endpoint = "/api/account/document-folders?canvas=" + encodeURIComponent(canvas)
  const read = useCallback(async (readList: DocumentListReader, current: DocumentLibraryScope) => {
    return readList(documentLibraryUrl(endpoint, current), documentFolderLibrary.parse)
  }, [endpoint])
  return useDocumentLibraryRead(scope, read)
}

export function useDocumentFolders(scope: DocumentLibraryScope, canvas: string) {
  const [openId, open] = useState<string | null>(null)
  const driveDestinationKey = JSON.stringify(["folder-drive-connect", scope.organizationId, scope.userId, canvas])
  function rememberDriveDestination() {
    if (openId) sessionStorage.setItem(driveDestinationKey, openId)
  }
  const library = useFolderDirectory(scope, canvas)
  useEffect(() => {
    if (!library.data || new URLSearchParams(window.location.search).get("googleDrive") !== "connected") return
    const destination = sessionStorage.getItem(driveDestinationKey)
    if (!destination) return
    sessionStorage.removeItem(driveDestinationKey)
    if (library.data.folders.some(folder => folder.id === destination)) open(destination)
  }, [driveDestinationKey, library.data])
  const [movingId, startMove] = useState<string | null>(null)
  const [creating, create] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState("")
  async function save(command: DocumentFolderCommand) {
    if (pending.current) return false
    const update = library.captureUpdate()
    pending.current = true
    setBusy(true)
    setError("")
    let accessDenied = false
    try {
      const res = await postDocumentFolderCommand(scope, canvas, command)
      if (!res.ok) {
        accessDenied = res.status === 401 || res.status === 403
        const message = await res.json()
        throw new Error(message.error || "Folder changes could not be saved.")
      }
      if (command.action === "move") {
        update(current => ({ ...current, folders: current.folders.map(folder => {
          const items = folder.items.filter(id => id !== command.item)
          if (folder.id === command.folderId) items.push(command.item)
          return { ...folder, items }
        }) }))
        library.revalidate()
      } else if (command.action === "add" || command.action === "remove") {
        update(current => ({ ...current, folders: current.folders.map(folder => {
          if (folder.id !== command.folderId) return folder
          const items = command.action === "add" ? [...new Set([...folder.items, ...command.items])]
            : folder.items.filter(id => !command.items.includes(id))
          return { ...folder, items }
        }) }))
        library.revalidate()
      } else if (command.action === "favorite" || command.action === "rename_file" || command.action === "move_folder") {
        update(current => {
          if (command.action === "rename_file") return { ...current, aliases: { ...current.aliases, [command.item]: command.name } }
          if (command.action === "move_folder") return { ...current, folders: current.folders.map(f => f.id === command.folderId ? { ...f, parentId: command.parentId, revision: f.revision + 1 } : f) }
          const favorites = current.favorites.filter(key => key !== command.item)
          if (command.enabled) favorites.push(command.item)
          return { ...current, favorites }
        })
        library.revalidate()
      } else {
        library.refresh()
      }
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Folder changes could not be saved.")
      if (accessDenied) library.refresh()
      else library.revalidate()
      return false
    } finally {
      setBusy(false)
      pending.current = false
    }
  }
  function move(item: string, folderId: string | null) {
    const fromFolderIds = library.data?.folders.filter(folder => folder.items.includes(item)).map(folder => folder.id)
    if (!fromFolderIds || !library.data?.canEdit) return Promise.resolve(false)
    return save({ action: "move", item, folderId, fromFolderIds })
  }
  return { scope, canvas, move, movingId, startMove, rememberDriveDestination, library, openId, open, creating, create, busy, error, save, clearError: () => setError("") }
}
export type DocumentFolders = ReturnType<typeof useDocumentFolders>
