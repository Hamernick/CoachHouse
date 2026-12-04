import { createPortal } from "react-dom"
import { useContext, useRef, useState, type ComponentProps } from "react"
import { ReactFlow, useNodesState, type Node, type ReactFlowInstance } from "@xyflow/react"
import { Tabs } from "@/components/ui/tabs"
import { NotificationsBellButton } from "@/components/notifications/notifications-bell-button"
import { ParticleComposer } from "@/features/workspace-particles/components/particle-composer"
import { WorkspaceCanvasTopRail, WorkspaceCanvasTopTabs, WorkspaceChatPanelsProvider } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-top-tabs"
import { WorkspaceCanvasOrganizationButton } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-organization-button"
import { WorkspaceParticleNavigation } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-particle-navigation"
import { WorkspaceCanvasSurfaceV2ViewportControls } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-viewport-controls-panel"
import { PlanningSidebarSurface, PlanningFeedSection } from "@/features/workspace-objectives/components/planning-sidebar-surface"
import { WorkspacePlanningSidebar } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-planning-sidebar"
import { WorkspaceDockHost } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dock-host"
import { WorkspaceContentWindow } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-content-window"
import dock from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dock.module.css"
import { useParticleSelection } from "@/features/workspace-particles/hooks/use-particle-selection"
import type { ParticleNodeData } from "@/features/workspace-particles/components/particle-node"
import { graph, particle } from "../../acceptance/fixtures/particle-fixtures"

import { AppShellHeader } from "@/components/app-shell/components/app-shell-header"
import { SidebarProvider } from "@/components/ui/sidebar"
import { WorkspaceCanvasAccountFrame, RegisterCanvasMenuHost, CanvasTeamAccessHost } from "@/components/workspace/workspace-canvas-account-actions"
import { WorkspaceCanvasChat, WorkspaceCanvasChatContext } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-chat"
import { WorkspaceCanvasSurfaceV2MobileShortcutOverlay } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-mobile-shortcut-overlay"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { WorkspaceTeamSidebar, WorkspaceTeamSidebarProvider, useWorkspaceTeamSidebar } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-team-sidebar"
import { ManagedChatConversationFrame } from "@/features/workspace-ai/components/managed-chat-conversation-frame"
import { ChatComposerPlaceholder } from "@/components/workspace/workspace-chat-loading"

export function OverlayFixture() {
  const [phone, setPhone] = useState(false)
  const [morph, setMorph] = useState(false)
  const [showRail, setShowRail] = useState(false)
  const [tab, setTab] = useState<ComponentProps<typeof WorkspaceCanvasTopTabs>["tab"]>("people")
  const changeTab = (value: string) => {
    if (value === "people" || value === "documents" || value === "tools" || value === "accelerator" || value === "organization") setTab(value)
  }
  const tabsListRef = useRef<HTMLDivElement>(null)
  const organizationEditorData = { initialProfile: { name: "Example organization", logoUrl: null } } as ComponentProps<typeof WorkspaceCanvasOrganizationButton>["organizationEditorData"]
  if (phone) return <PhoneFixture />
  if (morph) return <OrganizationMorphFixture />
  if (showRail) return <TopRailFixture />
  return <main style={{ height: "100dvh", position: "relative", padding: 16, color: "var(--foreground)", background: "radial-gradient(circle at 25% 45%, #9ac7ca 0, transparent 40%), radial-gradient(circle at 80% 50%, #dbb09c 0, transparent 40%), var(--background)" }}>
    <button onClick={() => document.documentElement.classList.toggle("dark")}>Toggle theme</button>
    <button onClick={() => setMorph(true)}>Show organization morph</button>
    <button onClick={() => setPhone(true)}>Show phone controls</button>
    <button onClick={() => setShowRail(true)}>Show top rail</button>
    <div style={{ position: "relative", height: 70, marginTop: 12 }}>
      <WorkspaceCanvasOrganizationButton organizationEditorData={organizationEditorData} tab={tab} drawerCollapsed bodyOverride={null} handleTabChange={changeTab} />
      <WorkspaceCanvasSurfaceV2ViewportControls onZoomIn={() => {}} onZoomOut={() => {}} />
    </div>
    <Tabs value="objectives" style={{ width: 380, height: 420 }}>
      <PlanningSidebarSurface><PlanningFeedSection label="Objectives" count={3} open onOpenChange={() => {}}>
        <div style={{ padding: 20 }}>Planning surface</div>
      </PlanningFeedSection></PlanningSidebarSurface>
    </Tabs>
    <div className={`canvas-glass ${dock.contentWindow}`} style={{ left: 430, top: 100, right: 16, height: 280, padding: 20 }}>Content window</div>
    <Tabs value={tab} style={{ position: "absolute", bottom: 70, left: 0, right: 0, height: 80 }}>
      <WorkspaceCanvasTopTabs tab={tab} drawerCollapsed handleTabOpen={() => {}} handleTabChange={changeTab} tabsListRef={tabsListRef} />
    </Tabs>
    <div style={{ position: "absolute", bottom: 12, left: 200, right: 200 }}>
      <ParticleComposer disabled={false} pending={false} error={null} saved={false} onCreate={async () => true} onRetry={() => {}} />
    </div>
  </main>
}

