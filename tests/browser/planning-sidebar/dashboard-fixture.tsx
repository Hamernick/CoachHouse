import { CanvasActionMenuProvider } from "@/components/workspace/canvas-action-menu-registry"
import { WorkspaceDashboardDocumentNode } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-document-node"
import { isDashboardDocument, useDashboardDocumentViewers } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-dashboard-document-viewers"
import { ParticleLibraryDragProvider } from "@/features/workspace-particles/components/particle-library-drag-provider"
import { ParticleLibraryDragSource } from "@/features/workspace-particles/components/particle-library-drag-source"
import { ParticleLibraryTile } from "@/features/workspace-particles/components/particle-library-tile"
import { DocumentFolderButton } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-folder-button"
import { createRoot } from "react-dom/client"
import "@/app/globals.css"
import { useRef, useState } from "react"
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, type ReactFlowInstance, type Node, type NodeProps } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { DashboardContext } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-context"
import { WorkComposerContext, ParticleChatDestination, type WorkObjective, type AddParticleToChat } from "@/components/workspace/work-composer-context"
import { WorkspaceBoardOrganizationCardShell } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-organization-card-shell"
import { WorkspaceGroupOutlines } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-group-outlines"
import { WorkspaceDashboardParticle } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-particle"
import { WorkspaceParticleNavigation } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-particle-navigation"
import { useWorkspaceDashboard } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-dashboard"
import { emptyDashboardLayout, mergeDashboardLayouts } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/../../workspace-dashboard-layout"

import { useWorkspaceGroupInsertion } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-group-insertion"
import { useWorkspaceMagneticDrag } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-magnetic-drag"
import { createWorkspaceGroupArrangementBridge, useWorkspaceGroupArrangement } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-group-arrangement"
import { applyParticleBatch } from "@/features/workspace-particles/lib/graph-operations"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import type { ParticleBatch, ParticleGraph } from "@/features/workspace-particles/types"
import type { ParticleGroupResize } from "@/features/workspace-particles/hooks/use-particle-resize"
import { ParticleActionMenu } from "@/features/workspace-particles/components/particle-action-menu"
import type { ParticleNodeData } from "@/features/workspace-particles/components/particle-node"
import { createParticleHistory, type ParticleHistoryDirection } from "@/features/workspace-particles/lib/particle-history"
import { PARTICLE_SIZE_NAMES, particleFamilyDimensions } from "@/features/workspace-particles/lib/particle-size"
import { withParticleAssignmentBounds } from "@/features/workspace-particles/lib/particle-assignment-geometry"

function FixtureParticle({ data, selected }: NodeProps<Node<ParticleNodeData>>) {
  if (!data.onAction) return <div>Source file particle</div>
  return <div className="group/particle relative h-full w-full rounded-lg border bg-card p-3">
    {data.particle.title}
    <ParticleActionMenu data={data} selected={selected} />
  </div>
}

const nodeTypes = { "workspace-particle": FixtureParticle, dashboardDocument: WorkspaceDashboardDocumentNode, workspaceDashboard: WorkspaceDashboardParticle, workspace: () => <div>Organization</div> }
const teamMembers = [
  { id: "alex", name: "Alex Rivera" },
  { id: "quinn", name: "Quinn Lee", avatar: "/platform-lab/avatar-profile.jpg" },
  { id: "jules", name: "Jules Yin" },
  { id: "ruth", name: "Ruth Fisher" },
  { id: "mei", name: "Mei Chen" },
  { id: "felton", name: "Felton Edward" },
]

const fixtureObjectives = ["Launch", "Board review", "Fall planning", "Annual report"].map<WorkObjective>((title, index) => ({
  type: "objective", title, id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  workspaceId: "00000000-0000-4000-8000-000000000001", status: "backlog", revision: 0, locked: false,
  position: { x: 0, y: 0 }, positionMode: "managed", data: { target: null, current: null, unit: "" },
  createdAt: "2026-11-29T12:00:00Z", updatedAt: "2026-11-29T12:00:00Z",
}))

export function DashboardFixture() {
  const [layout, setLayout] = useState(() => JSON.parse(localStorage.getItem("dashboard-layout") ?? JSON.stringify(emptyDashboardLayout)) as typeof emptyDashboardLayout)
  return <DashboardContext.Provider value={{ layout, update: patch => setLayout(old => { const next = mergeDashboardLayouts(old, patch)!; localStorage.setItem("dashboard-layout", JSON.stringify(next)); return next }) }}>
    <WorkComposerContext value={{ objectives: fixtureObjectives }}>
      <ReactFlowProvider><Canvas /></ReactFlowProvider>
    </WorkComposerContext>
  </DashboardContext.Provider>
}

