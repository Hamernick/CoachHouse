import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { SidebarProvider } from "@/components/ui/sidebar"
import { ManagedChatSession } from "@/features/workspace-ai/components/managed-chat-session"
import { WorkspaceChatNavigationProvider } from "@/features/workspace-ai/components/chat-sidebar"
import { WorkSidebar } from "@/features/workspace-objectives/components/work-sidebar"
import { ParticleBody, ParticleFrame, ParticleHeader } from "@/features/workspace-particles/components/particle-frame"
import { ParticleWidgetPreview } from "@/features/workspace-particles/components/particle-widget-preview"
import { WorkParticleBoard } from "./work-item-demo-canvas"
import { budgetDemo } from "./work-item-demo-budget"
import {
  demoActor, demoOrg, getDemoState, graphChanged, installDemoTransport, moveDemoWork, openDemo, reviewSources, rowId,
} from "./work-item-demo-store"
import "@/app/globals.css"
import "./work-item-demo.css"

const params = new URLSearchParams(location.search)
const source = reviewSources.find(item => item.key === params.get("source"))

function Demo() {
  const [graph, setGraph] = useState(() => getDemoState().graph)
  const [opened, setOpened] = useState<string | null>(() => getDemoState().graph.particles.some(particle => particle.id === rowId("research")) ? rowId("research") : null)
  useEffect(() => {
    const load = () => setGraph(getDemoState().graph)
    window.addEventListener(graphChanged, load)
    return () => window.removeEventListener(graphChanged, load)
  }, [])

  return <SidebarProvider><WorkspaceChatNavigationProvider>
    <main className="demo-main">
      <header className="demo-heading">
        <h1>Workspace Work demo</h1>
        <p>Fictional examples saved in this browser.</p>
      </header>
      <div className="demo-grid">
        <section aria-label="Workspace chat" className="demo-chat">
          <ManagedChatSession userId={demoActor} organizationId={demoOrg} canvasId={null} revision={0} disabled={false} />
        </section>
        <section aria-label="Workspace canvas" className="demo-work">
          <WorkSidebar particles={graph.particles} openIds={opened ? [opened] : []}
            onPreview={() => {}} onToggle={id => setOpened(opened === id ? null : id)} onMove={(id, target) => void moveDemoWork(id, target)} />
          <WorkParticleBoard particles={graph.particles} opened={opened} render={particle =>
            <ParticleFrame selected={false} className="bg-muted">
              <ParticleHeader title={particle.title} icon={null} />
              {particle.type === "activity" && <ParticleBody>
                <ParticleWidgetPreview particle={particle} expanded editable={false} onOpen={() => {}} onEdit={() => {}} />
              </ParticleBody>}
            </ParticleFrame>} />
        </section>
      </div>
      <footer className="demo-footer">
        <a href="?empty=1">Try saving examples</a>
        <a download={budgetDemo.file.name} href={`data:text/csv;charset=utf-8,${encodeURIComponent(budgetDemo.file.content)}`}>Sample budget CSV</a>
      </footer>
    </main>
  </WorkspaceChatNavigationProvider></SidebarProvider>
}

const root = createRoot(document.getElementById("root")!)
if (location.hostname !== "localhost" || location.port !== "3190") {
  root.render(<p>This fixture is available at localhost:3190.</p>)
} else if (source) {
  root.render(<main className="demo-main"><header className="demo-heading">
    <p>Fictional demo source</p><h1>{source.title}</h1>
  </header><p>{source.excerpt}</p><p><a href={location.pathname}>Return to the Work demo</a></p></main>)
} else {
  installDemoTransport()
  void openDemo().then(() => root.render(<Demo />))
    .catch(error => root.render(<p role="alert">The Work demo could not load. {String(error)}</p>))
}
