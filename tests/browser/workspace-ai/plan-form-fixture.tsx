import { createRoot } from "react-dom/client"
import { useCallback, useEffect, useState } from "react"
import { ReactFlowProvider, ReactFlow } from "@xyflow/react"
import type { ParticleGraph } from "../../../src/features/workspace-particles"
import { ResearchBoardDropProvider } from "../../../src/features/workspace-ai/components/research-board-drop"
import { ManagedChatSession } from "../../../src/features/workspace-ai/components/managed-chat-session"
import { ParticlePlanBranch } from "../../../src/features/workspace-objectives/components/particle-plan-branch"
import type { ComponentProps } from "react"
import "../../../src/app/globals.css"
import "@xyflow/react/dist/style.css"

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
  if (!graph || !objective || !plan) return null
  const controls = { graph, canEdit: false, pending: false, error: null, selectedId: focus, canvasSelectedId: focus,
    getCurrentGraph: () => graph, focusCanvas: (id: string) => { setFocus(id); return true } } as unknown as ComponentProps<typeof ParticlePlanBranch>["controls"]
  return <ReactFlowProvider><main ref={setCanvas} className="p-2">
    <ResearchBoardDropProvider enabled canvas={canvas} planForms={{ actorId: graph.workspaceId, owner: true, graph, refresh }}>
      <ManagedChatSession userId={graph.workspaceId} organizationId={graph.workspaceId} canvasId={null} revision={graph.revision} disabled={false} />
      <div style={{ height: 240 }}><ReactFlow nodes={[]} edges={[]} /></div>
      <ParticlePlanBranch objective={objective} plan={plan} actions={{owner:false} as ComponentProps<typeof ParticlePlanBranch>["actions"]} controls={controls} userId={graph.workspaceId}/>
      <output aria-label="Focused step">{graph.particles.find(item => item.id === focus)?.title}</output>
    </ResearchBoardDropProvider>
  </main></ReactFlowProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
