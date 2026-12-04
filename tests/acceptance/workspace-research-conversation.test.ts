import { beforeEach, expect, it, vi } from "vitest"
import { ID, WORKSPACE, graph, particle } from "./fixtures/particle-fixtures"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ResearchDependencies, ResearchRequest, ResearchResult, ResearchSource } from "@/features/workspace-ai/research-types"
import { mergeConversationDependencies } from "@/features/workspace-ai/lib/research-conversation"
const mocks = vi.hoisted(() => ({ canvas: vi.fn(), read: vi.fn(), snapshot: vi.fn(), rpc: vi.fn(), draft: vi.fn(), access: vi.fn(), context: vi.fn() }))
vi.mock("@/features/ai-credits", async () => ({ readAiRun: mocks.read, priceAiUsage: (await import("@/features/ai-credits/lib")).priceAiUsage }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: (name: string, args: unknown) => name === "read_workspace_canvas_projection" ? mocks.canvas(args) : mocks.rpc(name, args) }) }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: mocks.snapshot, researchRunSchema: { parse: (value: unknown) => value } }))
vi.mock("@/features/workspace-ai/server/research-output-draft", () => ({ readResearchOutputDraft: mocks.draft }))
vi.mock("@/features/workspace-ai/server/research-result-access", () => ({ assertResearchSourcesAccessible: mocks.access, assertResearchProvenance: vi.fn() }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
import { readChatThread } from "@/features/workspace-ai/server/chatkit-history"
import { prepareResearchConversation } from "@/features/workspace-ai/server/research-conversation"
import { getWorkspaceConversation, updateWorkspaceConversation, prepareWorkspaceConversationTurn } from "@/features/workspace-ai/conversation-actions"
import { createResearchDraft } from "@/features/workspace-ai/lib/research-draft"
const target = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
const context = { target, canvasId: null, user: { id: ID(90) }, graph: graph([]) } as ResearchContext
const dependencies: ResearchDependencies = { version: 1, contextFingerprint: "a".repeat(64), records: [] }
const result: ResearchResult = { target, runId: ID(1), title: "Garden", summary: "Prepare the garden", questions: [], decisions: [], sources: [], dependencies,
  items: [{ key: "first", title: "Prepare garden", kind: "note", description: "Start small", referenceId: null, evidenceIds: [], dependsOn: [] }] }
const request: ResearchRequest = { id: ID(2), target, prompt: "Use one raised bed", skill: "planning", tariffVersion: "fixture", maximumCredits: 10, parentRunId: ID(1) }
const tools = () => ({ attachDocumentRetrieval: vi.fn(), sources: new Map(), execute: vi.fn(), revalidate: vi.fn().mockResolvedValue(true), dependencies: () => dependencies, evidence: () => [] })
beforeEach(() => {
  vi.clearAllMocks()
  mocks.canvas.mockReset().mockResolvedValue({ data: { state: {} }, error: null })
  mocks.snapshot.mockResolvedValue({ id: ID(1), result })
  mocks.read.mockResolvedValue({ id: ID(1), status: "succeeded", prompt: "Plan a garden", proposal: JSON.stringify(result), conversation_messages: [{ id: `${ID(1)}:user`, role: "user", parts: [{ type: "text", text: "Plan a garden" }] }, { id: `${ID(1)}:assistant`, role: "assistant", parts: [{ type: "text", text: result.summary }, { type: "data-plan", data: { runId: ID(1), title: result.title } }] }], target: { ...target, userId: ID(90), conversation: { id: ID(1), parentId: null, turn: 1, draftRevision: 0 } } })
  mocks.rpc.mockImplementation(async (name: string) => name === "manage_workspace_research_conversation" ? { data: { deleted: false } } : { data: [{ id: ID(1), rootId: ID(1), turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "succeeded" }] })
  mocks.draft.mockResolvedValue({ draft: null, revision: 0, attempted: false })
  mocks.context.mockResolvedValue(context)
  mocks.access.mockResolvedValue(undefined)
})
it("uses server-owned prompts and the saved human draft; binds its exact revision", async () => {
  const draft = createResearchDraft(result); draft.items[0].title = "Keep the donated bed"
  mocks.draft.mockResolvedValue({ draft, revision: 4, attempted: false })
  const prepared = await prepareResearchConversation(context, request, { tools: tools(), records: [] })
  expect(prepared.link).toEqual({ id: ID(1), parentId: ID(1), turn: 2, draftRevision: 4 })
  expect(JSON.stringify(prepared.prepared.records)).toContain("Plan a garden")
  expect(JSON.stringify(prepared.prepared.records)).toContain("Keep the donated bed")
  expect(mocks.snapshot).toHaveBeenCalledWith(ID(1), target)
  await prepared.prepared.tools.revalidate()
  expect(mocks.access).toHaveBeenCalledWith(context, result)
})
it("rejects a stale parent before reserving or sending anything", async () => {
  mocks.rpc.mockResolvedValue({ data: [
    { id: ID(1), rootId: ID(1), turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "succeeded" },
    { id: ID(3), rootId: ID(1), turn: 2, createdAt: "2026-11-05T12:01:00Z", status: "succeeded" },
  ] })
  await expect(prepareResearchConversation(context, request, { tools: tools(), records: [] })).rejects.toMatchObject({ code: "conversation_changed" })
})
it("refuses continuation once application has started", async () => {
  mocks.draft.mockResolvedValue({ draft: createResearchDraft(result), revision: 1, attempted: true })
  await expect(prepareResearchConversation(context, request, { tools: tools(), records: [] })).rejects.toMatchObject({ code: "conversation_changed" })
})
it("reconstructs the same parent for an exact run retry, without including the retry's own answer", async () => {
  mocks.rpc.mockResolvedValue({ data: [
    { id: ID(1), rootId: ID(1), turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "succeeded" },
    { id: request.id, rootId: ID(1), turn: 2, createdAt: "2026-11-05T12:01:00Z", status: "succeeded" },
  ] })
  const prepared = await prepareResearchConversation(context, request, { tools: tools(), records: [] })
  expect(prepared.link?.turn).toBe(2)
  expect(mocks.snapshot).toHaveBeenCalledTimes(1)
})
it("revoked inherited sources fail closed at every provider recheck", async () => {
  const prepared = await prepareResearchConversation(context, request, { tools: tools(), records: [] })
  mocks.access.mockRejectedValue(new Error("Revoked"))
  await expect(prepared.prepared.tools.revalidate()).rejects.toThrow("Revoked")
})
it("retains uncited detail dependencies when a later turn sees only metadata", () => {
  const record = { id: `document:${ID(3)}`, kind: "document" as const, fingerprint: "b".repeat(64), detailFingerprint: "c".repeat(64) }
  const merged = mergeConversationDependencies([{ ...dependencies, records: [record] }, { ...dependencies, records: [{ id: record.id, kind: record.kind, fingerprint: record.fingerprint }] }])
  expect(merged.records).toEqual([record])
  expect(() => mergeConversationDependencies([dependencies, { ...dependencies, contextFingerprint: "d".repeat(64) }])).toThrow("changed")
})

it("returns authorized saved references and withholds revoked derived history", async () => {
  const saved = savedContext()
  saved.graph.particles[0].title = "Renamed on the board"
  mocks.context.mockResolvedValue(saved)
  // Proposal recovery may be stale; history still uses persisted messages.
  mocks.snapshot.mockRejectedValue(new Error("Stale proposal"))
  const response = await getWorkspaceConversation(target, ID(1))
  expect(response.turns?.[0].savedPlan).toEqual({ id: ID(8), title: "Renamed on the board", description: null })
  expect(response.turns?.[0].messages?.[0].id).toBe(`${ID(1)}:user`)
  expect(response.turns?.[0].summary).toBe("Prepare the garden")
  expect(mocks.access).toHaveBeenCalledWith(saved, result, "history")
  mocks.access.mockRejectedValue(new Error("Revoked"))
  const revoked = await getWorkspaceConversation(target, ID(1))
  expect(revoked.turns?.[0]).toMatchObject({ unavailable: true, prompt: "" })
  expect(revoked.turns?.[0].savedPlan).toBeUndefined()
  expect(revoked.turns?.[0].messages).toBeUndefined()
})

it("restores managed answers through the real stored-run parser without relaxing scope or source checks", async () => {
  const actual = await vi.importActual<typeof import("@/features/workspace-ai/server/research-run")>("@/features/workspace-ai/server/research-run")
  const mocked = await import("@/features/workspace-ai/server/research-run")
  const parser = vi.spyOn(mocked.researchRunSchema, "parse").mockImplementation(actual.researchRunSchema.parse)
  try {
    const raw = await mocks.read()
    const answer = { ...result, responseKind: "answer", title: "Answer", items: [] }
    const managed = { ...raw, charged_credits: 0, cancel_requested_at: null,
      target: { ...raw.target, kind: "particle_research", runtime: "managed_chat" }, proposal: JSON.stringify(answer),
      conversation_messages: [raw.conversation_messages[0], { id: `${ID(1)}:assistant`, role: "assistant", parts: [
        { type: "text", text: answer.summary }, { type: "data-reply", data: { runId: ID(1), title: answer.title, kind: "answer" } },
      ] }],
    }
    mocks.read.mockResolvedValue(managed)
    expect((await getWorkspaceConversation(target, ID(1))).turns?.[0]).toMatchObject({
      prompt: "Plan a garden", summary: answer.summary, unavailable: false, managedChat: true,
    })
    expect(mocks.access).toHaveBeenCalledWith(context, answer, "history")
    expect(actual.researchRunSchema.safeParse({ ...managed, target: { ...managed.target, runtime: "unknown" } }).success).toBe(false)
    expect(actual.researchRunSchema.safeParse({ ...managed, target: { ...managed.target, mode: undefined, objectiveId: ID(8) } }).success).toBe(false)
    const { runtime: _runtime, ...legacyTarget } = managed.target
    expect(actual.researchRunSchema.safeParse({ ...managed, target: legacyTarget }).success).toBe(true)
    const { newObjectiveTargetSchema } = await import("@/features/workspace-ai/research-types")
    expect(newObjectiveTargetSchema.safeParse({ ...target, runtime: "managed_chat" }).success).toBe(false)
    for (const changed of [{ userId: ID(91) }, { canvasId: ID(7) }, { organizationId: ID(99) }]) {
      mocks.read.mockResolvedValue({ ...managed, target: { ...managed.target, ...changed } })
      expect((await getWorkspaceConversation(target, ID(1))).turns?.[0]).toMatchObject({ unavailable: true, prompt: "", summary: null })
    }
    mocks.read.mockResolvedValue(managed)
    mocks.access.mockRejectedValue(new Error("Revoked source"))
    const denied = (await getWorkspaceConversation(target, ID(1))).turns?.[0]
    expect(denied).toMatchObject({ unavailable: true, prompt: "", summary: null })
    expect(denied?.messages).toBeUndefined()
  } finally { parser.mockRestore() }
})

it("derives mutation identity from authenticated context and validates the title", async () => {
  mocks.rpc.mockResolvedValue({ data: {title:"Garden chat",revision:1,pinned:false,deleted:false}, error:null })
  expect(await updateWorkspaceConversation(target,{action:"rename",rootId:ID(1),revision:0,title:" Garden chat "})).toEqual({ok:true})
  expect(mocks.rpc).toHaveBeenCalledWith("manage_workspace_research_conversation",expect.objectContaining({p_actor_id:ID(90),p_org_id:WORKSPACE,p_canvas_id:null,p_title:"Garden chat"}))
  mocks.rpc.mockClear()
  expect(await updateWorkspaceConversation(target,{action:"rename",rootId:ID(1),revision:0,title:" "})).toHaveProperty("error")
  expect(mocks.rpc).not.toHaveBeenCalled()
})

function savedContext(status: "pending" | "accepted" = "accepted") {
  const objective = particle(8, "objective")
  if (objective.type !== "objective") throw new Error("fixture")
  objective.revision = 3
  objective.data.planning = { plans: status === "accepted" ? [{ id: ID(9), revision: 2, title: "Garden", particleIds: [] }] : [],
    proposals: [{ id: ID(10), planId: ID(9), baseRevision: null, title: "Garden", particleIds: [], authorId: ID(90),
      createdAt: "2026-11-05T12:00:00Z", status, researchRunId: ID(1), ...(status === "accepted" ? { reviewedBy: ID(90), reviewedAt: "2026-11-05T12:01:00Z" } : {}) }] }
  return { ...context, graph: graph([objective]) }
}
it("continues an applied chat against its current accepted plan without replaying obsolete drafts", async () => {
  const current = savedContext()
  mocks.context.mockResolvedValue(current)
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: null, appliedObjectiveId: ID(8) })
  mocks.draft.mockResolvedValue({ draft: createResearchDraft(result), revision: 2, attempted: true })
  const next = await prepareWorkspaceConversationTurn(target, ID(1))
  expect(next).toEqual({ target: { organizationId: WORKSPACE, objectiveId: ID(8), revision: 3, plan: { id: ID(9), revision: 2 } } })
  if (!next.target) throw new Error("target")
  const prepared = await prepareResearchConversation({ ...current, target: next.target }, { ...request, target: next.target }, { tools: tools(), records: [] })
  expect(prepared.link).toMatchObject({ id: ID(1), parentId: ID(1), turn: 2, draftRevision: 2 })
  expect(JSON.stringify(prepared.prepared.records)).toContain("current selected saved plan")
  expect(JSON.stringify(prepared.prepared.records)).not.toContain("Prepare garden")
  expect(mocks.access).not.toHaveBeenCalled()
})
it("does not silently accept a pending proposal or create a different plan", async () => {
  const current = savedContext("pending")
  mocks.context.mockResolvedValue(current)
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: null, appliedObjectiveId: ID(8) })
  expect(await prepareWorkspaceConversationTurn(target, ID(1))).toEqual({ target: {
    organizationId: WORKSPACE, objectiveId: ID(8), revision: 3, plan: { id: ID(9), revision: 0 }, proposalId: ID(10),
  } })
  expect(current.graph.particles[0]).toEqual(savedContext("pending").graph.particles[0])
  const accepted = savedContext()
  await expect(prepareResearchConversation(accepted, { ...request, target: { organizationId: WORKSPACE, objectiveId: ID(8), revision: 3, plan: { id: ID(99), revision: 2 } } }, { tools: tools(), records: [] })).rejects.toMatchObject({ code: "conversation_changed" })
})
it.each([ { userId: ID(91) }, { canvasId: ID(7) }, { organizationId: ID(99) } ])("rejects a saved chat outside its authenticated scope: %j", async changed => {
  const raw = await mocks.read()
  mocks.read.mockResolvedValue({ ...raw, target: { ...raw.target, ...changed } })
  expect(await prepareWorkspaceConversationTurn(target, ID(1))).toHaveProperty("error")
  await expect(prepareResearchConversation(context, request, { tools: tools(), records: [] })).rejects.toMatchObject({ code: "scope_mismatch" })
})

