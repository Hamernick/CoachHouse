import { afterEach, describe, expect, it, vi } from "vitest"
import { materializeFormPatch, mergeReviewedForms, rebaseResearchFormDraft, type ResearchFormSource } from "@/features/workspace-ai/lib/research-form-edits"
import { bindResearch } from "@/features/workspace-ai/lib/research-contract"
import { createResearchDraft, applyResearchDraft } from "@/features/workspace-ai/lib/research-draft"
import { researchPrompt } from "@/features/workspace-ai/server/research-prompt"
import { researchProviderRequest, researchRequestFits } from "@/features/workspace-ai/server/research-provider-request"
import { runResearchProvider } from "@/features/workspace-ai/server/research-provider"
import { researchContextFingerprint } from "@/features/workspace-ai/server/research-dependencies"
import { withResearchEditableForms } from "@/features/workspace-ai/server/research-form-edit-context"
import { prepareResearchConversation } from "@/features/workspace-ai/server/research-conversation"
import { assertResearchSourcesAccessible } from "@/features/workspace-ai/server/research-result-access"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { researchPlanOperations } from "@/features/workspace-particles/lib/research-plan"
import { prepareAuthorizedParticleMutation } from "@/features/workspace-particles/lib/authorized-mutation"
import { proposalFormEditOperations } from "@/features/workspace-particles/lib/particle-plan-form-edits"
import { planFromProposal } from "@/features/workspace-particles/lib/particle-plan-schema"
import type { ParticleGraph, ParticleOperation } from "@/features/workspace-particles/types"
import type { FormDefinition } from "@/features/organization-forms"
import { graph, particle, batch, ID, WORKSPACE, NOW } from "./fixtures/particle-fixtures"

