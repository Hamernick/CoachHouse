"use client"

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"

type CanvasActionMenu = {
  content: ReactNode
  onOpen?: () => void
}

export function createCanvasActionMenuRegistry() {
  const menus = new Map<string, { menu: CanvasActionMenu }>()
  const listeners = new Map<string, Set<() => void>>()
  const notify = (id: string) => listeners.get(id)?.forEach(listener => listener())

  return {
    get: (id: string) => menus.get(id)?.menu,
    register(id: string, menu: CanvasActionMenu) {
      const registration = { menu }
      menus.set(id, registration)
      notify(id)
      return {
        update(next: CanvasActionMenu) {
          if (menus.get(id) !== registration || registration.menu === next) return
          registration.menu = next
          notify(id)
        },
        release() {
          if (menus.get(id) !== registration) return
          menus.delete(id)
          notify(id)
        },
      }
    },
    subscribe(id: string, listener: () => void) {
      const group = listeners.get(id) ?? new Set<() => void>()
      group.add(listener)
      listeners.set(id, group)
      return () => {
        group.delete(listener)
        if (!group.size) listeners.delete(id)
      }
    },
  }
}

export const CanvasActionMenus = createContext<ReturnType<typeof createCanvasActionMenuRegistry> | null>(null)

export function CanvasActionMenuProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(createCanvasActionMenuRegistry)
  return <CanvasActionMenus.Provider value={registry}>{children}</CanvasActionMenus.Provider>
}

export function useRegisterCanvasActionMenu(id: string | null, menu: CanvasActionMenu | null) {
  const menus = useContext(CanvasActionMenus)
  const registration = useRef<ReturnType<NonNullable<typeof menus>["register"]> | null>(null)
  const enabled = menu !== null

  // Keep the placement registered while its available actions change.
  useLayoutEffect(() => {
    if (!id || !menus || !enabled) return
    return () => {
      registration.current?.release()
      registration.current = null
    }
  }, [id, menus, enabled])

  useLayoutEffect(() => {
    if (!id || !menus || !menu) return
    if (registration.current) registration.current.update(menu)
    else registration.current = menus.register(id, menu)
  }, [id, menus, menu])
}
