import { ParticleCard } from "@/features/workspace-particles/components/particle-card"
import { ParticleLibraryDragProvider } from "@/features/workspace-particles/client"
import { WorkComposerContext } from "@/components/workspace/work-composer-context"
import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { SidebarProvider } from "../../../src/components/ui/sidebar"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "../../../src/features/workspace-ai/components/chat-sidebar"
import { WorkspaceChatKit } from "../../../src/features/workspace-ai/components/workspace-chatkit"
import { WorkSidebar } from "../../../src/features/workspace-objectives/components/work-sidebar"
import type { Particle } from "../../../src/features/workspace-particles"
import { creditOrg } from "./credit-actions"
import { scope } from "./fixture-data"
import "../../../src/app/globals.css"

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener)
  return () => window.removeEventListener("popstate", listener)
}

function SavedCanvas({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [particles, setParticles] = useState<Particle[]>([])
  useEffect(() => { void fetch("/__fixture/board").then(r => r.json()).then(setParticles) }, [])
  return <WorkComposerContext.Provider value={{ particles }}>
    <ParticleLibraryDragProvider workspaceId={organizationId} scopeKey={organizationId} canvas={host} onPlace={async request => {
      const response = await fetch("/__fixture/board", { method: "POST", body: JSON.stringify(request) })
      if (!response.ok) return false
      setParticles(await response.json())
      return true
    }}>
      {children}
      <aside ref={setHost} aria-label="Shared canvas">
        {particles.map(particle => <ParticleCard key={particle.id} controls={false} data={{ particle, editable: true, onOpen() {}, onEdit() {} }} />)}
      </aside>
    </ParticleLibraryDragProvider>
  </WorkComposerContext.Provider>
}

function ChatFixture() {
  const search = useSyncExternalStore(subscribe, () => location.search)
  const params = new URLSearchParams(search)
  const organizationId = params.get("workspace") ?? creditOrg
  const staff = params.has("staff")
  const fundingWork = params.has("funding-work")
  const [work, setWork] = useState<Particle[]>([])
  const refreshWork = useCallback(async () => {
    const response = await fetch("/__fixture/funding-work")
    if (response.ok) setWork(await response.json())
  }, [])
  useEffect(() => { if (fundingWork) void refreshWork() }, [fundingWork, refreshWork])

  function switchTo(org: string, asStaff: boolean) {
    const next = new URL(location.href)
    next.searchParams.set("workspace", org)
    if (asStaff) next.searchParams.set("staff", "")
    else next.searchParams.delete("staff")
    history.pushState(null, "", next)
    window.dispatchEvent(new PopStateEvent("popstate"))
  }
  const chat = <WorkspaceChatKit userId={staff ? scope.userId : organizationId} organizationId={organizationId}
        revision={0} canvasId={null} disabled={false} onWorkAdded={fundingWork ? refreshWork : undefined} />
  return <SidebarProvider><WorkspaceChatNavigationProvider>
    <aside className="w-52 shrink-0" aria-label="App sidebar"><WorkspaceChatSidebarSlot /></aside>
    <main className="w-full max-w-xl">
      <nav aria-label="Fixture session">
        <button onClick={() => switchTo(scope.organizationId, true)}>Primary workspace</button>
        <button onClick={() => switchTo(creditOrg, true)}>Secondary workspace</button>
        <button onClick={() => switchTo(organizationId, false)}>Switch account</button>
      </nav>
      {params.has("shared-canvas") ? <SavedCanvas organizationId={organizationId}>{chat}</SavedCanvas> : chat}
      {fundingWork && <WorkSidebar particles={work} openIds={[]} onToggle={() => {}} onPreview={() => {}} />}
    </main>
  </WorkspaceChatNavigationProvider></SidebarProvider>
}

createRoot(document.getElementById("root")!).render(<ChatFixture />)
