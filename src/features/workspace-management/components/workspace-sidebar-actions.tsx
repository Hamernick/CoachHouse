"use client"

import { useLayoutEffect, useState, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { WorkspaceSidebarLoadingRows } from "@/components/workspace/workspace-page-loading"
import Link from "next/link"
import PlusIcon from "lucide-react/dist/esm/icons/plus"
import { Button } from "@/components/ui/button"
import { CollapsibleContent } from "@/components/ui/collapsible"
import { SidebarMenuAction, SidebarMenuSub, SidebarMenuSubItem, SidebarMenuSubButton } from "@/components/ui/sidebar"
import { useWorkspaceManagement } from "./workspace-management-context"
import { WorkspaceActionsMenu, type WorkspaceMenuAction } from "./workspace-actions-menu"
import { WorkspaceDeleteDialog } from "./workspace-delete-dialog"
import { WorkspaceNameDialog } from "./workspace-name-dialog"
import { DeletedWorkspacesDialog } from "./deleted-workspaces-dialog"
import { WorkspaceAccessDialog } from "./workspace-access-dialog"
import type { WorkspaceSummary } from "../types"

export function WorkspaceSidebarActions({ children }: { children?: ReactNode }) {
  const context = useWorkspaceManagement()
  const pathname = usePathname()
  const [dialog, setDialog] = useState<{ workspace: WorkspaceSummary | null; returnFocus: HTMLElement; kind: WorkspaceMenuAction } | null>(null)
  const scope = context?.scope
  const pending = context?.pending ?? false
  const admission = context?.admission ?? 0
  useLayoutEffect(() => { setDialog(null) }, [admission, pending, scope?.orgId])
  if (pathname !== "/workspace") return null
  if (!scope) return <CollapsibleContent data-workspace-loading-only={pending ? undefined : true} className="group-data-[collapsible=icon]:hidden">
    <WorkspaceSidebarLoadingRows nested label="Loading workspaces…" />
  </CollapsibleContent>
  return <>
    {scope.canEdit ? <SidebarMenuAction disabled={pending} className="top-0 peer-data-[size=default]/menu-button:top-0 right-0 size-11 rounded-md md:size-8 text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground" aria-label="Create workspace" title="Create workspace" onClick={(event) => setDialog({ workspace: null, returnFocus: event.currentTarget, kind: "edit" })}><PlusIcon aria-hidden /></SidebarMenuAction> : null}
    <CollapsibleContent aria-busy={pending} className="overflow-hidden group-data-[collapsible=icon]:hidden data-[state=closed]:animate-[accordion-up_140ms_ease-out] data-[state=open]:animate-[accordion-down_160ms_ease-out] motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none">
    {scope.workspaces.length > 0 ? <SidebarMenuSub className="mr-0">
      {scope.workspaces.map((workspace) => <SidebarMenuSubItem key={workspace.id ?? "main"} className="group/workspace relative">
        <SidebarMenuSubButton asChild isActive={workspace.id === scope.currentId} className="pr-8">
          <Link data-workspace-navigation href={workspace.id ? `/workspace?workspace=${workspace.id}` : "/workspace"} aria-current={workspace.id === scope.currentId ? "page" : undefined}><span>{workspace.name}</span></Link>
        </SidebarMenuSubButton>
        <WorkspaceActionsMenu workspace={workspace} canEdit={scope.canEdit && !pending} onAction={(kind, returnFocus) => {
          if (kind === "access") context?.setAccessRequest({ orgId: scope.orgId, workspace, returnFocus })
          else setDialog({ workspace, returnFocus, kind })
        }} />
      </SidebarMenuSubItem>)}
    </SidebarMenuSub> : <>
      <p className="px-[var(--shell-rail-item-padding,0.5rem)] py-2 text-sm text-muted-foreground">No workspaces</p>
      <SidebarMenuSub><SidebarMenuSubItem><SidebarMenuSubButton asChild><Button variant="ghost" onClick={event => setDialog({ workspace: null, returnFocus: event.currentTarget, kind: "deleted-access" })}>Deleted workspaces</Button></SidebarMenuSubButton></SidebarMenuSubItem></SidebarMenuSub>
    </>}
    {scope.workspaces.length > 0 ? children : null}
    </CollapsibleContent>
    {dialog?.kind === "deleted-access" && <DeletedWorkspacesDialog key={scope.orgId} orgId={scope.orgId} returnFocus={dialog.returnFocus} onClose={() => setDialog(null)} />}
    {dialog?.kind === "permissions" && dialog.workspace ? <WorkspaceAccessDialog key={`${scope.orgId}:${dialog.workspace.id ?? "default"}`} target={{ orgId: scope.orgId, canvasId: dialog.workspace.id }} returnFocus={dialog.returnFocus} onClose={() => setDialog(null)} /> : null}
    {dialog?.kind === "edit" ? <WorkspaceNameDialog key={`${scope.orgId}:${dialog.workspace?.id ?? "create"}`} orgId={scope.orgId} workspace={dialog.workspace} returnFocus={dialog.returnFocus} onClose={() => setDialog(null)} onSaved={(workspaces, id, created) => {
      if (!context?.updateCatalog(scope.orgId, admission, workspaces)) return
      setDialog(null)
      if (created && id) context?.navigate(`/workspace?workspace=${id}`)
    }} /> : null}
    {dialog?.kind === "delete" && dialog.workspace ? <WorkspaceDeleteDialog
      orgId={scope.orgId} workspace={dialog.workspace} returnFocus={dialog.returnFocus}
      onClose={() => setDialog(null)} onDeleted={(workspaces) => {
        if (!context?.updateCatalog(scope.orgId, admission, workspaces)) return
        setDialog(null)
        if (dialog.workspace?.id === scope.currentId) context?.navigate("/workspace")
      }}
    /> : null}
  </>
}