it("withholds continuation when the accepted plan has been deleted", async () => {
  const current = savedContext()
  const objective = current.graph.particles[0]
  if (objective.type !== "objective") throw new Error("fixture")
  objective.data.planning!.plans = []
  mocks.context.mockResolvedValue(current)
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: null, appliedObjectiveId: ID(8) })
  const reply = await prepareWorkspaceConversationTurn(target, ID(1))
  expect(reply).toHaveProperty("error")
  expect(reply.error).not.toContain("Accept the proposed plan")
})

it("pages history with an authenticated keyset cursor and no inference", async () => {
  const reply = await getWorkspaceConversation(target, ID(1), 13)
  expect(reply.turns?.[0].prompt).toBe("Plan a garden")
  expect(mocks.rpc).toHaveBeenCalledWith("page_workspace_research_conversation", expect.objectContaining({ p_root_id: ID(1), p_before_turn: 13, p_actor_id: ID(90) }))
  expect(mocks.snapshot).not.toHaveBeenCalled()
  expect(await getWorkspaceConversation(target, ID(1), -1)).toHaveProperty("error")
})
it("never invents missing messages or accepts a mismatched persisted message ID", async () => {
  const raw = await mocks.read()
  for (const messages of [undefined, [{ id: `${ID(99)}:user`, role: "user", parts: [{ type: "text", text: "Wrong chat" }] }]]) {
    mocks.read.mockResolvedValue({ ...raw, conversation_messages: messages })
    expect((await getWorkspaceConversation(target, ID(1))).turns?.[0]).toMatchObject({ unavailable: true, prompt: "" })
  }
})
it("continues past turn twelve using only four recent turns, without enlarging request ceilings", async () => {
  const entries = Array.from({ length: 12 }, (_, index) => ({ id: ID(index + 5), rootId: ID(1), turn: index + 5, createdAt: "2026-11-05T12:00:00Z", status: "succeeded" }))
  mocks.rpc.mockResolvedValue({ data: entries })
  const raw = await mocks.read()
  mocks.read.mockImplementation(async (id: string) => ({ ...raw, id, prompt: `Turn ${entries.find(e => e.id === id)?.turn}`, target: { ...raw.target, conversation: { id: ID(1), parentId: ID(15), turn: entries.find(e => e.id === id)?.turn, draftRevision: 0 } } }))
  mocks.snapshot.mockImplementation(async (id: string) => ({ id, result: { ...result, runId: id } }))
  const prepared = await prepareResearchConversation(context, { ...request, id: ID(17), parentRunId: ID(16) }, { tools: tools(), records: [] })
  expect(prepared.link?.turn).toBe(17)
  expect(mocks.snapshot).toHaveBeenCalledTimes(4)
  expect(JSON.stringify(prepared.prepared.records)).toContain("Turn 13")
  expect(JSON.stringify(prepared.prepared.records)).not.toContain("Turn 12")
})

