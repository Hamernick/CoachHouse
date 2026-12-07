"use client"

import { useMemo, type ReactNode } from "react"
import { useNodeId } from "@xyflow/react"
import { CanvasNodeGroupActions, useRegisterCanvasActionMenu } from "./canvas-action-menu-registry"
import { ArrowCurvedRight, Share } from "@openai/apps-sdk-ui/components/Icon"
import PencilIcon from "lucide-react/dist/esm/icons/pencil"
import EllipsisIcon from "lucide-react/dist/esm/icons/ellipsis"
import { ParticleButton as Button, ParticleButtonLink } from "@/components/ui/particle-ui"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export function CanvasCornerActions({ title, selected, open, setOpen, onAddToChat, edit, hasShareAction = false, children, surface, onCloseAutoFocus, onSidebarOpen }: {
  title: string; selected: boolean; open: boolean; setOpen: (open: boolean) => void
  edit?: { href: string; open?: () => void } | { href?: undefined; open: () => void }
  hasShareAction?: boolean
  onAddToChat?: () => void; children: ReactNode; surface?: Record<string, string>
  onSidebarOpen?: () => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const buttonClass = "size-8 rounded-full border bg-background text-foreground shadow-none transition-none [@media(hover:none)]:size-11"
  const corner = Boolean(onAddToChat)
  const editClass = cn(buttonClass, "absolute left-0 top-0 translate-x-1/4 translate-y-[12%] after:absolute after:-inset-1")
  const nodeId = useNodeId()
  const menuContent = useMemo(() => (
    <DropdownMenuContent
      {...surface}
      align="end"
      sideOffset={6}
      collisionPadding={12}
      className="nodrag nopan nowheel w-52 rounded-2xl p-1.5 shadow-none motion-reduce:animate-none"
      onPointerUpCapture={event => { if (event.button === 2 || (event.button === 0 && event.ctrlKey)) event.preventDefault() }}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {children}
      {nodeId && <CanvasNodeGroupActions id={nodeId} />}
      {corner && !hasShareAction && <DropdownMenuItem disabled><Share aria-hidden />Share…</DropdownMenuItem>}
    </DropdownMenuContent>
  ), [surface, onCloseAutoFocus, children, nodeId, corner, hasShareAction])
  const hasMenu = Boolean(children || corner)
  const menu = useMemo(
    () => hasMenu ? { content: menuContent, onOpen: onSidebarOpen, openOnCanvas: () => setOpen(true) } : null,
    [hasMenu, menuContent, onSidebarOpen, setOpen],
  )
  useRegisterCanvasActionMenu(nodeId, menu)
  return (
    <div
      {...surface}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "nodrag nopan pointer-events-none absolute z-10 opacity-0 transition-opacity duration-100 group-focus-within/particle:pointer-events-auto group-focus-within/particle:opacity-100 group-hover/particle:pointer-events-auto group-hover/particle:opacity-100 motion-reduce:transition-none [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100",
        corner ? "left-full top-0 size-0 hover:opacity-100 [&>button]:pointer-events-auto [&>a]:pointer-events-auto before:absolute before:-left-10 before:-top-11 before:size-[5.5rem] before:[clip-path:polygon(0_0,55%_0,100%_40%,100%_100%,40%_100%,40%_62%,30%_55%,0_55%)] [@media(hover:none)]:before:hidden" : "-right-4 -top-4 p-1",
        (selected || open) && "pointer-events-auto opacity-100"
      )}
    >
      {edit?.href && <ParticleButtonLink href={edit.href} color="secondary" data-uniform="" variant="soft" size="lg"
        aria-label={`Edit ${title}`} title={`Edit ${title}`}
        className={editClass}
        onClick={(event: React.MouseEvent<HTMLAnchorElement>) => {
          if (edit.open && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault()
            edit.open()
          }
        }}>
        <PencilIcon aria-hidden />
      </ParticleButtonLink>}
      {(children || corner) && <DropdownMenu
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button color="secondary" uniform
            {...surface}
            type="button"
            variant="soft"
            size="lg"
            aria-label={`Actions for ${title}`}
            className={cn(buttonClass, corner && "absolute left-0 top-0 -translate-x-[112%] -translate-y-[125%] after:absolute after:-inset-1")}
          >
            <EllipsisIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        {menuContent}
      </DropdownMenu>}
      {onAddToChat && <>
        <Button {...surface} color="secondary" uniform variant="soft" size="lg" type="button"
          aria-label={`Add ${title} to chat`} title="Add to chat" className={cn(buttonClass, "absolute left-0 top-0 -translate-x-[8%] -translate-y-[92%] after:absolute after:-inset-1")}
          onClick={onAddToChat}>
          <ArrowCurvedRight aria-hidden />
        </Button>
        {edit && !edit.href && <Button {...surface} color="secondary" uniform variant="soft" size="lg" type="button"
          aria-label={`Edit ${title}`} title={`Edit ${title}`} className={editClass} onClick={edit.open}>
          <PencilIcon aria-hidden />
        </Button>}
      </>}
    </div>
  )
}
