"use client"

import { useContext, useState, type ReactNode } from "react"

import Link from "next/link"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { toast } from "@/lib/toast"
import { WorkspaceBoardNodeCardShell } from "./workspace-board-node-card-shell"
import type {
  WorkspaceCardOverflowAction,
  WorkspaceCardSize,
} from "./workspace-board-types"

export function WorkspaceBoardOrganizationCardShell({
  title,
  organizationName, canvasSelected,
  subtitle,
  headerMeta,
  headerAction,
  size,
  presentationMode,
  fullHref,
  canEdit,
  editorHref = null,
  onEditorOpen,
  menuActions = [],
  contentClassName,
  isCanvasFullscreen = false,
  onToggleCanvasFullscreen,
  children,
}: {
  canvasSelected?: boolean
  organizationName?: string
  title: string
  subtitle: string
  headerMeta?: ReactNode
  headerAction?: ReactNode
  size: WorkspaceCardSize
  presentationMode: boolean
  fullHref: string
  canEdit: boolean
  editorHref?: string | null
  onEditorOpen?: () => void
  menuActions?: WorkspaceCardOverflowAction[]
  contentClassName?: string
  isCanvasFullscreen?: boolean
  onToggleCanvasFullscreen?: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const destination = useContext(ParticleChatDestination)
  const onCanvas = canvasSelected !== undefined
  const hasMenu = Boolean(onToggleCanvasFullscreen || menuActions.length)
  const controls = onCanvas && <CanvasCornerActions title={title} selected={canvasSelected ?? false} open={open} setOpen={setOpen}
    edit={canEdit && editorHref ? { href: editorHref, open: onEditorOpen } : undefined}
    onAddToChat={() => {
      if (!destination?.current) return toast.error("Chat is unavailable in this workspace.")
      const problem = destination.current({ groupTitle: title, particles: [], widgets: organizationName ? [organizationName] : [] })
      if (problem) toast.error(problem)
    }}>
    {hasMenu ? <>
      {menuActions.map(action => action.kind === "callback" || action.disabled
        ? <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={action.kind === "callback" ? action.onSelect : undefined}>{action.icon}{action.label}</DropdownMenuItem>
        : <DropdownMenuItem key={action.id} asChild><Link href={action.href} target={action.target} download={action.download}>{action.icon}{action.label}</Link></DropdownMenuItem>)}
      {onToggleCanvasFullscreen && <DropdownMenuItem onSelect={onToggleCanvasFullscreen}>Open fullscreen</DropdownMenuItem>}
    </> : null}
  </CanvasCornerActions>
  return (
    <WorkspaceBoardNodeCardShell
      cardId="organization-overview"
      compact
      cornerActions={controls}
      shellClassName={onCanvas ? "group/particle" : undefined}
      title={title}
      subtitle={subtitle}
      headerMeta={headerMeta}
      headerAction={headerAction}
      hideTitle={onCanvas && !isCanvasFullscreen}
      hideSubtitle
      size={size}
      presentationMode={presentationMode}
      fullHref={fullHref}
      canEdit={canEdit}
      editorHref={onCanvas ? null : editorHref}
      onEditorOpen={onEditorOpen}
      menuActions={onCanvas ? [] : menuActions}
      contentClassName={contentClassName}
      contentPanelClassName="overflow-hidden p-0"
      isCanvasFullscreen={isCanvasFullscreen}
      onToggleCanvasFullscreen={onCanvas ? undefined : onToggleCanvasFullscreen}
    >
      {children}
    </WorkspaceBoardNodeCardShell>
  )
}