it("retains the last complete draft when four recent turns failed", async () => {
  const entries = [1,13,14,15,16].map(turn => ({ id: ID(turn), rootId: ID(1), turn, createdAt: "2026-11-05T12:00:00Z", status: turn === 1 ? "succeeded" : "failed" }))
  mocks.rpc.mockResolvedValue({ data: entries })
  const raw = await mocks.read()
  mocks.read.mockImplementation(async (id: string) => ({ ...raw, id, status: id === ID(1) ? "succeeded" : "failed", prompt: "Prior instruction", target: { ...raw.target, conversation: { id: ID(1), parentId: null, turn: entries.find(e => e.id === id)?.turn, draftRevision: 0 } } }))
  mocks.snapshot.mockImplementation(async (id: string) => ({ id, result: id === ID(1) ? result : null }))
  const prepared = await prepareResearchConversation(context, { ...request, id: ID(17), parentRunId: ID(16) }, { tools: tools(), records: [] })
  expect(JSON.stringify(prepared.prepared.records)).toContain("Prepare garden")
  expect(mocks.snapshot).toHaveBeenCalledTimes(5)
  expect(mocks.rpc).toHaveBeenCalledWith("page_workspace_research_conversation", expect.objectContaining({ p_before_turn: 17, p_for_context: true }))
})

