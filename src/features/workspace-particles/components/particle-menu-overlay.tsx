"use client"

import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { toast } from "@/lib/toast"
import { ParticleSurfaceContext, useParticleSurface } from "./particle-surface"

type MenuState = { open: boolean; setOpen: (open: boolean) => void }
const MenuContext = createContext<MenuState | null>(null)
export function ParticleMenuProvider({ value, children }: { value: MenuState; children: ReactNode }) {
  return <MenuContext.Provider value={value}>{children}</MenuContext.Provider>
}

export function ParticleMenuOverlay({
  title,
  selected = false,
  children,
  onEdit,
  onOpen,
  onCloseAutoFocus,
}: {
  title: string
  selected?: boolean
  children: ReactNode
  onEdit?: () => void
  onOpen?: () => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const context = useContext(MenuContext)
  const [localOpen, setLocalOpen] = useState(false)
  const open = context?.open ?? localOpen
  const setOpen = context?.setOpen ?? setLocalOpen
  const opened = useRef(onOpen)
  opened.current = onOpen
  useEffect(() => { if (open) opened.current?.() }, [open])
  const particle = useContext(ParticleSurfaceContext)
  const destination = useContext(ParticleChatDestination)
  const corner = Boolean(particle && context)
  const surface = useParticleSurface()
  return <CanvasCornerActions title={title} selected={selected} open={open} setOpen={setOpen}
    edit={corner && onEdit ? { open: onEdit } : undefined} hasShareAction={Boolean(onEdit)}
    surface={surface()} onSidebarOpen={onOpen} onCloseAutoFocus={onCloseAutoFocus}
    onAddToChat={corner && particle ? () => {
      const add = destination?.current
      const problem = add ? add(particle) : "Chat is unavailable in this workspace."
      if (problem) toast.error(problem)
    } : undefined}>{children}</CanvasCornerActions>
}
