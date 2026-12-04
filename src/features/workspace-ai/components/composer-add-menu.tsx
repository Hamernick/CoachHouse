"use client"

import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import Plus from "lucide-react/dist/esm/icons/plus"
import Paperclip from "lucide-react/dist/esm/icons/paperclip"
import Folder from "lucide-react/dist/esm/icons/folder"
import Shapes from "lucide-react/dist/esm/icons/shapes"
import FileText from "lucide-react/dist/esm/icons/file-text"
import { useRef } from "react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

type Props = {
  disabled: boolean
  hasAttachment: boolean
  upload: () => void
  workspaceFileOnly?: boolean
  workspaceFile?: () => void
  context?: () => void
  commands?: () => void
  document?: () => void
}

export function ComposerAddMenu({ disabled, hasAttachment, upload, workspaceFile, workspaceFileOnly, context, commands, document }: Props) {
  const afterClose = useRef<(() => void) | null>(null)
  const actions = [
    { label: "Attach a file", icon: Paperclip, select: upload, disabled: hasAttachment },
    { label: "Attach workspace file", icon: FileText, select: workspaceFile },
    { label: "Add from workspace", detail: "Browse available sources", icon: Folder, select: context },
    { label: "Workspace commands", detail: "Create or browse particles", icon: Shapes, select: commands },
    { label: "Work on a document", detail: "Choose a document", icon: FileText, select: document },
  ]
  return <DropdownMenu modal={false} onOpenChange={open => { if (open) afterClose.current = null }}>
    <ComposerTooltip label="Add"><DropdownMenuTrigger asChild>
      <Button aria-label="Add files and more" type="button" variant="ghost" size="icon" disabled={disabled}
        className="size-9 rounded-full disabled:pointer-events-auto [@media(pointer:coarse)]:size-11"><Plus aria-hidden /></Button>
    </DropdownMenuTrigger></ComposerTooltip>
    <DropdownMenuContent side="top" align="start" sideOffset={8} aria-label="Add files and more"
      className="nodrag nopan nowheel max-w-[calc(100vw-1rem)] rounded-2xl p-1.5 shadow-none"
      onCloseAutoFocus={event => {
        const action = afterClose.current
        if (!action) return
        event.preventDefault()
        afterClose.current = null
        action()
      }}>
      {actions.map(({ label, detail, icon: Icon, select, disabled: unavailable }) => select && (!workspaceFileOnly || select === workspaceFile) &&
        <DropdownMenuItem key={label} disabled={unavailable} onSelect={() => { if (select === upload) upload(); else afterClose.current = select }}
          className="min-h-9 gap-2.5 rounded-lg px-2.5 [@media(pointer:coarse)]:min-h-11">
          <Icon aria-hidden /><span>{label}</span>{detail && <span className="min-w-0 truncate text-muted-foreground">{detail}</span>}
        </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>
}