it("continues after clarification without creating a plan checkpoint", async () => {
  const reply = { ...result, responseKind: "clarify" as const, items: [], summary: "How many volunteers?" }
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: reply, applicability: "read_only" })
  const prepared = await prepareResearchConversation(context, request, { tools: tools(), records: [] })
  expect(prepared.link?.draftRevision).toBe(0)
  expect(mocks.draft).not.toHaveBeenCalled()
  expect(JSON.stringify(prepared.prepared.records)).toContain("How many volunteers?")
  await prepared.prepared.tools.revalidate()
  expect(mocks.access).toHaveBeenCalledWith(context, reply)
})
it("retains the last complete proposal across a succession of successful answers", async () => {
  const entries = [1, 5, 6, 7, 8].map(turn => ({ id: ID(turn), rootId: ID(1), turn, createdAt: "2026-11-05T12:00:00Z", status: "succeeded", responseKind: turn === 1 ? "proposal" : "answer" }))
  mocks.rpc.mockResolvedValue({ data: entries })
  mocks.read.mockImplementation(async id => ({ id, status: "succeeded", prompt: id === ID(1) ? "Plan a garden" : "Explain the pilot", target: { ...target, userId: ID(90), conversation: { id: ID(1), parentId: id === ID(1) ? null : ID(1), turn: entries.find(entry => entry.id === id)!.turn, draftRevision: 0 } } }))
  mocks.snapshot.mockImplementation(async id => ({ id, result: id === ID(1) ? result : { ...result, runId: id, responseKind: "answer", summary: "Start small.", items: [] } }))
  const prepared = await prepareResearchConversation(context, { ...request, id: ID(9), parentRunId: ID(8) }, { tools: tools(), records: [] })
  expect(prepared.link?.turn).toBe(9)
  expect(mocks.draft).toHaveBeenCalledTimes(1)
  expect(mocks.draft).toHaveBeenCalledWith(result, ID(90))
  expect(JSON.stringify(prepared.prepared.records)).toContain("Prepare garden")
  expect(JSON.stringify(prepared.prepared.records)).toContain('"includedTurns":[1,5,6,7,8]')
})
it("recovers from a missing private root while retaining canvas and transport errors", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", details: "workspace_chat_root_unavailable" } })
  expect(await getWorkspaceConversation(target, ID(1))).toMatchObject({ entries: [], turns: [], beforeTurn: null })
  expect(mocks.canvas).toHaveBeenCalledTimes(1)
  for (const error of [{ code: "42501" }, { code: "57014" }]) {
    mocks.rpc.mockResolvedValue({ data: null, error })
    expect(await getWorkspaceConversation(target, ID(1))).toHaveProperty("error")
  }
})

it("uses the scoped first-page reader only when the paging function is missing", async () => {
  mocks.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } }).mockResolvedValueOnce({ data: [] })
  expect(await getWorkspaceConversation(target)).toEqual({ entries: [], nextChat: null })
  expect(mocks.rpc).toHaveBeenLastCalledWith("list_workspace_research_conversation", {
    p_org_id: WORKSPACE, p_actor_id: ID(90), p_canvas_id: null, p_root_id: null,
  })
  for (const [code, cursor] of [
    ["42501", undefined],
    ["PGRST202", { pinned: false, createdAt: "2026-11-23T12:00:00Z", id: ID(1) }],
  ] as const) {
    mocks.rpc.mockClear().mockResolvedValueOnce({ error: { code } })
    expect(await getWorkspaceConversation(target, null, undefined, cursor)).toHaveProperty("error")
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  }
})

it("returns the last visible chat as the private page cursor and never hydrates the lookahead", async () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({
    id: ID(30 - i), rootId: ID(30 - i), turn: 1, createdAt: "2026-11-23T12:00:00.123456+00:00",
    pinned: i === 0, status: "succeeded",
  }))
  mocks.rpc.mockResolvedValue({ data: rows })
  const result = await getWorkspaceConversation(target)
  const last = rows[11]
  expect(result.nextChat).toEqual({ pinned: false, createdAt: last.createdAt, id: last.id })
  expect(result.entries?.map(entry => entry.id)).toEqual(rows.slice(0, 12).reverse().map(entry => entry.id))
  expect(mocks.read).toHaveBeenCalledTimes(12)
  expect(mocks.read).not.toHaveBeenCalledWith(rows[12].id, WORKSPACE, ID(90))

  mocks.rpc.mockResolvedValue({ data: [rows[12]] })
  const older = await getWorkspaceConversation(target, null, undefined, result.nextChat!)
  expect(mocks.rpc).toHaveBeenCalledWith("page_workspace_recent_chats", {
    p_org_id: WORKSPACE, p_actor_id: ID(90), p_canvas_id: null,
    p_before_pinned: false, p_before_created_at: last.createdAt, p_before_id: last.id,
  })
  expect(older.nextChat).toBeNull()
  expect(older.entries?.map(entry => entry.id)).toEqual([rows[12].id])
})

