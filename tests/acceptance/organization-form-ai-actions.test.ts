import { beforeEach, describe, expect, it, vi } from "vitest"
import { createHash } from "node:crypto"
const ports = vi.hoisted(() => ({ rpc: vi.fn(), actor: vi.fn(), ledger: vi.fn(), provider: vi.fn(), reserve: vi.fn(), settle: vi.fn(), load: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: ports.actor }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: ports.rpc }) }))
vi.mock("@/features/ai-credits", async () => ({ readAiRun: ports.ledger, reserveAiRun: ports.reserve, settleAiRun: ports.settle,
  cancelAiRun: (await import("@/features/ai-credits/server/accounting")).cancelAiRun }))
vi.mock("@/features/workspace-ai/server/research-provider", () => ({ runResearchProvider: ports.provider }))
vi.mock("@/features/workspace-ai/server/knowledge-records", async original => ({ ...await original<typeof import("@/features/workspace-ai/server/knowledge-records")>(), knowledgeLoader: () => ports.load }))
import { emptyParticleGraph } from "@/features/workspace-particles"
import { organizationFormLifecycleFixture, formFixtureId as id } from "../fixtures/organization-form-lifecycle"
import { loadResearchContext } from "@/features/workspace-ai/server/research-context"
import { researchContextFingerprint } from "@/features/workspace-ai/server/research-dependencies"
import { bindResearchFormResponse, researchFormCommand } from "@/features/workspace-ai/lib/research-contract"
import { createResearchFormDraft, applyResearchFormDraft } from "@/features/workspace-ai/lib/research-draft"
import { researchFormDraftCheckpointSchema, researchFormDraftWriteSchema, sameResearchDraft } from "@/features/workspace-ai/lib/research-draft-checkpoint"
import { researchFormRunSchema, readResearchFormRun } from "@/features/workspace-ai/server/research-run"
import { applyResearchForm } from "@/features/workspace-ai/server/research-application"
import { readWorkspaceResearchForm, applyWorkspaceResearchForm } from "@/features/workspace-ai/research-source-actions"
import { accessWorkspaceResearchFormDraft } from "@/features/workspace-ai/research-draft-actions"
import { stopWorkspaceResearchForm } from "@/features/workspace-ai/research-actions"
import { formSourceCommandSchema, type FormSource } from "@/features/organization-forms"
import type { ResearchFormProposal, ResearchFormTarget } from "@/features/workspace-ai/research-types"

const fixture = organizationFormLifecycleFixture(), org = fixture.actors.organizationId, actor = fixture.actors.creatorId
const createTarget = { schemaVersion: 2 as const, mode: "create_form" as const, organizationId: org, canvasId: null }
const editTarget = { ...createTarget, mode: "edit_form" as const, source: fixture.standalone.reference, sourceRevision: fixture.standalone.source.revision }
const content = fixture.partialEdit.before
let saved: ResearchFormProposal, run: ReturnType<typeof researchFormRunSchema.parse>
let checkpoint: ReturnType<typeof researchFormDraftCheckpointSchema.parse>, source: FormSource | null
let boardMissing: boolean
let deleted: boolean, denied: boolean, failWrite: "before" | "after" | null, oldSql: boolean
let operation: { command: unknown; receipt: typeof fixture.standalone.created } | null
const writes = () => ports.rpc.mock.calls.filter(([name, args]) => name === "organization_form_source_command" && args.p_command.action !== "read_form_source")
const request = () => ({ runId: run.id, target: saved.target, revision: checkpoint.revision, editId: id(101), draft: createResearchFormDraft(saved) })

/** Controlled RPC responses exercise production application/context/domain code.
 * This fixture is NOT proof of PostgreSQL locks, authority or persistence. P01's
 * real database suite must verify the same lifecycle and deletion/apply race. */
