"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { DocumentFolders } from "../hooks/use-document-folders"

export function MoveDocumentDialog({ controller, itemId, name }: { controller: DocumentFolders; itemId: string; name: string }) {
  const [destination, choose] = useState("")
  const folders = controller.library.data?.folders ?? []
  const movingFolder = folders.find(folder => "folder:" + folder.id === itemId)
  const [revision] = useState(movingFolder?.revision)
  const current = folders.filter(folder => folder.items.includes(itemId))
  const paths = new Map(folders.map(folder => [folder.id, folder]))
  const options = folders.map(folder => {
    const names = [folder.name]
    const ancestors = new Set([folder.id])
    let parent = folder.parentId ? paths.get(folder.parentId) : undefined
    while (parent && !ancestors.has(parent.id)) {
      ancestors.add(parent.id)
      names.unshift(parent.name)
      parent = parent.parentId ? paths.get(parent.parentId) : undefined
    }
    return { id: folder.id, path: names.join(" / "), blocked: Boolean(movingFolder && (ancestors.has(movingFolder.id) || movingFolder.parentId === folder.id)) }
  }).sort((a, b) => a.path.localeCompare(b.path))
  const close = () => controller.startMove(null)
  return <Dialog open onOpenChange={open => { if (!open && !controller.busy) close() }}>
    <DialogContent><DialogHeader><DialogTitle>Move {name}</DialogTitle>
      <DialogDescription>Choose a destination in Files.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={async event => {
        event.preventDefault()
        if (!destination) return
        const parentId = destination === "root" ? null : destination
        const success = movingFolder && revision ? await controller.save({ action: "move_folder", folderId: movingFolder.id, parentId, revision }) :
          await controller.move(itemId, parentId)
        if (success) close()
      }}>
        <label className="grid gap-1 text-sm">Destination
          <select className="h-10 w-full rounded-md border bg-background px-3" value={destination} required onChange={event => choose(event.target.value)}>
            <option value="" disabled>Select a destination</option>
            <option value="root" disabled={movingFolder ? !movingFolder.parentId : !current.length}>Files</option>
            {options.map(option => <option key={option.id} value={option.id} disabled={option.blocked || current.length === 1 && current[0].id === option.id}>{option.path}</option>)}
          </select>
        </label>
        {controller.error && <p role="alert">{controller.error}</p>}
        <DialogFooter><Button type="button" variant="ghost" disabled={controller.busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!destination || controller.busy}>Move</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
