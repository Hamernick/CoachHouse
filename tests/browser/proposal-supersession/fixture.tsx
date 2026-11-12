import { useState } from "react"
import { createRoot } from "react-dom/client"
import { ResearchDraftEditor } from "@/features/workspace-ai/components/research-draft-editor"
import { ResearchReview } from "@/features/workspace-ai/components/research-review"
import { applyResearchDraft, createResearchDraft } from "@/features/workspace-ai/lib/research-draft"
import type { ResearchResult } from "@/features/workspace-ai/research-types"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { researchPlanOperations } from "@/features/workspace-particles/lib/research-plan"
import { prepareAuthorizedParticleMutation } from "@/features/workspace-particles/lib/authorized-mutation"
import { planFromProposal } from "@/features/workspace-particles/lib/particle-plan-schema"
import { proposalNoteEditOperations } from "@/features/workspace-particles/lib/particle-plan-note-edits"
import { getParticleNotes } from "@/features/workspace-particles/lib/particle-notes"
import type { ParticleBatch, ParticleGraph, ParticleOperation } from "@/features/workspace-particles/types"
import type { Json } from "@/lib/supabase"
import "../../../src/app/globals.css"

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`
const organizationId = id(999), actorId = id(90), now = "2026-11-12T12:00:00.000Z"
function initialGraph(): ParticleGraph {
  const objective = createParticle("objective", { id: id(1), workspaceId: organizationId, now })
  const notes = [2, 3].map(number => {
    const note = createParticle("activity", { id: id(number), workspaceId: organizationId, now, title: number === 2 ? "Existing brief" : "Untouched note" })
    if (note.type !== "activity") throw Error("Expected note")
    note.description = "Preserved description"
    note.data.widget = { kind: "notes", source: { kind: "workspace", content: number === 2 ? "Original body\nKeep the exact note identity." : "Unmentioned body" } }
    return note
  })
  if (objective.type !== "objective") throw Error("Expected objective")
  objective.data.planning = { plans: [{ id: id(10), revision: 0, title: "Accepted plan", particleIds: [id(2), id(3)],
    assignments: [{ particleId: id(2), responsibility: { version: 1, ownerId: actorId, contributorIds: [] } }],
    links: [{ source: id(2), target: id(3) }], researchRunId: id(70) }], proposals: [{ id: id(80), planId: id(10), baseRevision: 0, title: "Pending plan", particleIds: [id(2), id(3)],
      links: [{ source: id(2), target: id(3) }], authorId: actorId, createdAt: now, status: "pending", researchRunId: id(71),
      noteEdits: [{ particleId: id(2), expectedRevision: 0, content: "Pending replacement" }],
    }] }
  return { ...emptyParticleGraph(organizationId), particles: [objective, ...notes] }
}
const result: ResearchResult = {
  title: "Revised plan", summary: "Revise the existing brief body.", questions: [], decisions: [], removeReferences: [],
  items: [{ key: "brief", kind: "reference", referenceId: `particle:${id(2)}`, title: "Existing brief", description: "", evidenceIds: [`particle:${id(2)}`], dependsOn: [] }],
  noteEdits: [{ referenceId: `particle:${id(2)}`, expectedRevision: 0, content: "Generated replacement" }],
  sources: [{ id: `particle:${id(2)}`, kind: "workspace", title: "Existing brief", href: "/workspace", revision: "0", checkedAt: now }],
  target: { organizationId, objectiveId: id(1), revision: 0, plan: { id: id(10), revision: 0 }, proposalId: id(80) }, runId: id(72),
}
function currentGraph() { return JSON.parse(localStorage.getItem("canonical-graph") ?? JSON.stringify(initialGraph())) as ParticleGraph }
function objectiveOf(graph: ParticleGraph) {
  const objective = graph.particles.find(particle => particle.id === id(1))
  if (objective?.type !== "objective") throw Error("Missing objective")
  return objective
}
function Fixture() {
  const [graph, setGraph] = useState(currentGraph)
  const [draft, setDraft] = useState<ReturnType<typeof createResearchDraft>>(() => JSON.parse(localStorage.getItem("reviewed-draft") ?? JSON.stringify(createResearchDraft(result))))
  const [error, setError] = useState("")
  const [loseReply, setLoseReply] = useState(false)
  const [owner, setOwner] = useState(true)
  const [pending, setPending] = useState(false)
  const objective = objectiveOf(graph), proposal = objective.data.planning?.proposals.find(item => item.status === "pending")
  const body = getParticleNotes(graph.particles.find(particle => particle.id === id(2))!)
  const perform = async (kind: "add" | "accept" | "collaborator") => {
    setPending(true); setError("")
    try {
      const current = currentGraph(), objective = objectiveOf(current)
      const proposal = objective.data.planning?.proposals.find(item => item.status === "pending")
      let batch: ParticleBatch
      const attemptKey = `${kind}-attempt`
      const savedAttempt = kind !== "collaborator" && localStorage.getItem(attemptKey)
      if (savedAttempt) batch = JSON.parse(savedAttempt)
      else {
        let operations: ParticleOperation[]
        if (kind === "add") operations = researchPlanOperations(current, applyResearchDraft(result, draft), actorId, now, () => crypto.randomUUID())
        else if (kind === "accept") {
          if (!proposal) throw Error("Missing proposal")
          operations = [...proposalNoteEditOperations(current, proposal), { kind: "put_particle", expectedRevision: objective.revision,
            particle: { ...objective, data: { ...objective.data, planning: {
              plans: [planFromProposal(proposal)], proposals: objective.data.planning!.proposals.map(item => item.id === proposal.id ? { ...item, status: "accepted", reviewedBy: actorId, reviewedAt: now } : item),
            } } } }]
        } else {
          const note = current.particles.find(particle => particle.id === id(2))!
          if (note.type !== "activity") throw Error("Missing note")
          operations = [{ kind: "put_particle", expectedRevision: note.revision, particle: { ...note,
            data: { ...note.data, widget: { kind: "notes", source: { kind: "workspace", content: "Collaborator version" } } } } }]
        }
        if (!operations.length) { setGraph(current); return }
        batch = { id: crypto.randomUUID(), workspaceId: organizationId, baseRevision: current.revision, requireExactRevision: true, operations }
        if (kind !== "collaborator") localStorage.setItem(attemptKey, JSON.stringify(batch))
      }
      const calls = JSON.parse(localStorage.getItem("calls") ?? "[]") as { kind: string; batch: ParticleBatch }[]
      calls.push({ kind, batch }); localStorage.setItem("calls", JSON.stringify(calls))
      const prepared = await prepareAuthorizedParticleMutation({ input: batch, workspaceId: organizationId, canEdit: true, now,
        planningActor: { userId: owner ? actorId : id(91), isOrganizationOwner: owner },
        ...(kind === "add" ? { authorizedResearch: { runId: result.runId, objectiveId: id(1) } } : {}),
      })
      if (!prepared.ok) throw Error(prepared.error)
      const committed = prepared.value(current as unknown as Json)
      localStorage.setItem("canonical-graph", JSON.stringify(committed.graph))
      if (kind === "add" && loseReply) { setLoseReply(false); throw Error("Reply lost. Retry the same replacement.") }
      if (kind !== "collaborator") localStorage.removeItem(attemptKey)
      setGraph(committed.graph)
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Unknown failure") }
    finally { setPending(false) }
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-5">
    <ResearchDraftEditor result={result} draft={draft} disabled={pending || proposal?.supersedesProposalId === id(80)} onChange={value => { setDraft(value); localStorage.setItem("reviewed-draft", JSON.stringify(value)) }} />
    <ResearchReview result={applyResearchDraft(result, draft)} plan={{ title: "Accepted plan", members: [{ id: id(2), title: "Existing brief" }, { id: id(3), title: "Untouched note" }] }} />
    <button disabled={pending} onClick={() => void perform("add")}>Replace pending proposal</button>
    <button disabled={pending || !proposal || !proposal.supersedesProposalId} onClick={() => void perform("accept")}>Accept proposal</button>
    <button disabled={pending} onClick={() => void perform("collaborator")}>Collaborator edits note</button>
    <label><input type="checkbox" checked={loseReply} onChange={event => setLoseReply(event.target.checked)} />Lose next replacement reply</label>
    <label><input type="checkbox" checked={owner} onChange={event => setOwner(event.target.checked)} />Organization owner</label>
    <output aria-label="Canonical body">{body?.kind === "workspace" ? body.content : "unavailable"}</output>
    <output aria-label="Proposal status">{proposal?.supersedesProposalId ? "replaced" : objective.data.planning?.proposals.some(item => item.status === "accepted") ? "accepted" : "pending"}</output>
    {error && <p role="alert">{error}</p>}
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
