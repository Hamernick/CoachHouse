import { useState } from "react"
import { createRoot } from "react-dom/client"
import Workflow from "lucide-react/dist/esm/icons/workflow"
import FileText from "lucide-react/dist/esm/icons/file-text"
import Table from "lucide-react/dist/esm/icons/table-2"
import ListChecks from "lucide-react/dist/esm/icons/list-checks"
import { Message, MessageContent } from "@/components/ui/message"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { ResearchBoardAddButton } from "@/features/workspace-ai/components/research-board-drop"
import { ReplyActions } from "@/features/workspace-ai/components/reply-actions"
import { ParticleFrame, ParticleHeader, ParticleBody } from "@/features/workspace-particles/components/particle-frame"
import "@/app/globals.css"

const plan = "Community workshop"
const items = [
  { id: "brief", title: "Workshop brief", kind: "Note", icon: FileText, detail: "Host a Saturday repair workshop for 24 neighbors." },
  { id: "budget", title: "Program budget", kind: "Table", icon: Table, detail: "Supplies $240 · Room $150 · Refreshments $60" },
  { id: "signups", title: "Volunteer sign-up", kind: "Form", icon: ListChecks, detail: "Which shift can you cover? Setup, welcome desk or cleanup." },
]

function PlacementPreview() {
  const [placed, setPlaced] = useState(false)
  return <main className="min-h-dvh bg-background text-foreground">
    <header className="flex min-h-14 items-center justify-between border-b px-4 sm:px-8">
      <h1 className="text-sm font-medium">Placement preview</h1>
      <span className="text-xs text-muted-foreground">Sample workspace</span>
    </header>
    <div className="mx-auto grid max-w-5xl items-start gap-8 px-4 py-10 sm:px-8 lg:grid-cols-2">
      <section aria-label="Workspace chat" className="min-w-0 space-y-3">
        <h2 className="text-xs font-medium text-muted-foreground">Chat</h2>
        <div className="space-y-6 rounded-2xl border bg-card p-4 text-card-foreground">
          <Message align="end"><MessageContent><Bubble variant="muted"><BubbleContent>Plan our community workshop.</BubbleContent></Bubble></MessageContent></Message>
          <Message><MessageContent>
            <h3 className="font-medium">{plan}</h3>
            <p>I drafted a brief, a budget and a volunteer form for the workshop.</p>
            <ul className="space-y-2">{items.map(item => <li key={item.id} className="flex items-center gap-2">
              <item.icon className="size-4 text-muted-foreground" aria-hidden />{item.title}
            </li>)}</ul>
            <ReplyActions text={[plan, ...items.map(item => item.title)].join("\n")}>
              <ResearchBoardAddButton newObjective disabled={placed} onAdd={async () => setPlaced(true)} />
            </ReplyActions>
          </MessageContent></Message>
        </div>
      </section>
      <section aria-label="Sample canvas" className="space-y-3">
        <h2 className="text-xs font-medium text-muted-foreground">Canvas</h2>
        <div className="min-h-40 rounded-2xl border p-4" aria-live="polite">
          {!placed && <p className="text-sm text-muted-foreground">Your plan will appear here.</p>}
          {placed && <>
            <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold"><Workflow aria-hidden className="size-4" />{plan}</h3>
            <div className="space-y-3 border-l pl-4">
              {items.map(item =>
              <ParticleFrame selected={false} key={item.id} className="bg-muted">
                <ParticleHeader title={item.title} icon={<item.icon aria-hidden className="size-4" />} />
                <ParticleBody><p className="p-2 text-sm">{item.detail}</p></ParticleBody>
              </ParticleFrame>)}
            </div>
          </>}
        </div>
      </section>
    </div>
  </main>
}

createRoot(document.getElementById("root")!).render(<PlacementPreview />)
