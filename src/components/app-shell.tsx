"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { CanvasNotificationsEnabled } from "@/components/workspace/workspace-canvas-account-actions"
import { WorkspaceManagementProvider } from "@/features/workspace-management/client"
import { WorkspaceSidebarProvider } from "@/components/workspace/workspace-sidebar-slot"

import { RightRailProvider } from "@/components/app-shell/right-rail"

import { AppShellInner } from "./app-shell/app-shell-inner"
import type { AppShellProps } from "./app-shell/types"

export function AppShell(props: AppShellProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const workspaceCanvas = Boolean(props.user?.email) && !props.onboardingLocked &&
    pathname === "/workspace" && searchParams?.get("view") !== "accelerator"
  return (
    <RightRailProvider>
      <WorkspaceManagementProvider>
        <WorkspaceSidebarProvider>
          <CanvasNotificationsEnabled.Provider value={workspaceCanvas}>
            <AppShellInner {...props} workspaceCanvas={workspaceCanvas} />
          </CanvasNotificationsEnabled.Provider>
        </WorkspaceSidebarProvider>
      </WorkspaceManagementProvider>
    </RightRailProvider>
  )
}
