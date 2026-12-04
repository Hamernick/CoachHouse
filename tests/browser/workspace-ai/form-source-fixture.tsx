import { useEffect, useState } from "react"
import type { ParticleGraph } from "@/features/workspace-particles"
import { WorkspaceEditorStatusProvider, useWorkspaceWindowStatus } from "@/components/workspace/workspace-editor-status"
import { ParticleLibrary } from "@/features/workspace-particles/components/particle-library"
import { ParticlePresetEditor } from "@/features/workspace-particles/components/particle-preset-editor"
import { PARTICLE_PRESETS } from "@/features/workspace-particles/lib/particle-presets"
import { ParticleCard } from "@/features/workspace-particles/components/particle-card"
import { ParticleInspector } from "@/features/workspace-particles/components/particle-inspector"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import type { Particle } from "@/features/workspace-particles/types"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { useParticleSession } from "@/features/workspace-particles/hooks/use-particle-session"
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const noOp = () => {}
export function FormSourceFixture() {
  const params = new URLSearchParams(location.search)
  const content = params.has("library") ? <LibraryFixture /> : params.has("new-form") ? <NewFormFixture />
    : params.has("recorded-form") ? <RecordedFormFixture /> : params.has("canonical-form") ? <CanonicalFormFixture /> : <LegacyFormFixture />
  return <WorkspaceEditorStatusProvider>{content}<WindowStatus /></WorkspaceEditorStatusProvider>
}
function WindowStatus() {
  const status = useWorkspaceWindowStatus()
  return <output aria-label="Window save state">{status.state}</output>
}
function LegacyFormFixture() {
  const [particle, setParticle] = useState<Particle>(() => {
    const item = createParticle("activity", { id: id(20), workspaceId: id(1), title: "Sign up", now: "2026-11-01T12:00:00Z" })
    if (item.type !== "activity") throw new Error("Expected activity")
    return { ...item, data: { ...item.data, widget: { kind: "form", definition: { questions: [{ id: id(90), type: "text", label: "Name", required: true }] } } } }
  })
  return <main className="mx-auto max-w-xl p-3"><ParticleInspector particle={particle} editable pending={false}
    onSave={async (next) => { setParticle(next); return true }} onClose={noOp} onDirtyChange={noOp} /></main>
}

function RecordedFormFixture() {
  const [graph, setGraph] = useState<ParticleGraph | null>(null)
  useEffect(() => { void fetch("/fixture-canonical-form").then(r => r.json()).then(r => setGraph(r.value)) }, [])
  return graph ? <CanonicalFormFixture initialGraph={graph} /> : null
}

function CanonicalFormFixture({ initialGraph }: { initialGraph?: ParticleGraph } = {}) {
  const showCard = new URLSearchParams(location.search).has("card")
  const [stored] = useState(() => {
    if (initialGraph) return initialGraph
    const item = createParticle("activity", { id: id(20), workspaceId: id(1), title: "Projected form", now: "2026-11-01T12:00:00Z" })
    if (item.type !== "activity") throw new Error("Expected activity")
    const graph = emptyParticleGraph(id(1))
    graph.particles = [{ ...item, data: { ...item.data, widget: {
      kind: "form", definition: { questions: showCard ? [] : [{ id: id(90), type: "text", label: "Name", required: true }] },
      source: { schemaVersion: 1, kind: "workspace_form", organizationId: id(1), id: id(120) }, sourceRevision: "a".repeat(64),
    } } }]
    return graph
  })
  const [dirty, setDirty] = useState(false), [closed, setClosed] = useState(showCard), [refresh, setRefresh] = useState("")
  const session = useParticleSession({ workspaceId: id(1), stored, canEdit: true,
    transport: async (batch) => (await fetch("/fixture-board-write", { method: "POST", body: JSON.stringify(batch) })).json(),
    load: async () => (await fetch("/fixture-canonical-form")).json(),
  })
  const particle = session.graph?.particles[0]
  return <main className="mx-auto max-w-xl p-3">
    <output aria-label="Draft dirty">{String(dirty)}</output>
    <output aria-label="Projection title">{particle?.title ?? "Unavailable"}</output>
    <output aria-label="Projection refresh">{refresh}</output>
    <button onClick={() => { void session.refresh().then((ok) => setRefresh(String(ok))) }}>Refresh projection</button>
    <button disabled={!particle} onClick={() => { if (particle) void session.commit([{ kind: "move_particles", mode: "manual", positions: [{ id: particle.id, expectedRevision: particle.revision, position: { x: 50, y: 50 } }] }]) }}>Move placement</button>
    {session.error && <p role="alert">{session.error}</p>}
    {showCard && particle && closed && <div data-particle-size="medium" className="max-w-80">
      <ParticleCard controls={false} data={{ particle, editable: session.editable, onOpen: () => setClosed(false), onEdit: noOp }} />
    </div>}
    {particle && !closed && <ParticleInspector particle={particle} editable={session.editable} pending={session.pending}
      onSave={async () => { throw new Error("Canonical form content reached board save") }}
      onSourceSaved={session.refresh} onClose={() => setClosed(true)} onDirtyChange={setDirty} />}
  </main>
}

function NewFormFixture() {
  const [placed, setPlaced] = useState<Particle | null>(null)
  const preset = PARTICLE_PRESETS.find(item => item.id === "form")!
  return <main className="mx-auto max-w-xl p-3">
    <ParticlePresetEditor preset={preset} workspaceId={id(1)} disabled={false} pending={false} error={null}
      onRetry={noOp} onBack={noOp}
      onSaveForm={async input => (await fetch("/fixture-create-form", { method: "POST", body: JSON.stringify(input) })).json()}
      onAdd={async item => { setPlaced(item); return true }} />
    <output className="block max-w-full break-all" aria-label="Added form">{JSON.stringify(placed)}</output>
  </main>
}

function LibraryFixture() {
  return <ParticleLibrary workspaceId={id(1)} particles={[]} editable canEdit pending={false} error={null}
    onCreate={async () => false} onRetry={noOp} onAddPreset={async () => true}
    onSaveForm={async () => { throw new Error("Unexpected form save") }} />
}