const navigationGraph = graph([
  { ...particle(1), id: "rail-drag", title: "Workshop notes", position: { x: 40, y: 140 } },
  { ...particle(2, "metric"), title: "Volunteer hours", position: { x: 1800, y: 900 } },
])
const noop = () => {}

function PhoneFixture() {
  const [host, setHost] = useState<HTMLSpanElement | null>(null)
  const [panel, setPanel] = useState<ComponentProps<typeof WorkspaceChatPanelsProvider>["activePanel"]>(null)
  return <SidebarProvider><RegisterCanvasMenuHost.Provider value={setHost}>
    <AppShellHeader workspaceCanvas canvasMenuHost={host} hasUser onboardingLocked={false} rightOpen={false} onRightOpenChange={noop} />
    <WorkspaceCanvasAccountFrame><WorkspaceTeamSidebarProvider>
      <WorkspaceChatPanelsProvider activePanel={panel} toggle={name => setPanel(current => current === name ? null : name)} taskLibraryScope={{ organizationId: "org", userId: "user" }} taskScope="phone">
        <TopRailFixture phone />
      </WorkspaceChatPanelsProvider>
    </WorkspaceTeamSidebarProvider></WorkspaceCanvasAccountFrame>
  </RegisterCanvasMenuHost.Provider></SidebarProvider>
}