it("reads persisted replies as messages without inventing a saved-plan reference", async () => {
  const raw = await mocks.read()
  raw.proposal = JSON.stringify({ ...result, responseKind: "answer", items: [], summary: "Start small." })
  raw.conversation_messages[1].parts = [{ type: "text", text: "Start small." }, { type: "data-reply", data: { runId: ID(1), title: "Pilot question", kind: "answer" } }]
  mocks.read.mockResolvedValue(raw)
  const response = await getWorkspaceConversation(target, ID(1))
  expect(response.turns?.[0]).toMatchObject({ title: "Pilot question", summary: "Start small.", unavailable: false })
  expect(response.turns?.[0].savedPlan).toBeUndefined()
})

it("names a recent chat from its verified opening request across follow-ups and honors a rename", async () => {
  const raw = await mocks.read()
  const opening = JSON.stringify({
    message: "> Prior quote\n\nCould you build a volunteer schedule?",
    attachedText: { name: "contacts.csv", content: "Private file contents" },
  })
  const followup = "Add a column"
  mocks.read.mockImplementation(async (id: string) => ({
    ...raw, id, target: { ...raw.target, conversation: { id: ID(1), turn: id === ID(1) ? 1 : 2 } },
    conversation_messages: [
      { id: id + ":user", role: "user", parts: [{ type: "text", text: id === ID(1) ? opening : followup }] },
      { id: id + ":assistant", role: "assistant", parts: [
        { type: "text", text: result.summary }, { type: "data-reply", data: { runId: id, title: "Answer", kind: "answer" } },
      ] },
    ],
  }))
  const row = { rootId: ID(1), id: ID(1), turn: 1, createdAt: "2026-11-26T12:00:00Z", status: "succeeded", customTitle: null as string | null }
  mocks.rpc.mockImplementation(async name => name === "manage_workspace_research_conversation" ? { data: { deleted: false } } : { data: [row] })
  const title = async () => (await getWorkspaceConversation(target)).entries?.[0]?.title
  expect(await title()).toBe("Build a volunteer schedule")
  Object.assign(row, { id: ID(2), turn: 2 })
  expect(await title()).toBe("Build a volunteer schedule")
  mocks.access.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Opening source revoked"))
  expect(await title()).toBeNull()
  row.customTitle = "Fall volunteer roster"
  expect(await title()).toBe("Fall volunteer roster")
})

it("uses a concise opening topic before an assistant reply exists", async () => {
  const raw = await mocks.read()
  const prompt = "Please summarize our volunteer survey " + "with detailed recommendations ".repeat(5)
  mocks.read.mockResolvedValue({ ...raw, proposal: null, status: "running",
    conversation_messages: [{ ...raw.conversation_messages[0], parts: [{ type: "text", text: prompt }] }] })
  expect((await getWorkspaceConversation(target)).entries?.[0]?.title)
    .toBe("Summarize our volunteer survey with detailed recommendations with…")
})

const hiddenCanvas = { workspaceCatalog: { version: 1, defaultName: "Workspace", defaultDeleted: true, entries: [] } }
it.each([null, ID(50)])("withholds all recent/page metadata when canvas %s becomes inaccessible", async canvasId => {
  const scoped = { ...context, canvasId, target: { ...target, canvasId } }
  mocks.context.mockResolvedValue(scoped)
  mocks.canvas.mockResolvedValue({ data: { state: hiddenCanvas }, error: null })
  for (const rootId of [null, ID(1)]) {
    expect(await getWorkspaceConversation(scoped.target, rootId)).toEqual({ error: "Chat could not be loaded. Retry." })
  }
  expect(mocks.canvas).toHaveBeenCalledWith({ p_org_id: WORKSPACE, p_actor_id: ID(90) })
})
it.each([null, ID(1)])("does not return earlier turns or custom titles after final page revocation (%s)", async rootId => {
  // The context and source reads passed before the assembled response check.
  mocks.canvas.mockResolvedValue({ data: { state: hiddenCanvas } })
  expect(await getWorkspaceConversation(target, rootId)).toEqual({ error: "Chat could not be loaded. Retry." })
  expect(mocks.access).toHaveBeenCalled()
  expect(mocks.canvas).toHaveBeenCalledTimes(1)
})
it.each(["running", "failed", "canceled"])("withholds a prompt-only %s history turn after canvas revocation", async status => {
  const raw = await mocks.read()
  mocks.read.mockResolvedValue({ ...raw, status, proposal: null, conversation_messages: [raw.conversation_messages[0]] })
  mocks.canvas.mockResolvedValue({ data: { state: hiddenCanvas } })
  expect(await getWorkspaceConversation(target, ID(1))).toEqual({ error: "Chat could not be loaded. Retry." })
  expect(mocks.access).not.toHaveBeenCalled()
})
it("does not restore a custom title through a source-denied recent/page fallback", async () => {
  const entry = { id: ID(1), rootId: ID(1), turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "succeeded", customTitle: "Private copied source title" }
  mocks.rpc.mockImplementation(async name => name === "manage_workspace_research_conversation" ? { data: { deleted: false } } : { data: [entry] })
  mocks.access.mockRejectedValue(new Error("Revoked source"))
  for (const rootId of [null, ID(1)]) {
    const response = await getWorkspaceConversation(target, rootId)
    expect(response.entries?.[0]).toMatchObject({ id: entry.id, customTitle: null, title: null })
    expect(JSON.stringify(response)).not.toContain(entry.customTitle)
  }
})
it("projects the same saved legacy turn into either composer and rechecks access", async () => {
  const origin = "https://workspace.test"
  mocks.canvas.mockResolvedValue({ data: { state: hiddenCanvas } })
  expect(await getWorkspaceConversation(target, ID(1))).toHaveProperty("error")
  await expect(readChatThread(target, ID(1), origin, 20)).rejects.toThrow("Chat could not be loaded")

  mocks.canvas.mockResolvedValue({ data: { state: {} } })
  const history = await getWorkspaceConversation(target, ID(1))
  expect(history.turns?.[0]).toMatchObject({ id: ID(1), rootId: ID(1), prompt: "Plan a garden", summary: result.summary, unavailable: false })
  const thread = await readChatThread(target, ID(1), origin, 20)
  expect(thread.id).toBe(history.turns?.[0].rootId)
  expect(thread.items.data.map(item => ({ id: item.id, text: item.content[0].text }))).toEqual([
    { id: `${ID(1)}:user`, text: "Plan a garden" },
    { id: `${ID(1)}:assistant`, text: result.summary },
  ])
  expect(mocks.rpc.mock.calls.every(([name]) => name === "page_workspace_research_conversation" || name === "manage_workspace_research_conversation")).toBe(true)
})