function Canvas() {
  const [chat, setChat] = useState("")
  const destination = useRef<AddParticleToChat>(value => { if ("groupTitle" in value) setChat(value.widgets.join(", ")); return null })
  const flow = useRef<ReactFlowInstance | null>(null)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)
  const withArrangement = new URLSearchParams(location.search).has("particle-arrangement")
  const [graph, setGraph] = useState<ParticleGraph>(() => {
    const empty = emptyParticleGraph(fixtureObjectives[0].workspaceId)
    if (!withArrangement) return empty
    const stored = localStorage.getItem("dashboard-arrangement-graph")
    if (stored) return JSON.parse(stored) as ParticleGraph
    return { ...empty, particles: fixtureObjectives.slice(0, 3).map((particle, index) => ({
      ...particle, size: "small", position: { x: 140 + 180 * index, y: 300 }, positionMode: "manual",
    })) }
  })
  const groupResize = useRef<ParticleGroupResize | null>(null)
  const [history] = useState(() => createParticleHistory(graph.workspaceId))
  async function commitBatch(batch: ParticleBatch, direction?: ParticleHistoryDirection) {
    history.observe(graph)
    const result = await applyParticleBatch(graph, batch, new Date().toISOString())
    if (!result.ok) throw new Error(result.error)
    history.committed(batch, result.value, direction)
    localStorage.setItem("dashboard-arrangement-graph", JSON.stringify(result.value.graph))
    localStorage.setItem("dashboard-arrangement-batch", JSON.stringify(batch))
    setGraph(result.value.graph)
    return result.value
  }
  const scope = { organizationId: "fixture", userId: "viewer" }
  const viewers = useDashboardDocumentViewers(scope, flow, frame, true, true)
  const dashboard = useWorkspaceDashboard({ enabled: true, editable: true, ready, initialViewport: withArrangement ? undefined : null, scopeKey: "fixture", flow, frame,
    data: { Team: { title: "Team", members: teamMembers, scope }, Objectives: { title: "Objectives", scope },
      Activity: { title: "Activity", events: [{ id: "updated", title: "Board packet updated", timestamp: "2026-11-29T12:00:00Z" }], scope }, Files: { title: "Files", scope, library: viewers.library, onOpen: viewers.open } } })
  const [organization, setOrganization] = useState<Node>(() => ({
    id: "organization-overview", type: "workspace", data: {}, width: 240, height: 130,
    position: { x: -2580, y: 430 },
  }))
  const fromLibrary = location.search.includes("library-organization")
  const [toolPlaced, setToolPlaced] = useState(false)
  const withDrops = location.search.includes("file-drops")
  const boardNodes = location.search.includes("group-organization") || toolPlaced ? [...dashboard.nodes, organization] : dashboard.nodes
  const arrangedNodes: Node<ParticleNodeData>[] = graph.particles.map(particle => {
    const dimensions = withParticleAssignmentBounds(particle, particleFamilyDimensions(particle, particle.size ?? "small"))
    return { id: particle.id, type: "workspace-particle", position: particle.position,
      ...dimensions, style: dimensions, draggable: true,
      data: { particle, editable: true, onOpen: () => {}, onEdit: () => {},
        onAction: async (id, action) => {
          const size = PARTICLE_SIZE_NAMES.find(size => action === `family_${size}`)
          return size ? (groupResize.current?.commit(id, size) ?? false) : false
        },
      },
    }
  })
  const nodes = withDrops ? [...boardNodes, { id: "canvas-file", type: "workspace-particle", width: 120, height: 48, position: {x: -2400, y: 430},
    data: { particle: { type: "activity", data: { widget: { kind: "image", fileId: "fixture" } } } } }] : [...boardNodes, ...arrangedNodes]
  const [arrangement] = useState(createWorkspaceGroupArrangementBridge)
  const { positions: groupPositions } = useWorkspaceGroupArrangement({ bridge: arrangement, frame, enabled: withArrangement, nodes,
    particles: { flow, editable: true, memberships: new Map(), getCurrentGraph: () => graph,
      groupResize, flushGroupPlacement: async () => true, commitBatch,
    },
  })
  const insertion = useWorkspaceGroupInsertion({
    frame, workspaceId: scope.organizationId, canPlace: true, sourceNodes: () => nodes, toolDimensions: () => ({ width: organization.width!, height: organization.height! }),
    arrangement,
    onPlaceWorkspaceTool: (id, visible, position) => { if (id === organization.id && visible && position) { setToolPlaced(true); setOrganization({ ...organization, position }) } },
    particles: { flow, editable: true, ids: new Set(graph.particles.map(particle => particle.id)), move: async () => true },
  })
  const { previewMembers, ...magnetic } = useWorkspaceMagneticDrag({
    flow, frame, nodes: [...nodes, ...viewers.nodes], enabled: true, arrangement, commitInsertion: insertion.commitInsertion, onNodesChange: changes => {
      for (const change of changes) {
        if (change.type === "position" && change.id === organization.id && change.position)
          setOrganization({ ...organization, position: change.position })
      }
      viewers.changes(changes.filter(change => "id" in change && isDashboardDocument(change.id)))
      dashboard.changes(changes.filter(change => !("id" in change) || (!isDashboardDocument(change.id) && change.id !== organization.id)))
    },
    onNodeDragStop: () => {}, onSelectionDragStop: () => {},
  })
  return <div className="workspace-layout-surface relative h-screen w-screen" ref={setFrame}>
    <CanvasActionMenuProvider menus={dashboard.menus} groupActions={dashboard.groupActions}>
        <ParticleLibraryDragProvider canvas={frame} workspaceId={scope.organizationId} onPreview={insertion.previewTool}
      onPlace={(request, position, pointer) => request.kind === "existing" && request.drag.kind === "tool"
        ? insertion.dropTool(request.drag.id, position, pointer) : Promise.resolve(false)}>
    <ParticleChatDestination.Provider value={destination}><ReactFlow<Node> {...magnetic}
      nodes={magnetic.nodes.map(node => ({ ...node, position: insertion.displaced?.get(node.id) ?? groupPositions?.get(node.id) ?? node.position }))} multiSelectionKeyCode={["Shift", "Meta", "Control"]} edges={viewers.edges.map(edge => ({ ...edge, type: "smoothstep" }))} onEdgeContextMenu={viewers.connectionMenu} nodeTypes={nodeTypes}
      onKeyDownCapture={event => { if (event.altKey && event.target instanceof HTMLElement && event.target.dataset.id && insertion.keyboardInsert(event.target.dataset.id, event.key)) { event.preventDefault(); event.stopPropagation() } }}
      onInit={instance => { flow.current = instance; setReady(true) }}
      onNodeContextMenu={(event,node) => dashboard.context(event, node.selected ? flow.current!.getNodes().filter(n => n.selected) : [node])}
      onSelectionContextMenu={dashboard.context}>
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.6} color="rgba(148, 163, 184, 0.64)" />
      <WorkspaceGroupOutlines editable onPreviewMembers={previewMembers} nodes={nodes} select={dashboard.changes} />
    </ReactFlow></ParticleChatDestination.Provider>
    <output hidden aria-label="Group draft">{chat}</output>
    {withArrangement && <button className="absolute right-4 top-4" onClick={() => {
      const batch = history.prepare("undo", graph, crypto.randomUUID())
      if (batch) void commitBatch(batch, "undo")
    }}>Undo group operation</button>}
    <div className="absolute left-2 top-2"><WorkspaceParticleNavigation workspaceName="Board" tools={dashboard.tools} items={[]} viewerId="viewer" allParticles={[]}
      scope="fixture" revision={0} activeId={null} onNavigate={() => false} focusDashboard={dashboard.focus} /></div>
    <div className="absolute bottom-0 left-0">{dashboard.tools.map(tool => <button key={tool.id} onClick={() => tool.onPlace(!tool.visible)}>{tool.visible ? "Remove" : "Restore"} {tool.title}</button>)}</div>
    {withDrops && <ul className="absolute left-3 top-24 w-36"><ParticleLibraryTile title="Tool file" id="record" subtitle="Saved file" preview={<div>Tool file</div>}
      disabled={false} visible={false} drag={{kind:"particle", workspaceId:scope.organizationId, id:"record"}} libraryEntryId="uploaded:fixture" onPlace={() => {}} /></ul>}
    {withDrops && <div className="absolute top-3 right-3"><DocumentFolderButton folderId="73efa1f0-b5ac-44dc-bd91-9fb345734b9a" dragType="test-local-folder" name="Folder drag source" open={() => {}} /></div>}
    {fromLibrary && <ParticleLibraryDragSource className="absolute bottom-12 left-4 h-16 w-56" disabled={false}
      getItem={() => ({ title: "Organization", preview: "Organization", request: { kind: "existing",
        drag: { kind: "tool", id: "organization-overview", workspaceId: scope.organizationId } } })}>Organization library card</ParticleLibraryDragSource>}
    </ParticleLibraryDragProvider>
    </CanvasActionMenuProvider>
    {viewers.menu}

  </div>
}

function OrganizationFixture() {
  const [action, setAction] = useState("")
  const [canEdit, setCanEdit] = useState(true)
  const destination = useRef<AddParticleToChat>(value => {
    if ("groupTitle" in value) setAction(value.widgets.join(", "))
    return null
  })
  return <ParticleChatDestination.Provider value={destination}><div className="m-24 w-80">
    <WorkspaceBoardOrganizationCardShell title="Organization" subtitle="" organizationName="Garden" canvasSelected={true}
      size="md" presentationMode={false} fullHref="/workspace" canEdit={canEdit} editorHref="/workspace?edit=company"
      onEditorOpen={() => setAction("edit")} onToggleCanvasFullscreen={() => setAction("fullscreen")}
      menuActions={[{ kind: "callback", id: "remove", label: "Remove from canvas", onSelect: () => setAction("remove") }]}>
      Garden
    </WorkspaceBoardOrganizationCardShell>
    <button onClick={() => setCanEdit(false)}>View as reader</button><output>{action}</output>
  </div></ParticleChatDestination.Provider>
}

createRoot(document.getElementById("root")!).render(location.search.includes("organization-card") ? <OrganizationFixture /> : <DashboardFixture />)
