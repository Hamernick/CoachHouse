import { ReactFlow, type Node, type NodeProps } from "@xyflow/react"
import type { ReactNode } from "react"
import { projectWorkParticles } from "@/features/workspace-objectives/lib/work-particle-view"
import type { Particle } from "@/features/workspace-particles"
import "@xyflow/react/dist/style.css"

type DemoNode = Node<{ content: ReactNode; title: string }>
const nodeTypes = {
  work: ({ data }: NodeProps<DemoNode>) => <div aria-label={data.title} className="demo-particle">{data.content}</div>,
}
export function WorkParticleBoard({ particles, opened, render }: {
  particles: Particle[]
  opened: string | null
  render: (particle: Particle) => ReactNode
}) {
  const base: DemoNode[] = particles.map(particle => ({
    id: particle.id, type: "work", position: { x: 0, y: 0 },
    width: particle.type === "objective" ? 220 : 480, height: particle.type === "objective" ? 160 : 370,
    data: { content: render(particle), title: particle.title }, draggable: false, selectable: false, style: { pointerEvents: "auto" },
  }))
  const nodes = projectWorkParticles(base, particles, { open: opened ? [{ id: opened, position: { x: 0, y: 0 } }] : [], hover: null })
  return <div className="demo-canvas">
    {opened ? <ReactFlow key={opened} nodes={nodes} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.06, maxZoom: 1 }}
      minZoom={0.35} nodesConnectable={false} proOptions={{ hideAttribution: true }} />
      : <p className="demo-empty">Select a Work item to open its particle.</p>}
  </div>
}