function pdfSource(startPage = 1): ResearchSource {
  return {
    id: `file:${ID(30)}`, kind: "workspace", title: "Board packet", revision: "revision-1",
    href: "/workspace?private-file-routing=not-model-context", checkedAt: "2026-11-12T12:00:00Z",
    file: { size: 1048576, format: "pdf" },
    evidence: {
      version: 1, scope: "text", coverage: "excerpt", checkedAt: "2026-11-12T12:00:00Z", readAt: "2026-11-12T12:00:00Z", characters: 30,
      pdf: { totalPages: 125, startPage, processedPages: 40, pages: [startPage], unreadPages: [startPage + 1] },
      textCoverage: { availableCharacters: 1000, totalCharacters: null, ranges: [{ start: 10, end: 40 }], complete: false },
      location: { kind: "reader_text", start: 10, end: 40 },
    },
  }
}

function pdfDependency(pdfStartPage: number, detailFingerprint = "c".repeat(64)) {
  return { id: pdfSource().id, kind: "document" as const, fingerprint: "b".repeat(64), detailFingerprint, pdfStartPage }
}

const calculation = (id = ID(10)) => ({ request: {
  id: `particle:${id}`, budgetColumn: "budget", actualColumn: "actual", currencyColumn: "currency", periodColumn: "month",
  currency: "USD" as const, amountUnit: "major" as const, period: "2026-11",
}, fingerprint: "c".repeat(64) })

it("retains and deduplicates inherited calculations when the next turn only answers", () => {
  const analysis = calculation()
  const merged = mergeConversationDependencies([dependencies, { ...dependencies, tableAnalyses: [analysis] }, { ...dependencies, tableAnalyses: [analysis] }])
  expect(merged.tableAnalyses).toEqual([analysis])
})

it.each(["fingerprint", "declaration"])("rejects a conflicting inherited calculation %s", change => {
  const original = calculation()
  const changed = change === "fingerprint" ? { ...original, fingerprint: "d".repeat(64) }
    : { ...original, request: { ...original.request, period: "2026-10" } }
  expect(() => mergeConversationDependencies([{ ...dependencies, tableAnalyses: [original] }, { ...dependencies, tableAnalyses: [changed] }])).toThrow("calculation changed")
})

it("enforces the eight-calculation union bound without discarding an older source", () => {
  const analyses = Array.from({ length: 8 }, (_, index) => calculation(ID(index + 10)))
  expect(mergeConversationDependencies([dependencies, { ...dependencies, tableAnalyses: analyses }]).tableAnalyses).toHaveLength(8)
  expect(() => mergeConversationDependencies([{ ...dependencies, tableAnalyses: analyses }, { ...dependencies, tableAnalyses: [calculation(ID(99))] }])).toThrow()
})

it("restores compact authorized PDF citations for explicit later-window continuation", async () => {
  const source = pdfSource()
  const reply: ResearchResult = { ...result, responseKind: "answer", items: [], sources: [source],
    dependencies: { ...dependencies, records: [pdfDependency(1)] } }
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: reply })
  const prepared = await prepareResearchConversation(context, { ...request, prompt: "Read governance on pages 41 onward" }, { tools: tools(), records: [] })
  expect(prepared.prepared.records).toEqual(expect.arrayContaining([expect.objectContaining({
    sources: [{
      id: source.id, title: source.title, revision: source.revision,
      evidence: { coverage: "excerpt", pdf: source.evidence!.pdf, textCoverage: source.evidence!.textCoverage },
    }],
    conversation: [expect.objectContaining({ assistant: expect.not.objectContaining({ sources: expect.anything() }) })],
  })]))
  const serialized = JSON.stringify(prepared.prepared.records)
  expect(serialized).not.toContain("private-file-routing")
  expect(serialized).not.toContain(source.checkedAt)
  expect(serialized).not.toContain("c".repeat(64))
  expect(serialized).toMatch(/window|startPage/)
  expect(prepared.prepared.tools.dependencies().records).toEqual([pdfDependency(1)])
  expect(prepared.prepared.tools.execute).not.toHaveBeenCalled()
  await prepared.prepared.tools.revalidate()
  expect(mocks.access).toHaveBeenCalledWith(context, reply)
})