async function seed(target: ResearchFormTarget = createTarget) {
  source = target.mode === "edit_form" ? structuredClone(fixture.standalone.source) : null
  const context = await loadResearchContext(target)
  saved = bindResearchFormResponse({ responseKind: "proposal", title: "Review form", summary: "Review requested changes", evidenceIds: [], unfulfilled: [],
    ...(target.mode === "create_form" ? { content } : { patch: fixture.partialEdit.patch }) }, {
    target, runId: id(100), createFormId: fixture.standalone.source.formId, source: source ?? undefined, sources: [],
    dependencies: { version: 1, contextFingerprint: researchContextFingerprint(context), records: [] },
  }) as ResearchFormProposal
  run = researchFormRunSchema.parse({ id: id(100), status: "succeeded", proposal: JSON.stringify(saved), charged_credits: 2, cancel_requested_at: null,
    target: { ...target, kind: "particle_research", userId: actor, conversation: { id: id(100), parentId: null, turn: 1, draftRevision: 0 } } })
  ports.ledger.mockImplementation(async () => structuredClone(run))
}
beforeEach(async () => {
  vi.resetAllMocks(); vi.unstubAllEnvs()
  boardMissing = false; deleted = false; denied = false; failWrite = null; oldSql = false; operation = null
  checkpoint = { revision: 0, draft: null, attempted: false, application: null }
  ports.load.mockResolvedValue([])
  const raw = vi.fn(() => { throw new Error("No raw board/source fallback") })
  ports.actor.mockResolvedValue({ user: { id: actor }, activeOrg: { orgId: org, role: "owner" }, supabase: { from: raw, rpc: ports.rpc } })
  ports.rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
    const task = (async () => {
      if (name === "read_workspace_canvas_projection") return { data: boardMissing ? null : { state: { particleGraph: emptyParticleGraph(org) } }, error: null }
      if (name === "read_workspace_particle_ai_files" || name === "read_workspace_particle_ai_documents") return { data: [], error: null }
      if (name === "manage_workspace_research_conversation") return { data: { deleted }, error: null }
      if (name === "cancel_workspace_ai_run") return { data: true, error: null }
      if (name === "access_workspace_research_draft") {
        if (deleted || (denied && (saved.target.mode === "edit_form" || operation))) return { data: null, error: { code: "42501" } }
        expect(args.p_actor_id).toBe(actor)
        expect(args.p_base).toBe(createHash("sha256").update(JSON.stringify(saved)).digest("hex"))
        if (oldSql) return { data: { revision: 0, draft: null, attempted: false }, error: null }
        if (args.p_edit_id !== null) {
          const write = researchFormDraftWriteSchema.parse({ revision: args.p_revision, editId: args.p_edit_id, draft: args.p_draft, attempted: args.p_attempted })
          if (write.revision !== checkpoint.revision || (checkpoint.attempted && (!write.attempted || !sameResearchDraft(write.draft, checkpoint.draft))))
            return { data: null, error: { code: "40001" } }
          checkpoint = { revision: checkpoint.revision + 1, draft: write.draft, attempted: write.attempted, application: null }
        }
        return { data: { ...checkpoint, application: operation?.receipt ?? null }, error: null }
      }
      if (name === "organization_form_source_command") {
        expect(args.p_actor_id).toBe(actor)
        const command = formSourceCommandSchema.parse(args.p_command)
        if (denied) return { data: null, error: { code: "42501" } }
        if (command.action === "read_form_source") return { data: source, error: null }
        if (command.action !== "create_form_source" && command.action !== "save_form_source") throw new Error("Unexpected lifecycle write")
        expect(checkpoint.attempted).toBe(true)
        if (failWrite === "before") throw new Error("private transport failure")
        if (!operation) {
          source = { ...command.content, formId: saved.formId, revision: "b".repeat(64) }
          operation = { command: structuredClone(command), receipt: { formId: source.formId, operationId: command.operationId, revision: source.revision } }
        } else expect(command).toEqual(operation.command)
        if (failWrite === "after") throw new Error("private transport failure after commit")
        return { data: operation.receipt, error: null }
      }
      throw new Error(`Unexpected RPC ${name}`)
    })()
    return Object.assign(task, { abortSignal: () => task })
  })
  await seed()
})

