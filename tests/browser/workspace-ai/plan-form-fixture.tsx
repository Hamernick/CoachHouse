import { createRoot } from "react-dom/client"
import { useCallback, useEffect, useState } from "react"
import { ReactFlowProvider, ReactFlow, type Node, type NodeProps } from "@xyflow/react"
import type { Particle, ParticleGraph } from "../../../src/features/workspace-particles"
import { ResearchBoardDropProvider } from "../../../src/features/workspace-ai/components/research-board-drop"
import { ParticleFormPreview } from "../../../src/features/workspace-particles/components/particle-form-preview"
import { ManagedChatSession } from "../../../src/features/workspace-ai/components/managed-chat-session"
import { ParticlePlanBranch } from "../../../src/features/workspace-objectives/components/particle-plan-branch"
import type { ComponentProps } from "react"
import "../../../src/app/globals.css"
import "@xyflow/react/dist/style.css"

type FormNode = Node<{ particle: Particle }, "form">
const nodeTypes = {
  form: ({ data: { particle } }: NodeProps<FormNode>) => {
    if (particle.type !== "activity" || particle.data.widget?.kind !== "form") return null
    return <article aria-label={particle.title} className="w-56 bg-card">
      <h2>{particle.title}</h2>
      <ParticleFormPreview definition={particle.data.widget.definition} />
    </article>
  },
}
const placeManagedForm: NonNullable<ComponentProps<typeof ResearchBoardDropProvider>["placeManagedForm"]> = async input => {
  const response = await fetch("/fixture/plan-form/place", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) })
  if (!response.ok) throw new Error("Placement receipt interrupted")
  return response.json()
}

function Fixture() {
  const [graph,setGraph] = useState<ParticleGraph | null>(null)
  const [focus,setFocus] = useState<string | null>(null)
  const [canvas,setCanvas] = useState<HTMLElement | null>(null)
  const refresh = useCallback(async () => {
    const response = await fetch("/fixture/plan-form/board")
    if (!response.ok) return false
    setGraph(await response.json()); return true
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  const objective = graph?.particles.find(p => p.type === "objective")
  const plan = objective?.type === "objective" && objective.data.planning?.plans[0]
  if (!graph) return null
  const nodes: FormNode[] = graph.particles.filter(particle => particle.type === "activity" && particle.data.widget?.kind === "form").map(particle => ({
    id: particle.id, type: "form", position: particle.position, data: { particle },
  }))
  const controls = { graph, canEdit: false, pending: false, error: null, selectedId: focus, canvasSelectedId: focus,
    getCurrentGraph: () => graph, focusCanvas: (id: string) => { setFocus(id); return true } } as unknown as ComponentProps<typeof ParticlePlanBranch>["controls"]
  return <ReactFlowProvider><main ref={setCanvas} className="p-2">
    <ResearchBoardDropProvider enabled canvas={canvas} placeManagedForm={placeManagedForm} planForms={{ actorId: graph.workspaceId, owner: true, graph, refresh }}>
      <ManagedChatSession userId={graph.workspaceId} organizationId={graph.workspaceId} canvasId={null} revision={graph.revision} disabled={false} />
      <section aria-label="Workspace canvas" style={{ height: 240 }}><ReactFlow nodes={nodes} nodeTypes={nodeTypes} edges={[]} /></section>
      {objective && plan && <ParticlePlanBranch objective={objective} plan={plan} actions={{owner:false} as ComponentProps<typeof ParticlePlanBranch>["actions"]} controls={controls} userId={graph.workspaceId}/>}
      <output aria-label="Focused step">{graph.particles.find(item => item.id === focus)?.title}</output>
    </ResearchBoardDropProvider>
  </main></ReactFlowProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
