import { StrictMode, useState, useCallback, useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"
import { NuqsAdapter } from "nuqs/adapters/react"
import { DocumentsTab } from "@/components/organization/org-profile-card/tabs/documents-tab"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ParticleLibraryDragProvider } from "@/features/workspace-particles/components/particle-library-drag-provider"
import { ParticleInspector } from "@/features/workspace-particles/components/particle-inspector"
import { ParticleWidgetPreview } from "@/features/workspace-particles/components/particle-widget-preview"
import { ParticleActionMenu } from "@/features/workspace-particles/components/particle-action-menu"
import { useParticleSession, type ParticleTransport } from "@/features/workspace-particles/hooks/use-particle-session"
import { useParticleCardActions } from "@/features/workspace-particles/hooks/use-particle-card-actions"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import type { ParticleGraph, ParticleResult } from "@/features/workspace-particles/types"
import "@/app/globals.css"

function Fixture() {
  const [visible, setVisible] = useState(true)
  const [otherActor, setOtherActor] = useState(false)
  return <NuqsAdapter><TooltipProvider><main className="mx-auto max-w-5xl p-4">
    <p>Fictional native note fixture. Simulated authenticated actions; no database or provider connection.</p>
    <div className="flex flex-wrap gap-2 py-4">
      <Button onClick={() => setVisible(value => !value)}>{visible ? "Leave Documents" : "Return to Documents"}</Button>
      <Button onClick={() => setOtherActor(value => !value)}>Switch fixture actor</Button>
    </div>
    {visible && <DocumentsTab organizationId="00000000-0000-4000-8000-000000000001"
      userId={otherActor ? "00000000-0000-4000-8000-000000000009" : "00000000-0000-4000-8000-000000000003"}
      documents={{}} policyEntries={[]} policyProgramOptions={[]} policyPeopleOptions={[]}
      roadmapSections={[]} editMode canEdit />}
    <Toaster />
  </main></TooltipProvider></NuqsAdapter>
}
const org = "00000000-0000-4000-8000-000000000001"
function PlacementFixture() {
  const persistent = new URLSearchParams(location.search).has("persistent-library")
  const [actor, setActor] = useState("00000000-0000-4000-8000-000000000003")
  const [canvasId, setCanvasId] = useState<string | null>(null)
  return <NuqsAdapter><TooltipProvider><main className="mx-auto max-w-6xl p-4">
    <p>Controlled native placement fixture. Actual Documents, placement transport, menu and editor; simulated authenticated server.</p>
    <div className="flex flex-wrap gap-2 py-4">
      <Button onClick={() => setActor(value => value.endsWith("3") ? "00000000-0000-4000-8000-000000000009" : "00000000-0000-4000-8000-000000000003")}>Switch fixture actor</Button>
      <Button onClick={() => setCanvasId(value => value ? null : "00000000-0000-4000-8000-000000000008")}>Switch fixture canvas</Button>
    </div>
    <PlacementSurface key={persistent ? "persistent" : `${actor}:${canvasId}`} actor={actor} canvasId={canvasId} persistent={persistent} />
    <Toaster />
  </main></TooltipProvider></NuqsAdapter>
}
function PlacementSurface({ actor, canvasId, persistent }: { actor: string; canvasId: string | null; persistent: boolean }) {
  const [stored, setStored] = useState(() => emptyParticleGraph(org))
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)
  const dirty = useRef(false)
  const load = useCallback(async (): Promise<ParticleResult<ParticleGraph>> => (await fetch(`/__fixture/note-placement?actor=${actor}&canvas=${canvasId ?? "default"}`)).json(), [actor, canvasId])
  const transport = useCallback<ParticleTransport>(async batch => (await fetch("/__fixture/note-placement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, canvasId, batch }) })).json(), [actor, canvasId])
  const session = useParticleSession({ workspaceId: org, stored, canEdit: true, transport, load })
  useEffect(() => {
    let current = true
    void load().then(result => { if (current && result.ok) setStored(result.value) })
    return () => { current = false }
  }, [load])
  const actions = useParticleCardActions({ session, dirty, blocked: false, flush: async () => true })
  const selected = session.graph?.particles.find(particle => particle.id === session.selectedId && !particle.canvasHidden)
  return <ParticleLibraryDragProvider canvas={canvas} workspaceId={org} scopeKey={JSON.stringify([actor, org, canvasId])} enabled={session.editable}
    onPlace={(request, position) => request.kind === "preset" ? session.add(request.particle.type, request.particle.title, position, request.particle, { inspect: false }) : Promise.resolve(false)}>
    <div className="grid gap-6 md:grid-cols-2">
      <DocumentsTab organizationId={org} userId={persistent ? "00000000-0000-4000-8000-000000000003" : actor} documents={{}} policyEntries={[]} policyProgramOptions={[]} policyPeopleOptions={[]} roadmapSections={[]} editMode canEdit />
      <div ref={setCanvas} aria-label="Note canvas" className="min-h-80 space-y-4 rounded-xl border p-6">
        <Button onClick={() => void session.refresh()}>Refresh canvas</Button>
        <Button disabled={!session.undoLabel} onClick={() => void session.travel("undo")}>Undo placement</Button>
        {session.error && <div role="alert"><p>{session.error}</p><Button onClick={() => void session.retry()}>Retry placement</Button></div>}
        <output aria-label="Placement count">{session.graph?.particles.filter(particle => !particle.canvasHidden).length ?? 0}</output>
        {session.graph?.particles.filter(particle => !particle.canvasHidden).map(particle => <article key={particle.id} aria-label="Saved note placement" className="group/particle relative rounded-xl border p-4">
          <ParticleActionMenu selected data={{ particle, editable: session.editable, onOpen: session.select, onEdit: next => { void session.edit(next) }, onAction: actions }} />
          <ParticleWidgetPreview particle={particle} editable={session.editable} onEdit={next => { void session.edit(next) }} onOpen={() => session.select(particle.id)} />
        </article>)}
      </div>
    </div>
    {selected && <div role="region" aria-label="Canvas note editor" className="h-[38rem] min-h-0 overflow-hidden rounded-xl border">
      <ParticleInspector particle={selected} editable={session.editable} pending={session.pending} onSave={session.edit}
        onClose={() => session.select(null)} onDirtyChange={value => { dirty.current = value }} />
    </div>}
  </ParticleLibraryDragProvider>
}
createRoot(document.getElementById("root")!).render(<StrictMode>{new URLSearchParams(location.search).has("placement") ? <PlacementFixture /> : <Fixture />}</StrictMode>)
