import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from "@xyflow/react"
import { SidebarProvider } from "@/components/ui/sidebar"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "@/features/workspace-ai/components/chat-sidebar"
import { ManagedChatSession } from "@/features/workspace-ai/components/managed-chat-session"
import { ResearchBoardDropProvider } from "@/features/workspace-ai/components/research-board-drop"
import { ParticleWidgetPreview } from "@/features/workspace-particles/components/particle-widget-preview"
import { useParticleSession } from "@/features/workspace-particles/hooks/use-particle-session"
import type { Particle, ParticleGraph, ParticleResult } from "@/features/workspace-particles"
import type { ComponentProps } from "react"
import "@/app/globals.css"
import "@xyflow/react/dist/style.css"

type BudgetNode = Node<{ particle: Particle }, "budget">
const nodeTypes = {
  budget: ({ data }: NodeProps<BudgetNode>) => <article aria-label={data.particle.title} className="w-56 rounded-lg border bg-card p-3">
    <h2 className="mb-2 text-sm font-semibold">{data.particle.title}</h2>
    <ParticleWidgetPreview particle={data.particle} editable={false} onEdit={() => {}} onOpen={() => {}} />
  </article>,
}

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
const unusedTransport = async (): Promise<never> => { throw new Error("Budget placements use their own server action") }

function BudgetTableFixture() {
  const [initial, setInitial] = useState<ParticleGraph | null>(null)
  useEffect(() => { void loadBoard().then(result => { if (result.ok) setInitial(result.value) }) }, [])
  return initial ? <BudgetCanvas initial={initial} /> : null
}

function BudgetCanvas({ initial }: { initial: ParticleGraph }) {
  const [canvas, setCanvas] = useState<HTMLElement | null>(null)
  const { graph, refresh, acceptPlacementGraph } = useParticleSession({
    workspaceId: initial.workspaceId, stored: initial, canEdit: true, load: loadBoard, transport: unusedTransport,
  })
  if (!graph) return null
  const nodes: BudgetNode[] = graph.particles.map(particle => ({
    id: particle.id, type: "budget", position: particle.position, data: { particle },
  }))
  return <SidebarProvider><WorkspaceChatNavigationProvider><ReactFlowProvider>
    <main ref={setCanvas} className="grid w-full grid-cols-[10rem_26rem_minmax(0,1fr)] gap-2 p-2">
      <aside aria-label="App sidebar"><WorkspaceChatSidebarSlot /></aside>
      <ResearchBoardDropProvider enabled canvas={canvas} planForms={{ actorId: graph.workspaceId, owner: true, graph, refresh, acceptPlacementGraph }} placeBudgetTable={place}>
        <ManagedChatSession userId={graph.workspaceId} organizationId={graph.workspaceId} revision={graph.revision} canvasId={null} disabled={false} />
        <section aria-label="Workspace canvas" style={{ height: 760 }}>
          <ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes}
            panOnDrag={false} nodesDraggable={false} nodesConnectable={false} />
        </section>
      </ResearchBoardDropProvider>
    </main>
  </ReactFlowProvider></WorkspaceChatNavigationProvider></SidebarProvider>
}
createRoot(document.getElementById("root")!).render(<BudgetTableFixture />)
