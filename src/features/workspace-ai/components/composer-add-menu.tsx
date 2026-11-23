"use client"

import Plus from "lucide-react/dist/esm/icons/plus"
import Paperclip from "lucide-react/dist/esm/icons/paperclip"
import Folder from "lucide-react/dist/esm/icons/folder"
import Shapes from "lucide-react/dist/esm/icons/shapes"
import FileText from "lucide-react/dist/esm/icons/file-text"
import Columns2 from "lucide-react/dist/esm/icons/columns-2"
import { useRef } from "react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

type Props = {
  disabled: boolean
  hasAttachment: boolean
  upload: () => void
  context?: () => void
  commands?: () => void
  document?: () => void
  compareFunding?: () => void
}

export function ComposerAddMenu({ disabled, hasAttachment, upload, context, commands, document, compareFunding }: Props) {
  const afterClose = useRef<(() => void) | null>(null)
  const actions = [
    { label: "Attach a file", detail: "Upload TXT, Markdown or CSV", icon: Paperclip, select: upload, disabled: hasAttachment },
    { label: "Add from workspace", detail: "Browse available sources", icon: Folder, select: context },
    { label: "Workspace commands", detail: "Create or browse particles", icon: Shapes, select: commands },
    { label: "Work on a document", detail: "Choose a document", icon: FileText, select: document },
    { label: "Compare funding", detail: "Review saved opportunities", icon: Columns2, select: compareFunding },
  ]
  return <DropdownMenu modal={false} onOpenChange={open => { if (open) afterClose.current = null }}>
    <DropdownMenuTrigger asChild>
      <Button aria-label="Add files and more" type="button" variant="ghost" size="icon" disabled={disabled}
        className="size-9 rounded-full [@media(pointer:coarse)]:size-11"><Plus aria-hidden /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" sideOffset={8} aria-label="Add files and more"
      className="nodrag nopan nowheel max-w-[calc(100vw-1rem)] rounded-2xl p-1.5 shadow-none"
      onCloseAutoFocus={event => {
        const action = afterClose.current
        if (!action) return
        event.preventDefault()
        afterClose.current = null
        action()
      }}>
      {actions.map(({ label, detail, icon: Icon, select, disabled: unavailable }) => select &&
        <DropdownMenuItem key={label} disabled={unavailable} onSelect={() => { if (select === upload) upload(); else afterClose.current = select }}
          className="min-h-9 gap-2.5 rounded-lg px-2.5 [@media(pointer:coarse)]:min-h-11">
          <Icon aria-hidden /><span>{label}</span><span className="min-w-0 truncate text-muted-foreground">{detail}</span>
        </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>
}
