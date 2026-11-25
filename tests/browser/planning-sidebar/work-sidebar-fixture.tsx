import "@/app/globals.css"
import { useContext, useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import type { Particle } from "@/features/workspace-particles/client"
import { ReactFlow } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { useWorkParticleMotion } from "@/features/workspace-objectives/hooks/use-work-particle-motion"
import { closedWorkView, projectWorkParticles, toggleWork } from "@/features/workspace-objectives/lib/work-particle-view"
import { WorkSidebar } from "@/features/workspace-objectives/components/work-sidebar"
import { PlanningComposerProvider, usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { ChatComposerPlaceholder } from "@/components/workspace/workspace-chat-loading"
import { WorkComposerContext } from "@/components/workspace/work-composer-context"
import { PlanningComposerSlot } from "@/features/workspace-ai/components/planning-composer-slot"

const viewerId = "00000000-0000-4000-8000-000000000001"
const common = {
  workspaceId: viewerId, status: "backlog", revision: 0, locked: false,
  position: { x: 0, y: 0 }, positionMode: "managed",
  createdAt: "2026-11-23T00:00:00Z", updatedAt: "2026-11-23T00:00:00Z",
} as const
const invite: Particle = {
  ...common, id: "00000000-0000-4000-8000-000000000004", type: "activity", title: "Invite community partners",
  data: { template: "task", steps: [] }, responsibility: { version: 1, ownerId: viewerId, contributorIds: [] },
}
const workshop: Particle = {
  ...common, id: "00000000-0000-4000-8000-000000000100", type: "objective", title: "Community workshop",
  data: { target: null, current: null, unit: "", planning: { proposals: [], plans: [{
    id: "00000000-0000-4000-8000-000000000102", title: "Outreach", revision: 0, particleIds: [invite.id],
  }] } },
}
const report: Particle = {
  ...workshop, id: "00000000-0000-4000-8000-000000000101", title: "Annual report",
  data: { target: null, current: null, unit: "" },
}
const opportunity: Particle = {
  ...common, id: "00000000-0000-4000-8000-000000000011", type: "activity", title: "Neighborhood Grant",
  data: { template: "task", steps: [], widget: { kind: "opportunity", organizationId: viewerId,
    opportunityId: "00000000-0000-4000-8000-000000000012", work: {} } },
}

function FixtureComposer() {
  const planning = usePlanningComposer()
  const toolbarRef = useContext(WorkComposerContext)?.toolbarRef
  return <PlanningComposerSlot disabled={false}>
    <form aria-label="Chat composer" className="min-h-20" onSubmit={event => { event.preventDefault(); throw new Error("Unexpected chat submission") }}>
      <div className="flex items-center gap-1" data-composer-toolbar>
        <button type="button" aria-label="Add files and more">+</button>
        {toolbarRef && !planning?.intent && <div ref={toolbarRef} data-work-toolbar />}
      </div>
      <textarea aria-label="Message" />
    </form>
  </PlanningComposerSlot>
}

function Fixture() {
  const [open, setOpen] = useState(true)
  const [loadingChat, setLoadingChat] = useState(false)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const [view, setView] = useState(closedWorkView)
  const [records, setRecords] = useState([workshop, invite])
  const targets = useMemo(() => projectWorkParticles(records.map((item, index) => ({
      id: item.id, position: { x: 9000 + index * 180, y: 12000 }, data: { label: item.title },
    })), records, view), [records, view])
  const nodes = useWorkParticleMotion(targets, "fixture")
  return <PlanningComposerProvider><WorkComposerContext value={{
    toolbarRef: setToolbar,
    createObjective: async title => {
      setRecords(items => [...items, { ...report, title }])
      return true
    },
  }}><div style={{ container: "workspace-canvas / inline-size" }}>
    <div data-work-chat-host style={{ position: "relative", margin: "80px auto", width: "min(50rem, calc(100% - 2rem))" }}>
    <button data-chatkit-disclosure aria-expanded={open} onClick={() => setOpen(!open)}>Toggle chat</button>
    <button onClick={() => setRecords(items => items.some(item => item.id === opportunity.id) ? items : [...items, opportunity])}>Load saved opportunity</button>
    <div hidden={!open} style={{ height: 280 }}>Chat</div>
    <button onClick={() => setLoadingChat(value => !value)}>{loadingChat ? "Finish chat loading" : "Load chat"}</button>
    {loadingChat ? <ChatComposerPlaceholder contextBar /> : <FixtureComposer />}
    <WorkSidebar toolbar={toolbar} particles={records} openIds={view.open.map(item => item.id)} onPreview={id => setView(v => ({ ...v, hover: id ? { id, position: { x: 0, y: 0 } } : null }))}
      itemActions={item => ({
        rename: async title => { setRecords(items => items.map(value => value.id === item.id ? { ...item, title } : value)); return true },
        duplicate: async () => { setRecords(items => [...items, { ...item, id: report.id, title: item.title + " (copy)" }]); return true },
        remove: async () => { setRecords(items => items.filter(value => value.id !== item.id)); return true },
        destinations: [{ id: null, name: "Starting workspace" }],
        move: async () => { setRecords(items => items.filter(value => value.id !== item.id)); return true },
      })}
      onToggle={id => setView(v => toggleWork(v, { id, position: { x: 0, y: 0 } }))}
      onMove={(id, target) => setRecords(items => { const next = [...items]; const from = next.findIndex(item => item.id === id); const to = next.findIndex(item => item.id === target); next.splice(to, 0, ...next.splice(from, 1)); return next })} />
    </div>
    <div style={{ width: 600, height: 320 }}><ReactFlow nodes={nodes} edges={[{ id: "branch", source: workshop.id, target: invite.id }]} /></div>
  </div></WorkComposerContext></PlanningComposerProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
