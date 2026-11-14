import { useState } from "react"
import { ParticleInspector } from "@/features/workspace-particles/components/particle-inspector"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import type { Particle } from "@/features/workspace-particles/types"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { useParticleSession } from "@/features/workspace-particles/hooks/use-particle-session"
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const noOp = () => {}
export function FormSourceFixture() {
  return new URLSearchParams(location.search).has("canonical-form") ? <CanonicalFormFixture /> : <LegacyFormFixture />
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

function CanonicalFormFixture() {
  const [stored] = useState(() => {
    const item = createParticle("activity", { id: id(20), workspaceId: id(1), title: "Projected form", now: "2026-11-01T12:00:00Z" })
    if (item.type !== "activity") throw new Error("Expected activity")
    const graph = emptyParticleGraph(id(1))
    graph.particles = [{ ...item, data: { ...item.data, widget: {
      kind: "form", definition: { questions: [{ id: id(90), type: "text", label: "Name", required: true }] },
      source: { schemaVersion: 1, kind: "workspace_form", organizationId: id(1), id: id(120) }, sourceRevision: "a".repeat(64),
    } } }]
    return graph
  })
  const [dirty, setDirty] = useState(false), [closed, setClosed] = useState(false), [refresh, setRefresh] = useState("")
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
    {particle && !closed && <ParticleInspector particle={particle} editable={session.editable} pending={session.pending}
      onSave={async () => { throw new Error("Canonical form content reached board save") }}
      onSourceSaved={session.refresh} onClose={() => setClosed(true)} onDirtyChange={setDirty} />}
  </main>
}
