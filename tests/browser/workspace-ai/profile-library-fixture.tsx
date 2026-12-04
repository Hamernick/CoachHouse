import { StrictMode, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { NuqsAdapter } from "nuqs/adapters/react"
import { ParticleLibraryDragProvider } from "@/features/workspace-particles/client"
import { DocumentsTab } from "@/components/organization/org-profile-card/tabs/documents-tab"
import { WorkspaceWindowHeaderScope } from "@/components/workspace/workspace-window-header-slots"
import { WorkspaceEditorStatusProvider, useWorkspaceWindowStatus } from "@/components/workspace/workspace-editor-status"
import { Tabs } from "@/components/ui/tabs"
import { WorkspaceRetainedPanel } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-retained-panel"
import { WorkspaceCanvasTopTabs } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-top-tabs"
import { WorkspaceWindowControls } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-window-controls"
import "@/app/globals.css"
const originalScope = { userId: "00000000-0000-4000-8000-000000000001", organizationId: "00000000-0000-4000-8000-000000000002" }
function Status() {
  const status = useWorkspaceWindowStatus()
  return <output data-fixture-dirty={status.state}>{status.text}</output>
}
function Fixture() {
  const [canvas, setCanvas] = useState<HTMLElement | null>(null)
  const [active, setActive] = useState(true)
  const [scope, setScope] = useState(originalScope)
  useEffect(() => {
    const activate = (event: Event) => setActive((event as CustomEvent<boolean>).detail)
    const change = (event: Event) => setScope((event as CustomEvent<typeof originalScope>).detail)
    window.addEventListener("fixture-window-active", activate)
    window.addEventListener("fixture-profile-scope", change)
    return () => { window.removeEventListener("fixture-window-active", activate); window.removeEventListener("fixture-profile-scope", change) }
  }, [])
  const tabs = useRef<HTMLDivElement>(null)
  const documents = <DocumentsTab {...scope} documents={{}} policyEntries={[]} policyPeopleOptions={[]} policyProgramOptions={[]} roadmapSections={[]} canEdit editMode />
  return <main className="h-screen p-4"><NuqsAdapter><WorkspaceEditorStatusProvider><Status />
    {location.search === "?canvas" ? <section ref={setCanvas}>
      <ParticleLibraryDragProvider canvas={canvas} workspaceId={scope.organizationId} onPlace={async () => { throw new Error("Unexpected canvas placement") }}>
        <WorkspaceWindowHeaderScope active={active}>{documents}</WorkspaceWindowHeaderScope>
      </ParticleLibraryDragProvider>
    </section> : location.search === "?drawer" ? <Tabs value="documents" activationMode="manual">
      <WorkspaceCanvasTopTabs tab="documents" drawerCollapsed={!active} tabsListRef={tabs}
        handleTabChange={() => setActive(true)} handleTabOpen={() => setActive(value => !value)} />
      <WorkspaceRetainedPanel value="documents" activeTab="documents" visible={active}>
        <WorkspaceWindowControls windowState={{ geometry: null, maximized: false, onClose: () => setActive(false),
          onMinimize: () => setActive(false), onToggleMaximize: () => {} }} />
        {documents}
      </WorkspaceRetainedPanel>
    </Tabs> : <WorkspaceWindowHeaderScope active={active}>{documents}</WorkspaceWindowHeaderScope>}
  </WorkspaceEditorStatusProvider></NuqsAdapter></main>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
