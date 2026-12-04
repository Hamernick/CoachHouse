"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { toast } from "@/lib/toast"
import type { WorkspaceCardOverflowAction } from "./workspace-board-types"

export const WorkspaceBoardCanvasChrome = createContext<{
  host: HTMLDivElement | null
  title: string
  selected: boolean
  remove?: () => void
} | null>(null)

export function WorkspaceBoardCanvasHeader({
  canEdit, editorHref, onEditorOpen, onToggleCanvasFullscreen, menuActions, headerMeta, headerAction,
}: {
  canEdit: boolean
  editorHref?: string | null
  onEditorOpen?: () => void
  onToggleCanvasFullscreen?: () => void
  menuActions: WorkspaceCardOverflowAction[]
  headerMeta?: ReactNode
  headerAction?: ReactNode
}) {
  const chrome = useContext(WorkspaceBoardCanvasChrome)
  const destination = useContext(ParticleChatDestination)
  const [open, setOpen] = useState(false)
  if (!chrome) return null
  const edit = canEdit && (editorHref
    ? { href: editorHref, open: onEditorOpen }
    : onEditorOpen ? { open: onEditorOpen }
      : onToggleCanvasFullscreen ? { open: onToggleCanvasFullscreen } : undefined)
  return <>
    {(headerMeta || headerAction) && <div className="nodrag nopan flex min-h-8 items-center justify-between gap-2 px-3 py-1">
      {headerMeta}{headerAction}
    </div>}
    {chrome.host && createPortal(
      <CanvasCornerActions
        title={chrome.title}
        selected={chrome.selected}
        open={open}
        setOpen={setOpen}
        edit={edit || undefined}
        onAddToChat={() => {
          if (!destination?.current) return toast.error("Chat is unavailable in this workspace.")
          const problem = destination.current({ groupTitle: chrome.title, particles: [], widgets: [chrome.title] })
          if (problem) toast.error(problem)
        }}
      >
        {menuActions.map(action => action.kind === "callback" || action.disabled
          ? <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={action.kind === "callback" ? action.onSelect : undefined}>{action.icon}{action.label}</DropdownMenuItem>
          : <DropdownMenuItem key={action.id} asChild><Link href={action.href} target={action.target} download={action.download}>{action.icon}{action.label}</Link></DropdownMenuItem>)}
        {onToggleCanvasFullscreen && <DropdownMenuItem onSelect={onToggleCanvasFullscreen}>Open fullscreen</DropdownMenuItem>}
        {chrome.remove && canEdit && <DropdownMenuItem onSelect={chrome.remove}>Remove from canvas</DropdownMenuItem>}
      </CanvasCornerActions>,
      chrome.host
    )}
  </>
}