describe("standalone form AI production paths with controlled RPCs", () => {
  it("creates independently when the default chat has no persisted board, and reloads without another write", async () => {
    boardMissing = true
    const context = await loadResearchContext(createTarget)
    expect(context.graph.particles).toEqual([])
    expect((await applyResearchForm(request())).applicability).toBe("already_applied")
    expect(operation?.command).not.toHaveProperty("originCanvasId")
    expect((await readResearchFormRun(run.id, createTarget)).applicability).toBe("already_applied")
    await applyResearchForm(request())
    expect(writes()).toHaveLength(1)
    await expect(loadResearchContext({ ...createTarget, canvasId: id(200) })).rejects.toThrow()
  })
  it("loads empty-canvas create and unplaced edit context without an objective or plan", async () => {
    const create = await loadResearchContext(createTarget)
    expect(create.graph.particles).toEqual([]); expect(create.objective).toBeUndefined()
    expect(create.formSource).toBeUndefined(); expect(writes()).toHaveLength(0)
    await seed(editTarget)
    expect((await loadResearchContext(editTarget)).formSource).toEqual(fixture.standalone.source)
    expect(ports.rpc).toHaveBeenCalledWith("organization_form_source_command", { p_actor_id: actor, p_command: { action: "read_form_source", organizationId: org, formId: editTarget.source.id } })
  })
  it("requires source authority independently of canvas access and checks source revision", async () => {
    await seed(editTarget); denied = true
    await expect(loadResearchContext(editTarget)).rejects.toThrow(/editing is unavailable/)
    denied = false; source = fixture.stale.currentSource
    await expect(loadResearchContext(editTarget)).rejects.toThrow(/form changed/)
    expect((await loadResearchContext(editTarget, false)).formSource).toEqual(source)
    await expect(applyResearchForm(request())).rejects.toMatchObject({ code: "sources_changed" })
    expect(writes()).toHaveLength(0)
  })
  it("pins reviewed content, dispatches one canonical create, and reloads without a write or charge", async () => {
    const input = request()
    if (input.draft.mode !== "create_form") throw new Error("fixture")
    input.draft.content.title = "Reviewed title"
    expect((await readResearchFormRun(run.id, createTarget)).applicability).toBe("review_required")
    expect(writes()).toHaveLength(0)
    expect(await applyResearchForm(input)).toMatchObject({ applicability: "already_applied", result: null, credits: 2, appliedSource: { source: fixture.standalone.reference, sourceRevision: "b".repeat(64) } })
    expect(operation?.command).toEqual(researchFormCommand(applyResearchFormDraft(saved, input.draft)))
    expect(source?.title).toBe("Reviewed title")
    expect(await readResearchFormRun(run.id, createTarget)).toMatchObject({ applicability: "already_applied" })
    await applyResearchForm(input)
    expect(writes()).toHaveLength(1)
    expect(ports.reserve).not.toHaveBeenCalled(); expect(ports.settle).not.toHaveBeenCalled(); expect(ports.provider).not.toHaveBeenCalled()
  })
  it("applies only the explicit edit patch and preserves omitted questions/metadata", async () => {
    await seed(editTarget)
    expect(await applyResearchForm(request())).toMatchObject({ applicability: "already_applied" })
    expect(source).toMatchObject({ title: content.title, description: content.description, definition: { questions: [{ ...content.definition.questions[0], label: "Full name" }, content.definition.questions[1]] } })
    expect(operation?.command).toMatchObject({ action: "save_form_source", expectedRevision: editTarget.sourceRevision, operationId: run.id })
    expect((await readResearchFormRun(run.id, editTarget)).applicability).toBe("already_applied")
    expect(writes()).toHaveLength(1)
  })
  it("saves incomplete private recovery but refuses to execute it or accept supplied identities", async () => {
    const draft = createResearchFormDraft(saved)
    if (draft.mode !== "create_form") throw new Error("fixture")
    draft.content.title = ""
    expect(await accessWorkspaceResearchFormDraft(run.id, createTarget, { revision: 0, editId: id(102), draft, attempted: false })).toMatchObject({ checkpoint: { draft, revision: 1 } })
    await expect(applyResearchForm({ ...request(), draft })).rejects.toThrow()
    await expect(applyResearchForm({ ...request(), formId: id(999) })).rejects.toThrow()
    expect(writes()).toHaveLength(0)
  })
  it("rejects stale draft CAS before any source write", async () => {
    checkpoint.revision = 2
    await expect(applyResearchForm({ ...request(), revision: 1 })).rejects.toThrow()
    expect(writes()).toHaveLength(0); expect(checkpoint.attempted).toBe(false)
  })
  it("recovers an uncertain committed write through receipt readback without replay", async () => {
    failWrite = "after"
    const answer = await applyWorkspaceResearchForm(request())
    expect(answer).toHaveProperty("error"); expect(JSON.stringify(answer)).not.toContain("private transport")
    expect(checkpoint.attempted).toBe(true); expect(source).not.toBeNull()
    failWrite = null
    expect(await readWorkspaceResearchForm({ runId: run.id, target: createTarget })).toMatchObject({ run: { applicability: "already_applied" } })
    expect(writes()).toHaveLength(1)
  })
  it("preserves an unconfirmed attempt, forbids discard/change, and retries only explicitly", async () => {
    failWrite = "before"
    const input = request()
    await expect(applyResearchForm(input)).rejects.toMatchObject({ uncertain: true })
    expect(checkpoint.attempted).toBe(true); expect(source).toBeNull()
    expect((await readResearchFormRun(run.id, createTarget)).applicability).toBe("review_required")
    expect(writes()).toHaveLength(1)
    expect(await accessWorkspaceResearchFormDraft(run.id, createTarget, { revision: checkpoint.revision, editId: id(103), draft: null, attempted: false })).toHaveProperty("error")
    const changed = request()
    if (changed.draft.mode !== "create_form") throw new Error("fixture")
    changed.draft.content.title = "Different request"
    await expect(applyResearchForm(changed)).rejects.toThrow(/exact saved/)
    failWrite = null
    await applyResearchForm({ ...input, revision: checkpoint.revision, editId: id(104) })
    expect(writes()).toHaveLength(2)
    expect(writes()[0][1].p_command).toEqual(writes()[1][1].p_command)
  })
  it("withholds applied-create receipts and drafts after source revocation", async () => {
    await applyResearchForm(request()); denied = true
    expect(await readWorkspaceResearchForm({ runId: run.id, target: createTarget })).toHaveProperty("error")
    expect(await accessWorkspaceResearchFormDraft(run.id, createTarget)).toHaveProperty("error")
    expect(await applyWorkspaceResearchForm(request())).toHaveProperty("error")
    expect(writes()).toHaveLength(1)
  })
  it("denies deleted chat reads/apply and leaves an already-saved form intact", async () => {
    await applyResearchForm(request())
    const persisted = structuredClone(source); deleted = true
    expect(await readWorkspaceResearchForm({ runId: run.id, target: createTarget })).toHaveProperty("error")
    expect(await applyWorkspaceResearchForm(request())).toHaveProperty("error")
    expect(source).toEqual(persisted); expect(writes()).toHaveLength(1)
  })
  it("fails closed against old draft SQL and mismatched operation receipts", async () => {
    oldSql = true
    await expect(readResearchFormRun(run.id, createTarget)).rejects.toThrow()
    oldSql = false; await applyResearchForm(request())
    operation!.receipt.operationId = id(999)
    await expect(readResearchFormRun(run.id, createTarget)).rejects.toThrow()
    expect(writes()).toHaveLength(1)
  })
  it("rechecks uncited private dependencies and never returns their derived proposal on denial", async () => {
    saved.dependencies.records = [{ id: "file:observed", kind: "document", fingerprint: "c".repeat(64) }]
    run.proposal = JSON.stringify(saved)
    expect(await readWorkspaceResearchForm({ runId: run.id, target: createTarget })).toHaveProperty("error")
    expect(await applyWorkspaceResearchForm(request())).toHaveProperty("error")
    expect(ports.load).toHaveBeenCalled(); expect(writes()).toHaveLength(0)
  })
  it.each(["failed", "canceled", "running", "reconciling"] as const)("cannot apply a %s run or promote its provisional proposal", async status => {
    run.status = status
    expect(await readResearchFormRun(run.id, createTarget)).toMatchObject({ result: null, applicability: "unavailable" })
    await expect(applyResearchForm(request())).rejects.toThrow()
    expect(writes()).toHaveLength(0)
  })
  it("rejects a foreign actor/target binding before draft disclosure or application", async () => {
    run.target.userId = fixture.actors.foreignActorId
    expect(await readWorkspaceResearchForm({ runId: run.id, target: createTarget })).toHaveProperty("error")
    expect(ports.rpc.mock.calls.some(([name]) => name === "access_workspace_research_draft")).toBe(false)
    expect(writes()).toHaveLength(0)
  })
  it("requests stop through actor-bound accounting without reading a revoked source or chat", async () => {
    await seed(editTarget); denied = true; deleted = true
    ports.rpc.mockClear(); ports.ledger.mockClear()
    expect(await stopWorkspaceResearchForm({ runId: run.id, target: editTarget })).toEqual({ ok: true, requested: true })
    expect(ports.rpc.mock.calls).toEqual([["cancel_workspace_ai_run", { p_id: run.id, p_org_id: org, p_actor_id: actor }]])
    expect(ports.ledger).not.toHaveBeenCalled(); expect(ports.settle).not.toHaveBeenCalled()
    expect(await stopWorkspaceResearchForm({ runId: run.id, target: { ...createTarget, organizationId: id(999) } })).toHaveProperty("error")
    expect(ports.rpc).toHaveBeenCalledTimes(1)
  })
})