const mocks = vi.hoisted(() => ({ read: vi.fn(), run: vi.fn(), snapshot: vi.fn(), rpc: vi.fn(), draft: vi.fn(), provider: vi.fn() }))
vi.mock("openai", () => ({ default: class { responses = { create: mocks.provider } } }))
vi.mock("@/features/organization-forms/server", async importOriginal => ({ ...await importOriginal<typeof import("@/features/organization-forms/server")>(), runFormSource: mocks.read }))
vi.mock("@/features/ai-credits", () => ({ readAiRun: mocks.run }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: mocks.snapshot, researchRunSchema: { parse: (value: unknown) => value } }))
vi.mock("@/features/workspace-ai/server/research-output-draft", () => ({ readResearchOutputDraft: mocks.draft }))
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
const actor = { userId: ID(90), isOrganizationOwner: true }
const definition = (): FormDefinition => ({ questions: [
  { id: ID(30), type: "single_choice", label: "Day", required: true, options: ["Friday", "Saturday"], allowOther: true },
  { id: ID(31), type: "checkbox_grid", label: "Availability", required: false, rows: [{ id: ID(32), label: "Morning" }], columns: [{ id: ID(33), label: "Monday" }] },
] })
const patch = () => ({ referenceId: `particle:${ID(2)}`, expectedRevision: 0, updates: [{ id: ID(30), label: "Preferred day" }], additions: [], removals: [], order: null })
const formSource = () => ({ expectedRevision: 0, definition: definition() })
const source = { id: `particle:${ID(2)}`, kind: "workspace" as const, title: "Signup", href: "/workspace", revision: "0", checkedAt: NOW }
const target = { organizationId: WORKSPACE, objectiveId: ID(1), revision: 0, plan: { id: ID(10), revision: 0 } }
function fixture() {
  const objective = particle(1, "objective"), form = particle(2)
  if (objective.type !== "objective" || form.type !== "activity") throw Error()
  objective.data.planning = { plans: [{ id: ID(10), revision: 0, title: "Plan", particleIds: [ID(2), ID(3)], links: [{ source: ID(3), target: ID(2) }] }], proposals: [] }
  form.title = "Signup"; form.data.widget = { kind: "form", definition: definition() }
  return graph([objective, form, particle(3)])
}
function result() {
  return bindResearch(JSON.stringify({ title: "Revised plan", summary: "Adjust the question", questions: [], decisions: [], removeReferences: [], unfulfilled: [], formEdits: [patch()], items: [
    { key: "form", kind: "reference", title: "Signup", description: "", referenceId: source.id, evidenceIds: [source.id], dependsOn: [] },
  ] }), [source], target, ID(71), undefined, new Map([[source.id, formSource()]]))
}
function proposalOf(value: ParticleGraph) {
  const objective = value.particles[0]
  if (objective.type !== "objective") throw Error()
  return { objective, proposal: objective.data.planning!.proposals.at(-1)! }
}
async function write(before: ParticleGraph, operations: ParticleOperation[], owner = true, researchRunId?: string) {
  const prepared = await prepareAuthorizedParticleMutation({ input: batch(200 + before.revision, operations, before.revision), workspaceId: WORKSPACE,
    canEdit: true, now: NOW, planningActor: { ...actor, isOrganizationOwner: owner }, authorizedResearch: researchRunId ? { runId: researchRunId, objectiveId: ID(1) } : undefined })
  if (!prepared.ok) throw Error(prepared.error)
  return prepared.value(structuredClone(before)).graph
}
function review(before: ParticleGraph, status: "accepted" | "rejected" = "accepted"): ParticleOperation[] {
  const { objective, proposal } = proposalOf(before)
  return [{ kind: "put_particle", expectedRevision: objective.revision, particle: { ...objective, data: { ...objective.data, planning: {
    plans: status === "accepted" ? [planFromProposal(proposal)] : objective.data.planning!.plans,
    proposals: objective.data.planning!.proposals.map(value => value.id === proposal.id ? { ...value, status, reviewedBy: actor.userId, reviewedAt: NOW } : value),
  } } } }]
}
async function stage() {
  let id = 100
  return write(fixture(), researchPlanOperations(fixture(), result(), actor.userId, NOW, () => ID(id++)), false, ID(71))
}
const enable = () => { vi.stubEnv("WORKSPACE_AI_FORM_OUTPUTS", "1"); vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION", "1") }

describe("same-form question revisions", () => {
  it("retains omitted options, required state, grid axes, IDs, types and order", () => {
    const edit = materializeFormPatch(patch(), formSource())
    expect(edit.definition.questions[0]).toEqual({ ...definition().questions[0], label: "Preferred day" })
    expect(edit.definition.questions[1]).toEqual(definition().questions[1])
    expect(edit.before).toEqual(definition())
  })
  it("supports explicit additions/removals/reorder without silently removing a question", () => {
    const added = { id: ID(40), type: "email" as const, label: "Email", required: false }
    const edit = materializeFormPatch({ ...patch(), updates: [], additions: [added], removals: [ID(30)], order: [ID(40), ID(31)] }, formSource())
    expect(edit.definition.questions).toEqual([added, definition().questions[1]])
  })
  it.each(["foreign", "duplicate", "remove-update", "add-collision", "bad-order", "wrong-field", "stale"])("rejects %s patches", kind => {
    const value: Parameters<typeof materializeFormPatch>[0] = patch()
    if (kind === "foreign") value.updates[0].id = ID(88)
    if (kind === "duplicate") value.updates.push({ ...value.updates[0] })
    if (kind === "remove-update") value.removals = [ID(30)]
    if (kind === "add-collision") value.additions = [{ id: ID(30), type: "text", label: "Collision", required: false }]
    if (kind === "bad-order") value.order = [ID(30)]
    if (kind === "wrong-field") value.updates[0].rows = []
    if (kind === "stale") value.expectedRevision = 1
    expect(() => materializeFormPatch(value, formSource())).toThrow()
  })
  it("locks saved identity/revision/before snapshot while human edits survive draft reload", () => {
    const saved = result(), draft = createResearchDraft(saved)
    draft.formEdits![0].definition.questions[0].label = "Human wording"
    expect(applyResearchDraft(saved, JSON.parse(JSON.stringify(draft))).formEdits![0].definition.questions[0].label).toBe("Human wording")
    draft.formEdits![0].before.questions[0].label = "Forged original"
    expect(() => applyResearchDraft(saved, draft)).toThrow(/snapshot/)
    const bad = structuredClone(saved.formEdits!)
    bad[0].definition.questions[0] = { id: ID(30), type: "text", label: "Conversion", required: false }
    expect(() => mergeReviewedForms(saved.formEdits, bad)).toThrow(/types/)
  })
  it("preserves AI and human changes in an unadded continuation and rejects ID type resurrection", () => {
    const saved = result(), draft = createResearchDraft(saved)
    draft.formEdits![0].definition.questions[0].label = "Human reviewed day"
    const sources = new Map<string, ResearchFormSource>([[source.id, formSource()]])
    rebaseResearchFormDraft(sources, applyResearchDraft(saved, draft).formEdits!)
    const next = materializeFormPatch({ ...patch(), updates: [{ id: ID(31), label: "New availability" }] }, sources.get(source.id)!)
    expect(next.definition.questions[0].label).toBe("Human reviewed day")
    expect(next.definition.questions[1].label).toBe("New availability")
    expect(next.before).toEqual(definition())
    rebaseResearchFormDraft(sources, [{ ...next, definition: { questions: [next.definition.questions[1]] } }])
    expect(() => materializeFormPatch({ ...patch(), updates: [], additions: [{ id: ID(30), type: "text", label: "Recreated", required: false }] }, sources.get(source.id)!)).toThrow(/types/)
    const stale = new Map<string, ResearchFormSource>([[source.id, { ...formSource(), expectedRevision: 2 }]])
    expect(() => rebaseResearchFormDraft(stale, [next])).toThrow(/changed/)
  })
  it("retains unmentioned unadded form changes in a subsequent proposal", () => {
    const edit = result().formEdits![0]
    const sources = new Map<string, ResearchFormSource>([[source.id, { expectedRevision: 0, before: edit.before, definition: edit.definition }]])
    const next = bindResearch(JSON.stringify({ title: "Plan", summary: "Keep draft", questions: [], decisions: [], removeReferences: [], items: [] }), [source], target, ID(72), undefined, sources)
    expect(next.formEdits).toEqual([edit]); expect(next.items[0].referenceId).toBe(source.id)
  })
  it("loads the saved human draft into actual conversation preparation before binding a partial child", async () => {
    const saved = result(), draft = createResearchDraft(saved), value = fixture()
    draft.formEdits![0].definition.questions[0].label = "Saved human wording"
    const context = { graph: value, objective: value.particles[0], target, canvasId: null, user: { id: actor.userId }, editableForms: new Map<string, ResearchFormSource>([[source.id, formSource()]]) } as ResearchContext
    mocks.run.mockResolvedValue({ id: saved.runId, status: "succeeded", prompt: "Rename day", proposal: JSON.stringify(saved), target: { ...target, canvasId: null, userId: actor.userId, conversation: { id: saved.runId, parentId: null, turn: 1, draftRevision: 0 } } })
    mocks.snapshot.mockResolvedValue({ id: saved.runId, result: saved })
    mocks.rpc.mockResolvedValue({ data: [{ id: saved.runId, rootId: saved.runId, turn: 1, createdAt: NOW, status: "succeeded" }], error: null })
    mocks.draft.mockResolvedValue({ draft, revision: 4, attempted: false })
    const prepared = await prepareResearchConversation(context, { id: ID(72), target, prompt: "Change the availability label", skill: "planning", tariffVersion: "fixture", maximumCredits: 10, parentRunId: saved.runId }, {
      tools: { attachDocumentRetrieval: vi.fn(), sources: new Map(), execute: vi.fn(), revalidate: vi.fn().mockResolvedValue(true), dependencies: () => ({ version: 1, contextFingerprint: "a".repeat(64), records: [] }), evidence: () => [] }, records: [],
    })
    expect(prepared.link?.draftRevision).toBe(4)
    const child = materializeFormPatch({ ...patch(), updates: [{ id: ID(31), label: "Later question" }] }, context.editableForms!.get(source.id)!)
    expect(child.definition.questions[0].label).toBe("Saved human wording")
    expect(child.before).toEqual(definition())
    expect(researchContextFingerprint(context)).toBe(researchContextFingerprint({ ...context, editableForms: undefined }))
  })
  it("stages inertly, accepts atomically and reopens the same form preserving its identity and unrelated content", async () => {
    const before = fixture(), staged = await stage()
    expect(staged.particles.slice(1)).toEqual(before.particles.slice(1))
    expect(proposalOf(staged).proposal.links).toEqual(proposalOf(before).objective.data.planning!.plans[0].links)
    const accepted = await write(staged, [...proposalFormEditOperations(staged, proposalOf(staged).proposal), ...review(staged)])
    const reopened = JSON.parse(JSON.stringify(accepted)) as ParticleGraph
    expect(reopened.particles[1]).toMatchObject({ id: ID(2), title: "Signup", data: { widget: { definition: { questions: [{ label: "Preferred day" }, definition().questions[1]] } } } })
    expect(reopened.particles[2]).toEqual(before.particles[2])
  })
  it("rejects missing paired writes, member acceptance, wrong content and eager application", async () => {
    const staged = await stage(), formOps = proposalFormEditOperations(staged, proposalOf(staged).proposal)
    await expect(write(staged, review(staged))).rejects.toThrow(/exact reviewed/)
    await expect(write(staged, [...formOps, ...review(staged)], false)).rejects.toThrow(/owner/)
    await expect(write(staged, [...formOps, ...review(staged, "rejected")])).rejects.toThrow(/unchanged/)
    const operation = formOps[0]
    if (operation.kind === "put_particle") operation.particle.title = "Unreviewed title"
    await expect(write(staged, [...formOps, ...review(staged)])).rejects.toThrow(/exact reviewed/)
  })
  it("rejects concurrent manual saves and preserves a rejected source", async () => {
    const staged = await stage(), form = staged.particles[1]
    const changed = await write(staged, [{ kind: "put_particle", expectedRevision: form.revision, particle: { ...form, title: "Manual edit" } }])
    expect(() => proposalFormEditOperations(changed, proposalOf(changed).proposal)).toThrow(/changed/)
    const rejected = await write(changed, review(changed, "rejected"))
    expect(rejected.particles[1]).toEqual(changed.particles[1])
  })
  it("keeps prior edits when superseding a pending proposal", async () => {
    const staged = await stage(), { objective, proposal } = proposalOf(staged)
    const next = { ...result(), formEdits: [], runId: ID(72), target: { ...target, revision: objective.revision, proposalId: proposal.id } }
    let id = 110
    const revised = await write(staged, researchPlanOperations(staged, next, actor.userId, NOW, () => ID(id++)), false, next.runId)
    expect(proposalOf(revised).proposal.formEdits).toEqual(proposal.formEdits)
    expect(revised.particles[1]).toEqual(staged.particles[1])
  })
  it("returns exact acceptance retry after later manual edits without applying again", async () => {
    const staged = await stage()
    const prepared = await prepareAuthorizedParticleMutation({ input: batch(501, [...proposalFormEditOperations(staged, proposalOf(staged).proposal), ...review(staged)], staged.revision), workspaceId: WORKSPACE, canEdit: true, now: NOW, planningActor: actor })
    if (!prepared.ok) throw Error(prepared.error)
    const saved = prepared.value(structuredClone(staged)), form = saved.graph.particles[1]
    const later = await write(saved.graph, [{ kind: "put_particle", expectedRevision: form.revision, particle: { ...form, title: "Later edit" } }])
    const replay = prepared.value(later)
    expect(replay.replayed).toBe(true); expect(replay.graph).toEqual(later)
  })
  it("keeps a complete form and strict edit schema inside the unchanged request budget", () => {
    enable()
    const value = fixture()
    const context = { graph: value, objective: value.particles[0], target, user: { id: actor.userId }, editableForms: new Map([[source.id, formSource()]]) } as ResearchContext
    const prompt = researchPrompt(context, { target, prompt: "Rename Day to Preferred day", skill: "planning" })
    const config = { tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 1, webSearchMicrodollarsPerCall: 0, microdollarsPerCredit: 2000 }, maxRounds: 3, maxSearchCalls: 0, maxInputBytes: 20000, maxOutputTokens: 1500, maxCredits: 20, maxCost: 40000 }
    const request = researchProviderRequest(config, [{ role: "user", content: prompt }])
    expect(JSON.stringify(request.text)).toContain("formEdits")
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThanOrEqual(20000)
    expect(researchRequestFits(request, 20000)).toBe(true)
    const oversized = researchProviderRequest(config, [{ role: "user", content: prompt + " ".repeat(20000) }])
    expect(researchRequestFits(oversized, 20000)).toBe(false)
    const ordinaryPrompt = researchPrompt(context, { target, prompt: "Read a Drive source", skill: "research" })
    const ordinary = researchProviderRequest(config, [{ role: "user", content: ordinaryPrompt }])
    expect(ordinary.tools?.length).toBeGreaterThan(0)
    expect(JSON.stringify(ordinary.text)).not.toContain("formEdits")
    const withoutForms = researchProviderRequest(config, [{ role: "user", content: researchPrompt({ ...context, editableForms: undefined }, { target, prompt: "Read a Drive source", skill: "research" }) }])
    expect(ordinary.tools).toEqual(withoutForms.tools)
    expect(ordinary).toEqual(withoutForms)
    const external = researchProviderRequest(config, [{ role: "user", content: researchPrompt(context, { target, prompt: "Update form questions using a Drive file", skill: "research" }) }])
    expect(external.tools).toEqual(ordinary.tools)
    process.stdout.write(`P03 request bytes=${Buffer.byteLength(JSON.stringify(request))}; form tools=${request.tools?.length}; normal tools=${ordinary.tools?.length}\n`)
  })
  it.each(["allowed", "denied", "duplicate", "projected", "changed"])("uses actual editor ACL and complete single occurrence: %s", async kind => {
    enable()
    const value = fixture(), form = value.particles[1]
    const state = { particleGraph: value, ...(kind === "duplicate" ? { workspaceCatalog: { entries: [{ state: { particleGraph: graph([form]) } }] } } : {}) }
    const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { state }, error: kind === "projected" ? { code: "42501" } : null }) }
    mocks.read.mockResolvedValue({ formId: ID(2), revision: "a".repeat(64), title: kind === "changed" ? "Changed" : "Signup", description: "", definition: definition() })
    if (kind === "denied") mocks.read.mockRejectedValue(new Error("Denied"))
    const context = { graph: value, objective: value.particles[0], target, user: { id: actor.userId }, supabase: { from: () => chain } } as unknown as ResearchContext
    const eligible = await withResearchEditableForms(context)
    expect(eligible.editableForms?.size).toBe(kind === "allowed" ? 1 : 0)
    if (kind === "duplicate" || kind === "projected") expect(mocks.read).not.toHaveBeenCalled()
  })
  it("rechecks current editor ACL before any provider dispatch", async () => {
    enable()
    const value = fixture()
    const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { state: { particleGraph: value } }, error: null }) }
    mocks.read.mockRejectedValue(new Error("Revoked"))
    const context = { graph: value, objective: value.particles[0], target, user: { id: actor.userId }, supabase: { from: () => chain }, editableForms: new Map([[source.id, formSource()]]) } as unknown as ResearchContext
    const outcome = await runResearchProvider({ context,
      request: { id: ID(71), target, prompt: "Rename the Day question", skill: "planning", tariffVersion: "fixture", maximumCredits: 20 },
      config: { tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 1, webSearchMicrodollarsPerCall: 0, microdollarsPerCredit: 2000 }, maxRounds: 3, maxSearchCalls: 0, maxInputBytes: 20000, maxOutputTokens: 1500, maxCredits: 20, maxCost: 40000 },
      preparedContext: { tools: { attachDocumentRetrieval: vi.fn(), sources: new Map(), execute: vi.fn(), revalidate: vi.fn().mockResolvedValue(true), dependencies: () => ({ version: 1, contextFingerprint: "a".repeat(64), records: [] }), evidence: () => [] }, records: [] },
      onResponse: async () => undefined, isCanceled: async () => false,
    })
    expect(outcome.result).toBeNull(); expect(mocks.provider).not.toHaveBeenCalled()
  })
  it("withholds historical definitions after editor revocation without requiring old source equality", async () => {
    const value = fixture()
    const context = { graph: value, objective: value.particles[0], target, user: { id: actor.userId } } as ResearchContext
    const saved = { ...result(), sources: [], dependencies: { version: 1 as const, contextFingerprint: "a".repeat(64), records: [] } }
    mocks.read.mockResolvedValue({ definition: { questions: [] }, revision: "new current source" })
    await expect(assertResearchSourcesAccessible(context, saved, "history")).resolves.toBeUndefined()
    expect(mocks.read).toHaveBeenCalledWith(actor.userId, { action: "read_form_source", organizationId: WORKSPACE, formId: ID(2) })
    mocks.read.mockRejectedValue(new Error("Private revocation details"))
    await expect(assertResearchSourcesAccessible(context, saved, "history")).rejects.toMatchObject({ code: "verification_unavailable" })
  })
  it("offers both complete form identities and edits the second without changing the first", async () => {
    enable()
    const value = fixture(), second = value.particles[2]
    if (second.type !== "activity") throw Error()
    second.title = "Second form"; second.data.widget = { kind: "form", definition: definition() }
    const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { state: { particleGraph: value } }, error: null }) }
    mocks.read.mockImplementation((_actor, command) => ({ formId: command.formId, revision: "a".repeat(64), title: command.formId === ID(2) ? "Signup" : "Second form", description: "", definition: definition() }))
    const context = { graph: value, objective: value.particles[0], target, user: { id: actor.userId }, supabase: { from: () => chain } } as unknown as ResearchContext
    const eligible = await withResearchEditableForms(context)
    expect([...eligible.editableForms!.keys()]).toEqual([source.id, `particle:${ID(3)}`])
    const research = result()
    research.items[0].referenceId = `particle:${ID(3)}`; research.items[0].evidenceIds = [`particle:${ID(3)}`]
    research.sources = [{ ...source, id: `particle:${ID(3)}` }]
    research.formEdits = [materializeFormPatch({ ...patch(), referenceId: `particle:${ID(3)}` }, eligible.editableForms!.get(`particle:${ID(3)}`)!)]
    let id = 100
    const staged = await write(value, researchPlanOperations(value, research, actor.userId, NOW, () => ID(id++)), false, research.runId)
    const accepted = await write(staged, [...proposalFormEditOperations(staged, proposalOf(staged).proposal), ...review(staged)])
    expect(accepted.particles[1]).toEqual(value.particles[1])
    expect(accepted.particles[2]).toMatchObject({ data: { widget: { definition: { questions: [{ label: "Preferred day" }, definition().questions[1]] } } } })
  })
})
