"use client"

import { useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"

type HeaderActionsPortalProps = {
  children: React.ReactNode
  slot?: "center" | "right" | "search"
}

export function HeaderActionsPortal({ children, slot = "center" }: HeaderActionsPortalProps) {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const targetId = `site-header-actions-${slot}`
    const el = document.getElementById(targetId)
    setMountNode(el as HTMLElement | null)
  }, [slot])

  if (!mountNode) return null
  return createPortal(children, mountNode)
}