it("projects repeated historical PDF citations once while retaining both windows and answers", async () => {
  const first = pdfSource(), next = pdfSource(41)
  next.evidence!.pdf!.priorWindows = [{ ...first.evidence!.pdf!, textCoverage: first.evidence!.textCoverage! }]
  const entries = [1, 2].map(turn => ({ id: ID(turn), rootId: ID(1), turn, createdAt: "2026-11-12T12:00:00Z", status: "succeeded", responseKind: "answer" }))
  mocks.rpc.mockResolvedValue({ data: entries })
  mocks.read.mockImplementation(async (id: string) => ({ id, status: "succeeded", prompt: `Question ${id}`, target: {
    ...target, userId: ID(90), conversation: { id: ID(1), parentId: id === ID(1) ? null : ID(1), turn: id === ID(1) ? 1 : 2, draftRevision: 0 },
  } }))
  mocks.snapshot.mockImplementation(async (id: string) => ({ id, result: { ...result, runId: id, responseKind: "answer", items: [],
    summary: id === ID(1) ? "Earlier answer" : "Later answer", sources: [id === ID(1) ? first : next],
    dependencies: { ...dependencies, records: id === ID(1) ? [pdfDependency(1)] : [pdfDependency(1), pdfDependency(41, "d".repeat(64))] },
  } }))
  const prepared = await prepareResearchConversation(context, { ...request, id: ID(3), parentRunId: ID(2) }, { tools: tools(), records: [] })
  expect(prepared.prepared.records).toEqual([expect.objectContaining({
    conversation: [
      expect.objectContaining({ assistant: expect.objectContaining({ summary: "Earlier answer" }) }),
      expect.objectContaining({ assistant: expect.objectContaining({ summary: "Later answer" }) }),
    ],
    sources: [{ id: first.id, title: first.title, revision: first.revision,
      evidence: { coverage: "excerpt", pdf: next.evidence!.pdf, textCoverage: next.evidence!.textCoverage } }],
  })])
  const serialized = JSON.stringify(prepared.prepared.records)
  expect(serialized.split(first.id)).toHaveLength(2)
  expect(serialized.split('"sourceInstruction"')).toHaveLength(2)
  expect(serialized).not.toContain("private-file-routing")
})

it("preserves separate PDF window fingerprints across turns and metadata-only observations", () => {
  const first = pdfDependency(1), next = pdfDependency(41, "d".repeat(64))
  const metadata = { id: first.id, kind: first.kind, fingerprint: first.fingerprint }
  for (const records of [[first, next, metadata], [metadata, next, first], [next, first, first]]) {
    const merged = mergeConversationDependencies(records.map(record => ({ ...dependencies, records: [record] })))
    expect(merged.records.filter(record => record.detailFingerprint)).toEqual(expect.arrayContaining([first, next]))
    expect(merged.records.filter(record => record.detailFingerprint)).toHaveLength(2)
  }
})

it.each(["metadata", "kind", "same window"])("rejects changed PDF %s dependencies instead of replacing saved authority", change => {
  const first = pdfDependency(1)
  const changed = change === "metadata" ? { ...pdfDependency(41), fingerprint: "e".repeat(64) }
    : change === "kind" ? { ...pdfDependency(41), kind: "organization" as const }
    : pdfDependency(1, "e".repeat(64))
  expect(() => mergeConversationDependencies([{ ...dependencies, records: [first] }, { ...dependencies, records: [changed] }])).toThrow("changed")
})

it("rejects PDF continuation beyond the existing dependency bound without dropping earlier windows", () => {
  const windows = Array.from({ length: 256 }, (_, index) => pdfDependency(index * 40 + 1))
  expect(mergeConversationDependencies([{ ...dependencies, records: windows }]).records).toHaveLength(256)
  expect(() => mergeConversationDependencies([{ ...dependencies, records: windows }, { ...dependencies, records: [pdfDependency(10241)] }])).toThrow()
})

it("retains prior physical pages and local offsets when a continued answer cites a later PDF window", async () => {
  const first = pdfSource(), next = pdfSource(41)
  next.evidence!.textCoverage!.ranges = [{ start: 100, end: 130 }]
  next.evidence!.location = { kind: "reader_text", start: 100, end: 130 }
  const reply: ResearchResult = { ...result, responseKind: "answer", items: [], sources: [first], dependencies: { ...dependencies, records: [pdfDependency(1)] } }
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: reply })
  const currentTools = { ...tools(), evidence: () => [next], dependencies: () => ({ ...dependencies, records: [pdfDependency(41, "d".repeat(64))] }) }
  const prepared = await prepareResearchConversation(context, request, { tools: currentTools, records: [] })
  const retained = prepared.prepared.tools.evidence([first.id])
  expect(retained).toHaveLength(1)
  expect(retained[0].evidence).toMatchObject({ coverage: "excerpt", textCoverage: next.evidence!.textCoverage,
    pdf: { startPage: 41, pages: [41], unreadPages: [42], priorWindows: [{ startPage: 1, pages: [1], unreadPages: [2], textCoverage: first.evidence!.textCoverage }] } })
  expect(retained[0].evidence?.location).toBeUndefined()
  expect(first.evidence?.pdf?.priorWindows).toBeUndefined()
  expect(first.evidence?.textCoverage?.ranges).toEqual([{ start: 10, end: 40 }])
  expect(prepared.prepared.tools.dependencies().records).toEqual(expect.arrayContaining([pdfDependency(1), pdfDependency(41, "d".repeat(64))]))
})

it("keeps every observed PDF window when the current run already read two windows", async () => {
  const first = pdfSource(), middle = pdfSource(41), last = pdfSource(81)
  last.evidence!.pdf!.priorWindows = [{ ...middle.evidence!.pdf!, textCoverage: middle.evidence!.textCoverage! }]
  const reply: ResearchResult = { ...result, responseKind: "answer", items: [], sources: [first], dependencies: { ...dependencies, records: [pdfDependency(1)] } }
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: reply })
  const currentTools = { ...tools(), evidence: () => [last] }
  const prepared = await prepareResearchConversation(context, request, { tools: currentTools, records: [] })
  const retained = prepared.prepared.tools.evidence([first.id])[0].evidence!
  expect(retained.pdf).toMatchObject({ startPage: 81, pages: [81], unreadPages: [82],
    priorWindows: [{ startPage: 1, pages: [1], unreadPages: [2] }, { startPage: 41, pages: [41], unreadPages: [42] }] })
  expect(retained.pdf?.priorWindows?.every(window => window.textCoverage.complete === false)).toBe(true)
  expect(retained.textCoverage?.complete).toBe(false)
  expect(last.evidence!.pdf!.priorWindows).toHaveLength(1)
})

