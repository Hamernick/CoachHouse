"use client"

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { useWorkspaceNavigation } from "../hooks/use-workspace-navigation"
import { WorkspaceNavigationDialog } from "./workspace-navigation-dialog"
import type { WorkspaceManagementScope, WorkspaceSummary } from "../types"
type AccessRequest = { orgId: string; workspace: WorkspaceSummary; returnFocus: HTMLElement }
const Context = createContext<{
  navigate: (href: string) => void
  accessRequest: AccessRequest | null
  setAccessRequest: (request: AccessRequest | null) => void
  scope: WorkspaceManagementScope | null
  pending: boolean
  beginScope: (orgId: string, currentId: string | null, viewerId: string) => void
  setScope: (scope: WorkspaceManagementScope | null) => void
} | null>(null)
export function WorkspaceManagementProvider({ children }: { children: ReactNode }) {
  const [accessRequest, setAccessRequest] = useState<AccessRequest | null>(null)
  const [scope, setScopeState] = useState<WorkspaceManagementScope | null>(null)
  const [pending, setPending] = useState(false)
  const viewer = useRef<string | null>(null)
  const setScope = useCallback((next: WorkspaceManagementScope | null) => {
    setScopeState(next)
    setPending(false)
  }, [])
  const beginScope = useCallback((orgId: string, currentId: string | null, viewerId: string) => {
    const sameViewer = viewer.current === viewerId
    viewer.current = viewerId
    // Retain only this actor's admitted catalog while a sibling canvas is
    // checked. Editing stays disabled until fresh admission completes.
    setScopeState(current => sameViewer && current?.orgId === orgId ? { ...current, currentId } : null)
    setPending(true)
  }, [])
  const pathname = usePathname()
  const navigation = useWorkspaceNavigation()
  const navigate = navigation.navigate
  // Keep the catalog while the canvas remounts or suspends; clear it on exit.
  useEffect(() => {
    if (pathname !== "/workspace") { viewer.current = null; setScope(null); setAccessRequest(null) }
  }, [pathname, setScope])
  const value = useMemo(() => ({ scope, pending, beginScope, setScope, accessRequest, setAccessRequest, navigate }), [scope, pending, beginScope, setScope, accessRequest, navigate])
  return <Context.Provider value={value}>{children}<WorkspaceNavigationDialog navigation={navigation} /></Context.Provider>
}
export function useWorkspaceManagement() { return useContext(Context) }
export function WorkspaceManagementBridge(scope: WorkspaceManagementScope) {
  const context = useWorkspaceManagement()
  const setScope = context?.setScope
  const { orgId, currentId, canEdit, workspaces } = scope
  useLayoutEffect(() => {
    setScope?.({ orgId, currentId, canEdit, workspaces })
  }, [setScope, orgId, currentId, canEdit, workspaces])
  return null
}
