"use client"

import { useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { Toaster } from "@/components/ui/sonner"
import styles from "./workspace-toaster.module.css"

export function ClientToaster() {
  const pathname = usePathname()
  const workspace = pathname === "/workspace" || pathname === "/my-organization"
  const host = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = host.current
    if (!workspace || !element) return
    let frame = 0
    let anchor: HTMLElement | null = null
    function setOffset(property: string, value: string) {
      if (element?.style.getPropertyValue(property) !== value) element?.style.setProperty(property, value)
    }
    function position() {
      frame = 0
      if (!element || !element.querySelector("[data-sonner-toast]")) return
      // Follow the rendered form even during sidebar and keyboard transitions.
      if (!anchor?.isConnected) {
        const canvas = document.querySelector(".workspace-layout-surface")
        anchor = canvas?.querySelector<HTMLElement>("[data-managed-composer]") ??
          canvas?.querySelector<HTMLElement>("[data-workspace-canvas-chat] form") ?? null
      }
      const rect = anchor?.getBoundingClientRect()
      const surface = anchor?.closest(".workspace-layout-surface")?.getBoundingClientRect()
      const visible = rect && rect.width && rect.height && rect.top > 0 && rect.top <= window.innerHeight &&
        rect.right > 0 && rect.left < window.innerWidth
      const center = visible ? rect.left + rect.width / 2 : surface ? surface.left + surface.width / 2 : window.innerWidth / 2
      const width = Math.max(0, Math.min(356, window.innerWidth - 24, surface?.width ?? Infinity, visible ? rect.width : Infinity))
      const x = Math.max(12 + width / 2, Math.min(center, window.innerWidth - 12 - width / 2))
      setOffset("--toast-center", x + "px")
      setOffset("--toast-width", width + "px")
      setOffset("--toast-bottom", visible ? (window.innerHeight - rect.top + 12) + "px" : "max(16px, env(safe-area-inset-bottom))")
      frame = requestAnimationFrame(position)
    }
    function sync() {
      if (!frame) position()
    }
    // The idle workspace does no frame-by-frame geometry work.
    const observer = new MutationObserver(sync)
    observer.observe(element, { childList: true, subtree: true })
    sync()
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [workspace])

  return <div ref={host} className={workspace ? styles.host : undefined}><Toaster position={workspace ? "bottom-center" : "top-right"} richColors /></div>
}
