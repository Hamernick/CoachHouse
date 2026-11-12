import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { ReactFlowProvider } from "@xyflow/react"
import "../../../src/app/globals.css"
import { ParticleButton as Button } from "../../../src/components/ui/particle-ui"
import { OrganizationFormBuilder } from "../../../src/features/organization-forms/client"
import { ResearchDraftEditor } from "../../../src/features/workspace-ai/components/research-draft-editor"
import { ResearchReview } from "../../../src/features/workspace-ai/components/research-review"
import { createResearchDraft, applyResearchDraft } from "../../../src/features/workspace-ai/lib/research-draft"
import { bindResearch } from "../../../src/features/workspace-ai/lib/research-contract"
import { researchPlanOperations } from "../../../src/features/workspace-particles/lib/research-plan"
import { prepareAuthorizedParticleMutation } from "../../../src/features/workspace-particles/lib/authorized-mutation"
import { planFromProposal } from "../../../src/features/workspace-particles/lib/particle-plan-schema"
import { createParticle } from "../../../src/features/workspace-particles/lib/particle-registry"
import { emptyParticleGraph } from "../../../src/features/workspace-particles/lib/graph-validation"
import { ParticlePlanBranch } from "../../../src/features/workspace-objectives/components/particle-plan-branch"
import { useParticlePlans, type PlanningControls } from "../../../src/features/workspace-objectives/hooks/use-particle-plans"
import type { ParticleGraph, ParticleOperation } from "../../../src/features/workspace-particles/types"
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const scope = { userId: id(90), organizationId: id(999) }
const now = "2026-11-12T12:00:00.000Z"
const definition = { questions: [{ id: id(30), type: "single_choice" as const, label: "Day", required: true, options: ["Friday", "Saturday"], allowOther: true }, { id: id(31), type: "email" as const, label: "Contact email", required: false }] }
function initialGraph() {
  const objective = createParticle("objective", { id: id(1), workspaceId: scope.organizationId, title: "Event", now })
  const form = createParticle("activity", { id: id(2), workspaceId: scope.organizationId, title: "Signup", now })
  if (objective.type !== "objective" || form.type !== "activity") throw Error()
  objective.data.planning = { plans: [{ id: id(10), title: "Event plan", revision: 0, particleIds: [form.id] }], proposals: [] }
  form.data.widget = { kind: "form", definition }
  return { ...emptyParticleGraph(scope.organizationId), particles: [objective, form] }
}
const result = bindResearch(JSON.stringify({ title: "Review signup", summary: "Rename the day question and remove email", questions: [], decisions: [], removeReferences: [], unfulfilled: [],
  formEdits: [{ referenceId: `particle:${id(2)}`, expectedRevision: 0, updates: [{ id: id(30), label: "Preferred day" }], additions: [], removals: [id(31)], order: null }],
  items: [{ key: "signup", kind: "reference", referenceId: `particle:${id(2)}`, title: "Signup", description: "", evidenceIds: [`particle:${id(2)}`], dependsOn: [] }],
}), [{ id: `particle:${id(2)}`, kind: "workspace", title: "Signup", href: "/workspace", revision: "0", checkedAt: now }],
{ organizationId: scope.organizationId, objectiveId: id(1), revision: 0, plan: { id: id(10), revision: 0 } }, id(71), undefined, new Map([[`particle:${id(2)}`, { expectedRevision: 0, definition }]]))
function App() {
  const [graph, setGraph] = useState<ParticleGraph>(() => JSON.parse(localStorage.getItem("form-graph") ?? JSON.stringify(initialGraph())))
  const [draft, setDraft] = useState<ReturnType<typeof createResearchDraft>>(() => JSON.parse(localStorage.getItem("form-draft") ?? JSON.stringify(createResearchDraft(result))))
  const [error, setError] = useState<string | null>(null), [owner, setOwner] = useState(true), [fail, setFail] = useState(false)
  const current = useRef(graph); current.current = graph
  const commit = async (operations: ParticleOperation[], runId?: string) => {
    if (fail) { setFail(false); setError("Simulated save failure. Draft retained."); return false }
    try {
      const before = current.current, stamp = new Date().toISOString()
      const prepared = await prepareAuthorizedParticleMutation({ input: { id: crypto.randomUUID(), workspaceId: scope.organizationId, baseRevision: before.revision, operations },
        workspaceId: scope.organizationId, canEdit: true, now: stamp, planningActor: { userId: scope.userId, isOrganizationOwner: owner }, authorizedResearch: runId ? { runId, objectiveId: id(1) } : undefined })
      if (!prepared.ok) throw Error(prepared.error)
      const next = prepared.value(before).graph
      current.current = next; localStorage.setItem("form-graph", JSON.stringify(next)); setGraph(next); setError(null); return true
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed"); return false }
  }
  const controls = { graph, canEdit: true, pending: false, error: null, getCurrentGraph: () => current.current, commit,
    planningAccess: { workspaceId: scope.organizationId, userId: scope.userId, isOrganizationOwner: owner, error: null },
    flow: { current: null }, select: () => true, focusCanvas: () => true, layout: { run: async () => true },
  } as unknown as PlanningControls
  const actions = useParticlePlans(scope, controls)
  const objective = graph.particles[0], form = graph.particles[1]
  if (objective.type !== "objective" || form.type !== "activity" || form.data.widget?.kind !== "form") throw Error()
  const proposal = objective.data.planning!.proposals.at(-1)
  return <main className="particle-ui mx-auto max-w-xl space-y-4 p-6">
    <p>Local fixture. Simulated generation and browser persistence; no provider or production connection.</p>
    <Button color="secondary" onClick={() => setOwner(!owner)}>{owner ? "Use member role" : "Use owner role"}</Button>
    <Button color="secondary" onClick={() => setFail(true)}>Fail next save</Button>
    <Button color="secondary" onClick={() => void commit([{ kind: "put_particle", expectedRevision: form.revision, particle: { ...form, title: "Manual change" } }])}>Concurrent manual edit</Button>
    {error && <p role="alert">{error}</p>}
    {!proposal && <><ResearchDraftEditor result={result} draft={draft} disabled={false} onChange={value => { setDraft(value); localStorage.setItem("form-draft", JSON.stringify(value)) }} />
      <ResearchReview result={applyResearchDraft(result, draft)} />
      <Button color="secondary" onClick={() => { try { void commit(researchPlanOperations(current.current, applyResearchDraft(result, draft), scope.userId, new Date().toISOString(), () => crypto.randomUUID()), result.runId) } catch (cause) { setError(String(cause)) } }}>Add proposal</Button></>}
    {proposal?.status === "pending" && <ParticlePlanBranch objective={objective} proposal={proposal} plan={planFromProposal(proposal)} controls={controls} actions={actions} userId={scope.userId} />}
    <section aria-label="Saved form"><h2>Saved form</h2><OrganizationFormBuilder definition={form.data.widget.definition} disabled onChange={() => undefined} /></section>
    <output data-testid="graph" hidden>{JSON.stringify(graph)}</output>
  </main>
}
createRoot(document.getElementById("root")!).render(<ReactFlowProvider><App /></ReactFlowProvider>)
