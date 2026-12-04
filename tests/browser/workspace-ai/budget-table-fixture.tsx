import { useRef, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from "@xyflow/react"
import { WorkspaceSurfaceContext } from "@/components/workspace/workspace-surface-context"
import { SidebarProvider } from "@/components/ui/sidebar"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "@/features/workspace-ai/components/chat-sidebar"
import { ManagedChatSession } from "@/features/workspace-ai/components/managed-chat-session"
import { ResearchBoardDropProvider } from "@/features/workspace-ai/components/research-board-drop"
import { ParticleChatDestination, WorkComposerContext, type AddParticleToChat } from "@/components/workspace/work-composer-context"
import { ParticleNode } from "@/features/workspace-particles/components/particle-node"
import { ParticleCard } from "@/features/workspace-particles/components/particle-card"
import { particlePlacementBounds } from "@/features/workspace-particles/lib/particle-creation-placement"
import { particleCardOperation } from "@/features/workspace-particles/lib/particle-card-actions"
import { useParticleSession, type ParticleTransport } from "@/features/workspace-particles/hooks/use-particle-session"
import type { Particle, ParticleGraph, ParticleResult } from "@/features/workspace-particles"
import type { ComponentProps } from "react"
import "@/app/globals.css"
import "@xyflow/react/dist/style.css"

import { WorkspaceGroupOutlines } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-group-outlines"
import { DashboardContext } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-context"

type BudgetNode = Node<{ particle: Particle; remove: () => Promise<boolean> }, "budget" | "workspace-particle">
const fixtureResize = { begin: () => true, preview: () => null, finish: async () => {} }
function CornerCard(props: NodeProps<BudgetNode>) {
  const [opened, setOpened] = useState("")
  const { width, height } = particlePlacementBounds(props.data.particle)
  return <div style={{ width, height }}><ParticleNode {...props} data={{ particle: props.data.particle,
    editable: true, onAction: async (_id, action) => { setOpened(action); return action === "remove" ? props.data.remove() : true }, onEdit() {}, onOpen(id, options) { setOpened(`${id}:${options?.view ?? "edit"}`) }, resize: fixtureResize }} />
    <output className="sr-only" aria-label="Opened particle">{opened}</output></div>
}
const nodeTypes = {
  budget: ({ data }: NodeProps<BudgetNode>) => <div data-particle-size={data.particle.size ?? "medium"} className="h-60 w-56">
    <ParticleCard controls={false} data={{ particle: data.particle, editable: false, onEdit() {}, onOpen() {} }} />
  </div>,
}

const cornerTypes = { "workspace-particle": CornerCard }

type Place = NonNullable<ComponentProps<typeof ResearchBoardDropProvider>["placeBudgetTable"]>
const place: Place = async input => {
  const response = await fetch("/__fixture/budget-table/place", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw new Error("Placement fixture response lost")
  return response.json()
}

async function loadBoard(): Promise<ParticleResult<ParticleGraph>> {
  const response = await fetch("/__fixture/budget-table/board")
  if (!response.ok) return { ok: false, code: "unavailable", error: "Fixture board unavailable" }
  return { ok: true, value: await response.json() }
}
const saveParticle: ParticleTransport = async batch => {
  const response = await fetch("/__fixture/budget-table/commit", { method: "POST", body: JSON.stringify(batch) })
  return response.json()
}

function BudgetTableFixture() {
  const [initial, setInitial] = useState<ParticleGraph | null>(null)
  useEffect(() => { void loadBoard().then(result => { if (result.ok) setInitial(result.value) }) }, [])
  return initial ? <BudgetCanvas initial={initial} /> : null
}

function BudgetCanvas({ initial }: { initial: ParticleGraph }) {
  const destination = useRef<AddParticleToChat | null>(null)
  const [surface, setSurface] = useState<HTMLElement | null>(null)
  const [canvas, setCanvas] = useState<HTMLElement | null>(null)
  const { graph, refresh, acceptPlacementGraph, commit, pending, canEditParticles, error } = useParticleSession({
    workspaceId: initial.workspaceId, stored: initial, canEdit: true, load: loadBoard, transport: saveParticle,
  })
  if (!graph) return null
  const nodes: BudgetNode[] = graph.particles.filter(particle => !particle.canvasHidden).map(particle => ({
    id: particle.id, type: location.search.includes("corner-actions") ? "workspace-particle" : "budget", position: particle.position, data: { particle, remove: async () => {
      const op = particleCardOperation(particle, "remove", crypto.randomUUID, new Date().toISOString())
      return Boolean(op && await commit([op], { optimistic: true }))
    } },
  }))
  return <SidebarProvider><WorkspaceChatNavigationProvider><ReactFlowProvider>
    <ParticleChatDestination.Provider value={destination}><main ref={setCanvas} className="grid w-full grid-cols-[10rem_26rem_minmax(0,1fr)] gap-2 p-2">
      <aside aria-label="App sidebar"><WorkspaceChatSidebarSlot /></aside>
      <WorkspaceSurfaceContext.Provider value={surface}>
      <ResearchBoardDropProvider enabled canvas={canvas} planForms={{ actorId: graph.workspaceId, owner: true, graph, refresh, acceptPlacementGraph }} placeBudgetTable={place}>
        <WorkComposerContext value={location.search.includes("context-pickers") ? { particles: graph.particles } : null}>
          <ManagedChatSession userId={graph.workspaceId} organizationId={graph.workspaceId} revision={graph.revision} canvasId={null} disabled={!canEditParticles || Boolean(error)} canvasBusy={pending} />
        </WorkComposerContext>
        <section ref={setSurface} aria-label="Workspace canvas" className="relative min-w-0" style={{ height: 760 }}>
          <ReactFlow nodes={nodes} edges={[]} nodeTypes={location.search.includes("corner-actions") ? cornerTypes : nodeTypes}
            panOnDrag={false} nodesDraggable={false} nodesConnectable={false}>
            {location.search.includes("corner-actions") && <DashboardContext.Provider value={{
              layout: { positions: [], memberships: nodes.map(node => ({ id: node.id, group: { id: "fixture", title: "Planning" }, at: 1 })) },
              update() {},
            }}><WorkspaceGroupOutlines nodes={nodes} select={() => {}} editable={location.search.includes("resize-zoom")} /></DashboardContext.Provider>}
          </ReactFlow>
        </section>
      </ResearchBoardDropProvider>
      </WorkspaceSurfaceContext.Provider>
    </main></ParticleChatDestination.Provider>
  </ReactFlowProvider></WorkspaceChatNavigationProvider></SidebarProvider>
}
createRoot(document.getElementById("root")!).render(<BudgetTableFixture />)
