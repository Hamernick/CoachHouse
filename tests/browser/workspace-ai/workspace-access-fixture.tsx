import { WorkspaceTeamSidebarProvider } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-team-sidebar"
import { WorkspaceBoardTeamAccessHeaderAction } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-team-access-header-action"
import { WorkspaceCanvasAccountFrame } from "@/components/workspace/workspace-canvas-account-actions"
import { Collapsible } from "@/components/ui/collapsible"
import { WorkspaceManagementProvider, WorkspaceManagementBridge } from "@/features/workspace-management/components/workspace-management-context"
import { WorkspaceSidebarActions } from "@/features/workspace-management/components/workspace-sidebar-actions"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { WorkspaceAccessDialog } from "@/features/workspace-management/components/workspace-access-dialog"
import { DeletedWorkspacesDialog } from "@/features/workspace-management/components/deleted-workspaces-dialog"
import { WorkspaceActionsMenu } from "@/features/workspace-management/components/workspace-actions-menu"
import { SidebarProvider } from "@/components/ui/sidebar"
import { NavMainWorkspaceItem } from "@/components/nav-main/workspace-group"
import { WorkspaceCanvasAccessBoundary } from "@/features/workspace-management/components/workspace-canvas-access-boundary"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "@/features/workspace-ai/components/chat-sidebar"
import { WorkspaceChatKit } from "@/features/workspace-ai/components/workspace-chatkit"
export function WorkspaceAccessFixture() {
 const [trigger,setTrigger]=useState<HTMLButtonElement|null>(null)
 const [deleted,setDeleted]=useState<HTMLButtonElement|null>(null)
 const orgId=new URLSearchParams(location.search).get("orgId")??"99500000-0000-4000-8000-000000000001"
 if(new URLSearchParams(location.search).has("team-sidebar")) return <WorkspaceManagementProvider>
   <WorkspaceManagementBridge orgId={orgId} currentId={null} canEdit workspaces={mainCatalog} />
   <ul><li><Collapsible defaultOpen><WorkspaceSidebarActions /></Collapsible></li></ul>
   <div className="flex h-[85dvh]"><WorkspaceCanvasAccountFrame><WorkspaceTeamSidebarProvider>
     <WorkspaceBoardTeamAccessHeaderAction organizationId={primaryViewer} canInvite members={[]} invites={[]} currentUser={{ id: primaryViewer, name: "Workspace owner", avatarUrl: null }} onInvitesChange={() => {}} />
   </WorkspaceTeamSidebarProvider></WorkspaceCanvasAccountFrame></div>
 </WorkspaceManagementProvider>
 if(new URLSearchParams(location.search).has("sidebar-stability"))return <SidebarStabilityFixture/>
 if(new URLSearchParams(location.search).has("empty-workspaces"))return <WorkspaceManagementProvider><WorkspaceManagementBridge orgId={orgId} currentId={null} canEdit={false} workspaces={empty}/><ul><li><Collapsible defaultOpen><WorkspaceSidebarActions/></Collapsible></li></ul></WorkspaceManagementProvider>
 return <main>{deleted&&<DeletedWorkspacesDialog orgId={orgId} returnFocus={deleted} onClose={()=>setDeleted(null)}/>}<ul><li className="group/workspace relative h-12"><WorkspaceActionsMenu workspace={{id:null,name:"Finance"}} canEdit={false} onAction={(kind,element)=>{if(kind==="permissions")setTrigger(element);if(kind==="deleted-access")setDeleted(element)}} /></li></ul><Button onClick={event=>setTrigger(event.currentTarget)}>Access</Button>{trigger&&<WorkspaceAccessDialog
 target={{orgId,canvasId:null}} returnFocus={trigger} onClose={()=>setTrigger(null)}/>}</main>
}

const empty: []=[]

const primaryOrg = "99500000-0000-4000-8000-000000000001"
const secondaryOrg = "99500000-0000-4000-8000-000000000002"
const primaryViewer = "99500000-0000-4000-8000-000000000003"
const secondaryViewer = "99500000-0000-4000-8000-000000000004"
const planningCanvas = "99500000-0000-4000-8000-000000000005"
const mainCatalog = [{ id: null, name: "Main workspace" }, { id: planningCanvas, name: "Planning" }]
const otherCatalog = [{ id: null, name: "Other organization workspace" }]
function SidebarStabilityFixture() {
 const [canvasId, setCanvasId] = useState<string | null>(null)
 const [orgId, setOrgId] = useState(primaryOrg)
 const [viewerId, setViewerId] = useState(primaryViewer)
 useEffect(() => {
  const change = () => setCanvasId(planningCanvas)
  window.addEventListener("fixture:workspace-source-changed", change)
  return () => window.removeEventListener("fixture:workspace-source-changed", change)
 }, [])
 return <SidebarProvider><WorkspaceManagementProvider><WorkspaceChatNavigationProvider>
  <aside aria-label="Stable app sidebar"><ul><NavMainWorkspaceItem item={{ title: "Workspace", href: "/workspace" }} isActive namedWorkspaceSelected={Boolean(canvasId)} showControls onPrefetch={() => undefined}/></ul><WorkspaceChatSidebarSlot/></aside>
  <main><Button onClick={() => setCanvasId(current => current ? null : planningCanvas)}>Switch fixture workspace</Button>
   <Button onClick={() => { setOrgId(secondaryOrg); setCanvasId(null) }}>Switch fixture organization</Button>
   <Button onClick={() => setViewerId(secondaryViewer)}>Switch fixture account</Button>
   <WorkspaceCanvasAccessBoundary orgId={orgId} canvasId={canvasId} viewerId={viewerId} role="owner" canEdit>
    <WorkspaceManagementBridge orgId={orgId} currentId={canvasId} canEdit workspaces={orgId === primaryOrg ? mainCatalog : otherCatalog}/>
    <WorkspaceChatKit key={`${orgId}:${canvasId}:${viewerId}`} userId={viewerId} organizationId={orgId} canvasId={canvasId} revision={1} disabled={false}/>
    <p>Admitted fixture canvas</p>
   </WorkspaceCanvasAccessBoundary>
  </main>
 </WorkspaceChatNavigationProvider></WorkspaceManagementProvider></SidebarProvider>
}