function TopRailFixture({ phone = false }: { phone?: boolean }) {
  const account = useContext(CanvasTeamAccessHost)
  const team = useWorkspaceTeamSidebar()
  const teamTrigger = useRef<HTMLButtonElement>(null)
  const panels = useContext(WorkspaceChatPanels)
  const [tab, setTab] = useState("people")
  const [sample, setSample] = useState(navigationGraph)
  const [zoom, setZoom] = useState(0)
  const tabs = useRef<HTMLDivElement>(null)
  const flow = useRef<ReactFlowInstance | null>(null)
  const dirty = useRef(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<ParticleNodeData>>(navigationGraph.particles.map(item => ({
    id: item.id,
    position: item.position,
    width: 180,
    height: 54,
    data: { particle: item, label: item.title, editable: false, onOpen: noop, onEdit: noop },
  })))
  const navigation = useParticleSelection({ graph: sample, selectedId, selectParticle: setSelectedId, setNodes, dirty, flow })
  const organizationEditorData = { initialProfile: { name: "Example organization with a long name", logoUrl: null } } as ComponentProps<typeof WorkspaceCanvasOrganizationButton>["organizationEditorData"]
  return <div className={phone ? "contents" : "[container:workspace-account-frame/inline-size]"}>
    <main className="workspace-layout-surface relative h-dvh [container:workspace-canvas/inline-size]">
    <button hidden={phone} className="absolute bottom-2 right-2 z-30" onClick={() => setSample(current => {
      const revision = current.revision + 1
      return { ...current, revision, particles: [
        { ...current.particles[0], revision, responsibility: { version: 1, ownerId: revision === 1 ? "viewer" : null, contributorIds: revision === 1 ? [] : ["viewer"] } }, { ...current.particles[1], revision },
        { ...particle(3), title: "New table", revision },
      ] }
    })}>Publish particle changes</button>
    {phone ? account && createPortal(<>
      <NotificationsBellButton unreadCount={0} /><button ref={teamTrigger} aria-label="Team" onClick={() => team?.select(team.section ? null : "team")}>Team</button>
    </>, account) : <div className="absolute top-2 right-2 z-30" data-workspace-canvas-account-actions>
      <NotificationsBellButton unreadCount={0} className="canvas-glass canvas-planning-material size-9 rounded-full border [@media(pointer:coarse)]:size-11" />
    </div>}
    {phone && <WorkspaceTeamSidebar id="fixture-team" trigger={teamTrigger} accessView={null} settingsButton={null}>Team members</WorkspaceTeamSidebar>}
    <div className="contents" data-workspace-canvas-utilities>
      {phone && <WorkspaceCanvasSurfaceV2MobileShortcutOverlay items={[]} />}
      <WorkspaceCanvasSurfaceV2ViewportControls onZoomIn={() => setZoom(value => value + 1)} onZoomOut={() => setZoom(value => value - 1)} />
    </div>
    <div className="absolute inset-0" data-workspace-canvas-flow-frame>
      <ReactFlow<Node> className="workspace-flow" nodes={nodes} defaultViewport={{ x: 0, y: 0, zoom: 0.8 }}
        onNodesChange={changes => onNodesChange(changes.filter(change => change.type !== "add" && change.type !== "replace"))}
        onInit={instance => { flow.current = instance }} />
    </div>
    <div className={dock.dockHost} data-workspace-canvas-overlay-drawer>
      <Tabs className="contents" value={tab} onValueChange={setTab} activationMode="manual">
        <WorkspaceCanvasTopRail
          organization={<WorkspaceCanvasOrganizationButton organizationEditorData={organizationEditorData}
            tab="organization" drawerCollapsed bodyOverride={null} handleTabChange={setTab} inTopRail
            particleNavigation={<WorkspaceParticleNavigation workspaceName="Volunteer Programs and Community Outreach Planning" items={sample.particles} viewerId="viewer" allParticles={sample.particles} scope="fixture" revision={sample.revision}
              onFocusOrganization={() => { setTab("organization"); return true }}
              activeId={nodes.find(node => node.selected)?.id ?? null} onNavigate={navigation.focusCanvas} />} />}
        >
          <WorkspaceCanvasTopTabs tab="people" drawerCollapsed handleTabOpen={setTab} handleTabChange={setTab} tabsListRef={tabs} />
        </WorkspaceCanvasTopRail>
      </Tabs>
      {phone && <WorkspaceCanvasChatContext.Provider value><WorkspaceCanvasChat docked><ManagedChatConversationFrame>{null}</ManagedChatConversationFrame>
        <ChatComposerPlaceholder contextBar panels={panels} />
      </WorkspaceCanvasChat></WorkspaceCanvasChatContext.Provider>}
      <output className="pointer-events-none absolute top-24" data-testid="rail-actions">{tab} · {zoom}</output>
    </div>
    </main>
  </div>
}

function OrganizationMorphFixture() {
  const [collapsed, setCollapsed] = useState(true)
  const [open, setOpen] = useState(false)
  const [opportunities, setOpportunities] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { setCollapsed(true); setMaximized(false); requestAnimationFrame(() => trigger.current?.focus()) }
  const organizationEditorData = { initialProfile: { name: "Example organization", logoUrl: null } } as ComponentProps<typeof WorkspaceCanvasOrganizationButton>["organizationEditorData"]
  return <main className="workspace-layout-surface" style={{ height: "100dvh", position: "relative" }}>
    <div ref={setCanvas} className="absolute inset-0 z-0" />
    <WorkspaceDockHost floating container={canvas} onMinimize={close} request={null}
      legacyRootProps={{}} legacyContentProps={{}} legacyTrigger={null}>
      <WorkspacePlanningSidebar hidden={!collapsed} header={<WorkspaceCanvasOrganizationButton embedded organizationEditorData={organizationEditorData} triggerRef={trigger} tab="organization" drawerCollapsed={collapsed} bodyOverride={null} handleTabChange={() => setCollapsed(false)} />}>
        <PlanningFeedSection label="Objectives" count={3} open={open} onOpenChange={value => {setOpen(value);if(value)setOpportunities(false)}}>
          <input aria-label="Objective draft" className="min-w-0 w-full" />
        </PlanningFeedSection>
        <PlanningFeedSection label="Opportunities" count={2} open={opportunities} onOpenChange={value => {setOpportunities(value);if(value)setOpen(false)}}>
          <input aria-label="Opportunity draft" className="min-w-0 w-full" />
        </PlanningFeedSection>
      </WorkspacePlanningSidebar>
      <div data-testid="overlapping-chat" className={dock.composerShell} style={{ bottom: "auto", top: 8, left: 8, right: "auto", margin: 0, width: 288 }}>
        <ParticleComposer disabled={false} pending={false} error={null} saved={false} onCreate={async () => true} onRetry={() => {}} />
      </div>
      <WorkspaceContentWindow backToPlanning collapsed={collapsed} title="Organization" organizationTriggerRef={trigger} windowState={{
        geometry: { width: maximized ? 900 : Math.min(440, innerWidth - 16), height: maximized ? 1000 : 650 }, presentation: "sidebar", maximized,
        onClose: close, onMinimize: close, onToggleMaximize: () => setMaximized(value => !value),
      }}><input aria-label="Organization draft" className="m-3" /></WorkspaceContentWindow>
    </WorkspaceDockHost>
  </main>
}
