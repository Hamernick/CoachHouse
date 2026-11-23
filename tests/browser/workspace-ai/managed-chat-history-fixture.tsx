import { useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { SidebarProvider } from "../../../src/components/ui/sidebar"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "../../../src/features/workspace-ai/components/chat-sidebar"
import { WorkspaceChatKit } from "../../../src/features/workspace-ai/components/workspace-chatkit"
import { creditOrg } from "./credit-actions"
import { scope } from "./fixture-data"
import "../../../src/app/globals.css"

const fundingResources = [
  { id: "00000000-0000-4000-8000-000000000002", title: "Workshop", revision: 3 },
  { id: "00000000-0000-4000-8000-000000000003", title: "Other resource", revision: 1 },
]

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener)
  return () => window.removeEventListener("popstate", listener)
}

function ChatFixture() {
  const search = useSyncExternalStore(subscribe, () => location.search)
  const params = new URLSearchParams(search)
  const organizationId = params.get("workspace") ?? creditOrg
  const staff = params.has("staff")

  function switchTo(org: string, asStaff: boolean) {
    const next = new URL(location.href)
    next.searchParams.set("workspace", org)
    if (asStaff) next.searchParams.set("staff", "")
    else next.searchParams.delete("staff")
    history.pushState(null, "", next)
    window.dispatchEvent(new PopStateEvent("popstate"))
  }
  return <SidebarProvider><WorkspaceChatNavigationProvider>
    <aside className="w-52 shrink-0" aria-label="App sidebar"><WorkspaceChatSidebarSlot /></aside>
    <main className="w-full max-w-xl">
      <nav aria-label="Fixture session">
        <button onClick={() => switchTo(scope.organizationId, true)}>Primary workspace</button>
        <button onClick={() => switchTo(creditOrg, true)}>Secondary workspace</button>
        <button onClick={() => switchTo(organizationId, false)}>Switch account</button>
      </nav>
      <WorkspaceChatKit userId={staff ? scope.userId : organizationId} organizationId={organizationId}
        revision={0} canvasId={null} disabled={false} fundingResources={params.has("funding") ? fundingResources : undefined} />
    </main>
  </WorkspaceChatNavigationProvider></SidebarProvider>
}

createRoot(document.getElementById("root")!).render(<ChatFixture />)
