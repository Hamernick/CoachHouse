"use client"

import { useCallback, useContext, useState, useSyncExternalStore } from "react"
import { useReactFlow } from "@xyflow/react"
import EllipsisIcon from "lucide-react/dist/esm/icons/ellipsis"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CanvasActionMenus } from "@/components/workspace/canvas-action-menu-registry"

const empty = () => undefined

export function NavigationRowActions({ id, title }: { id: string; title: string }) {
  const menus = useContext(CanvasActionMenus)
  const flow = useReactFlow()
  const [open, setOpen] = useState(false)
  const subscribe = useCallback((notify: () => void) =>
    open && menus ? menus.subscribe(id, notify) : empty, [id, menus, open])
  const read = useCallback(() => open ? menus?.get(id) : undefined, [id, menus, open])
  const menu = useSyncExternalStore(subscribe, read, empty)

  function changeOpen(next: boolean) {
    if (next) {
      const current = menus?.get(id)
      if (current) current.onOpen?.()
      else {
        // Offscreen nodes mount their own action handlers when brought into view.
        const node = flow.getNode(id)
        if (!node || node.hidden) return
        const bounds = flow.getNodesBounds([node])
        void flow.setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { zoom: flow.getZoom() })
      }
    }
    setOpen(next)
  }

  return <DropdownMenu open={open} onOpenChange={changeOpen}>
    <DropdownMenuTrigger asChild>
      <Button type="button" size="icon" variant="ghost" aria-label={`Actions for ${title}`}
        className="size-8 shrink-0 rounded-full text-muted-foreground [@media(pointer:coarse)]:size-11">
        <EllipsisIcon aria-hidden />
      </Button>
    </DropdownMenuTrigger>
    {menu?.content}
  </DropdownMenu>
}
