import { useState } from "react"
import { ReactFlow, ReactFlowProvider, useStoreApi, type Node } from "@xyflow/react"
import { Button } from "@/components/ui/button"
import { WorkspaceReactFlowErrorBootstrap } from "@/components/workspace/workspace-reactflow-error-bootstrap"

const nodes: Node[] = [{ id: "objective", position: { x: 70, y: 65 }, data: { label: "Community workshop" } }]

function Frame() {
  const store = useStoreApi()
  const [expanded, setExpanded] = useState(false)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [initializations, setInitializations] = useState(0)

  return <main>
    <Button onClick={() => setExpanded(value => !value)}>{expanded ? "Collapse frame" : "Expand frame"}</Button>
    <Button onClick={() => store.getState().onError?.("999", "Fixture error")}>Emit meaningful error</Button>
    <div ref={setFrame} data-testid="flow-frame" className="relative overflow-hidden"
      style={{ width: expanded ? 360 : 0, height: expanded ? 320 : 0 }}>
      <WorkspaceReactFlowErrorBootstrap frame={frame} onError={(code, message) => setErrors(current => [...current, `${code}: ${message}`])}>
        {onError => <ReactFlow nodes={nodes} defaultViewport={{ x: 24, y: 38, zoom: 0.8 }}
          onInit={() => setInitializations(count => count + 1)} onError={onError} proOptions={{ hideAttribution: true }} />}
      </WorkspaceReactFlowErrorBootstrap>
    </div>
    <output data-testid="flow-initializations">{initializations}</output>
    <output data-testid="flow-errors">{errors.join("\n")}</output>
  </main>
}

export function FlowFrameFixture() {
  return <ReactFlowProvider><Frame /></ReactFlowProvider>
}