function documentSource(start = 0, end = 100): ResearchSource {
  return { id: `document:${ID(70)}`, kind: "workspace", title: "Linked document", revision: "2026-11-12T12:00:00Z",
    href: "/workspace/documents/private-routing", checkedAt: "2026-11-12T12:00:01Z", evidence: {
      version: 1, coverage: "excerpt", scope: "text", checkedAt: "2026-11-12T12:00:01Z", readAt: "2026-11-12T12:00:01Z", characters: end - start,
      textCoverage: { totalCharacters: 1000, availableCharacters: 1000, ranges: [{ start, end }], complete: false },
    } }
}
function documentReply(source: ResearchSource): ResearchResult {
  return { ...result, responseKind: "answer", items: [], sources: [source], dependencies: { ...dependencies,
    records: [{ id: source.id, kind: "document", fingerprint: "b".repeat(64), detailFingerprint: "c".repeat(64) }] } }
}
it("projects native/Drive document coverage once without provider identity, URLs or source text", async () => {
  const first = documentSource(), second = documentSource(50, 200)
  const internal = { ...first, drive: { fileId: "private-drive-id", executionIdentity: "private-account", bindingFingerprint: "private-binding", contentHash: "private-hash" }, content: "PRIVATE SOURCE BODY" }
  mocks.rpc.mockResolvedValue({ data: [1, 2].map(turn => ({ id: ID(turn), rootId: ID(1), turn, createdAt: "2026-11-12T12:00:00Z", status: "succeeded", responseKind: "answer" })) })
  mocks.read.mockImplementation(async (id: string) => ({ id, status: "succeeded", prompt: "Read next", target: { ...target, userId: ID(90),
    conversation: { id: ID(1), parentId: id === ID(1) ? null : ID(1), turn: id === ID(1) ? 1 : 2, draftRevision: 0 } } }))
  mocks.snapshot.mockImplementation(async (id: string) => ({ id, result: documentReply(id === ID(1) ? internal : second) }))
  const prepared = await prepareResearchConversation(context, { ...request, id: ID(3), parentRunId: ID(2) }, { tools: tools(), records: [] })
  expect(prepared.prepared.records).toEqual([expect.objectContaining({ sources: [{ id: first.id, title: first.title, revision: first.revision,
    evidence: { coverage: "excerpt", textCoverage: { totalCharacters: 1000, availableCharacters: 1000, ranges: [{ start: 0, end: 200 }], complete: false } } }] })])
  const text = JSON.stringify(prepared.prepared.records)
  for (const privateValue of ["private-drive-id", "private-account", "private-binding", "private-hash", first.href, first.checkedAt, "PRIVATE SOURCE BODY", "c".repeat(64)]) expect(text).not.toContain(privateValue)
  expect(text.split(first.id)).toHaveLength(2)
  expect(prepared.prepared.tools.execute).not.toHaveBeenCalled()
  expect(first.evidence!.textCoverage!.ranges).toEqual([{ start: 0, end: 100 }])
  await prepared.prepared.tools.revalidate()
  expect(mocks.access).toHaveBeenCalledTimes(2)
})
it("unions current and retained native document ranges without inventing complete coverage", async () => {
  const first = documentSource(), next = documentSource(200, 300)
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: documentReply(first) })
  const prepared = await prepareResearchConversation(context, request, { tools: { ...tools(), evidence: () => [next] }, records: [] })
  const saved = prepared.prepared.tools.evidence([first.id])[0]
  expect(saved.evidence).toMatchObject({ coverage: "excerpt", characters: 200, textCoverage: {
    ranges: [{ start: 0, end: 100 }, { start: 200, end: 300 }], complete: false } })
  expect(next.evidence!.textCoverage!.ranges).toEqual([{ start: 200, end: 300 }])
})
it.each(["revision", "reader origin"])("refuses document range union after a changed %s", async change => {
  const first = documentSource(), next = documentSource(200, 300)
  if (change === "revision") next.revision = "changed"
  else next.evidence!.textCoverage!.availableCharacters = 900
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: documentReply(first) })
  const prepared = await prepareResearchConversation(context, request, { tools: { ...tools(), evidence: () => [next] }, records: [] })
  expect(() => prepared.prepared.tools.evidence([first.id])).toThrow()
})
it("retains read coverage when a later document citation contains metadata only", async () => {
  const first = documentSource(), next = { ...documentSource(), evidence: undefined }
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: documentReply(first) })
  const prepared = await prepareResearchConversation(context, request, { tools: { ...tools(), evidence: () => [next] }, records: [] })
  expect(prepared.prepared.tools.evidence([first.id])[0].evidence).toEqual(first.evidence)
})
it("continues with the exact human-reviewed note body and pinned source revision", async () => {
  const noteEdits = [{ referenceId: `particle:${ID(71)}`, expectedRevision: 7, content: "Original proposed body" }]
  const current = savedContext()
  const objective = current.graph.particles[0]
  if (objective.type !== "objective") throw new Error("fixture")
  objective.data.planning!.proposals = []
  const selectedTarget = { organizationId: WORKSPACE, objectiveId: ID(8), revision: 3, plan: { id: ID(9), revision: 2 } }
  const proposal = { ...result, target: selectedTarget, noteEdits }
  const raw = await mocks.read()
  mocks.read.mockResolvedValue({ ...raw, target: { ...selectedTarget, canvasId: null, userId: ID(90), conversation: raw.target.conversation } })
  const draft = createResearchDraft(proposal)
  draft.noteEdits![0].content = "Human reviewed\nExact full body."
  mocks.snapshot.mockResolvedValue({ id: ID(1), result: proposal })
  mocks.draft.mockResolvedValue({ draft, revision: 4, attempted: false })
  const prepared = await prepareResearchConversation({ ...current, target: selectedTarget }, { ...request, target: selectedTarget }, { tools: tools(), records: [] })
  expect(prepared.prepared.records).toEqual([expect.objectContaining({ conversation: [expect.objectContaining({ assistant: expect.objectContaining({
    noteEdits: [{ ...noteEdits[0], content: "Human reviewed\nExact full body." }],
  }) })] })])
  expect(prepared.link?.draftRevision).toBe(4)
  expect(noteEdits[0].content).toBe("Original proposed body")
  mocks.access.mockRejectedValue(new Error("Note source changed"))
  await expect(prepared.prepared.tools.revalidate()).rejects.toThrow("Note source changed")
})
