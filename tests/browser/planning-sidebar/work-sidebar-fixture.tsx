import "@/app/globals.css"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import type { Particle } from "@/features/workspace-particles/client"
import { WorkSidebar } from "@/features/workspace-objectives/components/work-sidebar"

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
function Fixture() {
  const [open, setOpen] = useState(true)
  const [node, setNode] = useState<string | null>(null)
  const [records, setRecords] = useState([workshop, invite])
  return <div data-work-chat-host style={{ position: "relative", margin: "80px auto", width: "50vw" }}>
    <button data-chatkit-disclosure aria-expanded={open} onClick={() => setOpen(!open)}>Toggle chat</button>
    {open && <div style={{ height: 280 }}>Chat</div>}
    <button onClick={() => setRecords([workshop, invite, report])}>Add objective</button>
    <WorkSidebar particles={records} viewerId={viewerId} onOpenNode={setNode} />
    <output data-testid="opened-node">{node}</output>
  </div>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
