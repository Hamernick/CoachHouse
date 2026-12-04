import { createHash } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ nativePrepare:vi.fn(),actionHeaders:vi.fn(),localSupabaseUrl:undefined as string|undefined,questionRun:vi.fn(),questionPort:vi.fn(),stagingPolicy:vi.fn(),managedPort:vi.fn(),managedRun:vi.fn(),managedClient:vi.fn(),managedStopPort:vi.fn(),managedStop:vi.fn(),auth:vi.fn(),embedding:vi.fn(),canvas:vi.fn(), context:vi.fn(), config:vi.fn(), reserve:vi.fn(), claim:vi.fn(), settle:vi.fn(), correlate:vi.fn(), reconcile:vi.fn(), read:vi.fn(), provider:vi.fn(), load:vi.fn(),file:vi.fn(),history:vi.fn(),account:vi.fn(),chat:vi.fn() }))
const bounded = vi.hoisted(() => ({ deployment: vi.fn(), start: vi.fn(), stop: vi.fn() }))
vi.mock("@/features/workspace-ai/server/bounded-responses-chat", () => ({
 boundedResponsesSelected: () => process.env.WORKSPACE_AI_CHAT_BACKEND === "bounded_responses",
 boundedResponsesDeployment: bounded.deployment, startBoundedResponsesChat: bounded.start, stopBoundedResponsesChat: bounded.stop,
}))
vi.mock("next/headers", async original => ({ ...await original<typeof import("next/headers")>(), headers: mocks.actionHeaders }))
vi.mock("@/lib/env", async original => {
 const originalEnv = await original<typeof import("@/lib/env")>()
 return { ...originalEnv, env: { ...originalEnv.env, get NEXT_PUBLIC_SUPABASE_URL() { return mocks.localSupabaseUrl ?? originalEnv.env.NEXT_PUBLIC_SUPABASE_URL } } }
})
vi.mock("@/lib/supabase/admin",()=>({createSupabaseAdminClient:()=>({rpc:(name:string,args:unknown)=>name==="read_workspace_canvas_projection"?mocks.canvas(args):mocks.chat(name,args)})}))
vi.mock("@/features/workspace-ai/server/knowledge-file",()=>({readKnowledgeFile:mocks.file}))
vi.mock("@/features/workspace-ai/server/knowledge-records",async original=>({...await original<typeof import("@/features/workspace-ai/server/knowledge-records")>(),knowledgeLoader:()=>mocks.load}))
vi.mock("@/features/workspace-ai/server/research-context",()=>({loadResearchContext:mocks.context}))
vi.mock("@/features/workspace-ai/server/research-config",()=>({researchConfig:mocks.config}))
vi.mock("@/features/workspace-ai/server/research-provider",()=>({runResearchProvider:mocks.provider}))
vi.mock("@/features/ai-credits",async()=>({aiCreditBalance:(await import("@/features/ai-credits/lib")).aiCreditBalance,priceAiUsage:(await import("@/features/ai-credits/lib")).priceAiUsage,AiAdmissionDenied:(await import("@/features/ai-credits/server/admission-error")).AiAdmissionDenied,reserveAiRun:mocks.reserve,claimAiRun:mocks.claim,settleAiRun:mocks.settle,correlateAiResearchResponse:mocks.correlate,reconcileAiRun:mocks.reconcile,readAiRun:mocks.read,cancelAiRun:vi.fn(),readAiAccount:mocks.account,listAiResearchRuns:mocks.history}))
vi.mock("@/features/workspace-ai/server/document-embedding-config",async original=>({
 ...await original<typeof import("@/features/workspace-ai/server/document-embedding-config")>(), configuredDocumentEmbedding:mocks.embedding,
}))
vi.mock("@/features/ai-credits/accounting", async original => ({ ...await original<typeof import("@/features/ai-credits/accounting")>(),
 readManagedChatStagingPolicy: mocks.stagingPolicy }))
vi.mock("@/features/workspace-ai/server/managed-conversation", () => ({ prepareManagedNativeContext: mocks.nativePrepare, createManagedConversationPort: mocks.managedPort, loadManagedQuestionConversationPort: mocks.questionPort, loadManagedConversationStopPort: mocks.managedStopPort }))
vi.mock("@/features/workspace-ai/server/managed-session", async original => ({ ...await original<typeof import("@/features/workspace-ai/server/managed-session")>(),
  runManagedNormalChatTurn: mocks.managedRun, runManagedQuestionResponse: mocks.questionRun, loadManagedNormalChatClient: mocks.managedClient, stopManagedNormalChatTurn: mocks.managedStop }))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: mocks.auth }))
import { embeddingDisclosureFixture } from "./fixtures/document-embedding-fixtures"
import { AiAdmissionDenied } from "@/features/ai-credits/server/admission-error"
import { knowledgeFingerprint, researchContextFingerprint } from "@/features/workspace-ai/server/research-dependencies"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ManagedNormalChatInput } from "@/features/workspace-ai/managed-types"
import { knowledgeDisclosure } from "@/features/workspace-ai/server/knowledge-evidence"
import { managedChatNativeContextSchema } from "@/features/ai-credits/accounting"
import { researchRequestSchema, type ResearchResult } from "@/features/workspace-ai/research-types"
import { readManagedWorkspaceQuestion, saveManagedWorkspaceQuestionDraft, cancelManagedWorkspaceQuestion, getWorkspaceResearch, quoteWorkspaceResearch, listWorkspaceResearch, stopWorkspaceResearch } from "@/features/workspace-ai/research-actions"
import { researchProviderRequest } from "@/features/workspace-ai/server/research-provider-request"
import { researchPrompt } from "@/features/workspace-ai/server/research-prompt"
import { researchInstructions } from "@/features/workspace-ai/lib/research-skills"
import { researchRecovery } from "@/features/workspace-ai/lib/research-recovery"
import { assertResearchSourcesAccessible } from "@/features/workspace-ai/server/research-result-access"
import { researchSnapshotSchema } from "@/features/workspace-ai/lib/research-snapshot"
import { managedNormalChatDeployment, managedNormalChatStopOperationId } from "@/features/workspace-ai/server/managed-session"
import { researchChatStream } from "@/features/workspace-ai/server/research-chat-stream"
import { createResearchProgressReceiver } from "@/features/workspace-ai/lib/research-progress"
import { managedQuestionResponseRequestSchema } from "@/features/workspace-ai/research-types"
import { executeWorkspaceResearch, handleWorkspaceResearch, readResearchRun } from "@/features/workspace-ai/server/research-run"
import { ID, WORKSPACE, graph, particle } from "./fixtures/particle-fixtures"
const target={organizationId:WORKSPACE,objectiveId:ID(1),revision:0}
const input={id:ID(2),target,prompt:"Develop this objective",skill:"planning" as const,tariffVersion:"test",maximumCredits:20}
const request=(value:unknown=input,origin="http://localhost:3008")=>new Request("http://localhost:3008/api/workspace-ai/research",{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(value)})
beforeEach(()=>{
 vi.resetAllMocks()
 mocks.localSupabaseUrl = undefined
 mocks.actionHeaders.mockResolvedValue(new Headers({ origin: "http://localhost:3008", host: "localhost:3008" }))
 mocks.canvas.mockResolvedValue({data:{state:{}},error:null})
 mocks.chat.mockResolvedValue({data:{deleted:false},error:null})
 vi.unstubAllEnvs()
 mocks.load.mockResolvedValue([])
 mocks.auth.mockResolvedValue({ user: { id: ID(90) }, activeOrg: { orgId: WORKSPACE } })
 mocks.managedStopPort.mockResolvedValue({ state: "not_managed" })
 bounded.stop.mockResolvedValue("not_bounded")
 mocks.questionPort.mockResolvedValue({ state: "denied", runId: ID(2), reason: "access_denied", dispatch: false })
 mocks.account.mockResolvedValue({enabled:true,paymentReview:false,lots:[]})
 mocks.context.mockResolvedValue({user:{id:ID(90)},canvasId:null,graph:graph(),objective:particle(1,"objective"),target})
 mocks.config.mockReturnValue({tariff:{version:"test",model:"fixture"},maxRounds:3,maxOutputTokens:1500,maxCredits:20,maxCost:40000,maxInputBytes:20000})
 mocks.reserve.mockResolvedValue({created:true});mocks.claim.mockResolvedValue(true)
 mocks.settle.mockResolvedValue(null);mocks.reconcile.mockResolvedValue(null)
 mocks.provider.mockResolvedValue({canceled:false,result:null,responseId:"response",usage:{input:10,cachedInput:0,output:2}})
 mocks.read.mockResolvedValue({id:ID(2),status:"failed",target:{...target,kind:"particle_research"},proposal:null,charged_credits:0,cancel_requested_at:null})
})

describe("bounded Responses profile through the existing funded chat ingress", () => {
 const chatTarget = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
 const tariff = { version: "responses-plain-gpt5mini-v1", model: "gpt-5-mini-2025-08-07" }
 const chatInput = { ...input, target: chatTarget, prompt: "Hello", tariffVersion: tariff.version, maximumCredits: 15 }
 const rootConversation = { id: chatInput.id, parentId: null, turn: 1, draftRevision: 0 }
 const scoped = { user: { id: ID(90) }, canvasId: null, graph: graph(), target: chatTarget }
 const saved = {
  id: chatInput.id, status: "succeeded", charged_credits: 2, cancel_requested_at: null, prompt: chatInput.prompt,
  target: { ...chatTarget, kind: "particle_research", runtime: "bounded_responses_chat", userId: scoped.user.id, conversation: rootConversation },
  proposal: JSON.stringify({ runId: chatInput.id, target: chatTarget, responseKind: "answer", title: "Answer", summary: "Hello back",
   items: [], decisions: [], questions: [], removeReferences: [], sources: [], dependencies: { version: 1, contextFingerprint: "a".repeat(64), records: [] } }),
 }
 const start = (value: unknown = chatInput) => {
  const base = request(value)
  base.headers.set("x-managed-only", "1")
  return handleWorkspaceResearch(base)
 }
 function select() {
  vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "bounded_responses")
  bounded.deployment.mockReturnValue({ tariff, maxCredits: chatInput.maximumCredits })
  mocks.context.mockResolvedValue(scoped)
 }
 it("fails closed when selected without a qualified deployment", async () => {
  select()
  bounded.deployment.mockReturnValue(null)
  expect(await quoteWorkspaceResearch(chatTarget, undefined, true)).toMatchObject({ failure: { code: "ai_disabled" } })
  const response = await start()
  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ failure: { code: "ai_disabled" }, reserved: false })
  expect(mocks.context).not.toHaveBeenCalled()
  expect(bounded.start).not.toHaveBeenCalled()
  expect(mocks.managedRun).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("quotes the pinned amount against the existing wallet before and after a refill", async () => {
  select()
  expect(await quoteWorkspaceResearch(chatTarget, undefined, true)).toMatchObject({ maximumCredits: 15, availableCredits: 0, tariffVersion: tariff.version })
  mocks.account.mockResolvedValue({ enabled: true, paymentReview: false,
   lots: [{ kind: "purchased", credits: 1000, spent: 0, reserved: 0, expiresAt: null }] })
  expect(await quoteWorkspaceResearch(chatTarget, undefined, true)).toMatchObject({ maximumCredits: 15, availableCredits: 1000, tariffVersion: tariff.version })
  expect(mocks.account).toHaveBeenCalledWith(WORKSPACE, scoped.user.id)
  expect(bounded.start).not.toHaveBeenCalled()
 })
 it.each([
  ["selected source", { context: [{ id: "document:private", revision: "2026-11-23T10:00:00.000Z" }] }, "sources_changed"],
  ["embedding", { embeddingApproval: tariff.version }, "invalid_request"],
  ["stale quote", { maximumCredits: 14 }, "pricing_changed"],
  ["legacy plan target", { target }, "invalid_request"],
 ] as const)("rejects %s before admission", async (_case, added, code) => {
  select()
  const response = await start({ ...chatInput, ...added })
  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ failure: { code }, reserved: false })
  expect(mocks.context).not.toHaveBeenCalled()
  expect(bounded.start).not.toHaveBeenCalled()
 })
 it("uses the same run identity and canonical saved reply after transport uncertainty", async () => {
  select()
  bounded.start.mockResolvedValue({ state: "unknown", runId: chatInput.id })
  const interrupted = await start()
  expect(interrupted.status).toBe(409)
  expect(await interrupted.json()).toMatchObject({ failure: { code: "run_interrupted" }, reserved: true })
  expect(bounded.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
   input: chatInput, context: scoped, conversation: rootConversation, history: [],
  }))
  mocks.read.mockResolvedValue(saved)
  expect(await getWorkspaceResearch(chatInput.id, chatTarget)).toMatchObject({
   run: { id: chatInput.id, status: "succeeded", credits: 2, result: { summary: "Hello back" } },
  })
  expect(bounded.start).toHaveBeenCalledTimes(1)
  expect(mocks.managedRun).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("reads the authenticated parent and hands only its plain-text exchange to the next run", async () => {
  select()
  const id = ID(75)
  mocks.read.mockResolvedValue(saved)
  bounded.start.mockResolvedValue({ state: "unknown", runId: id })
  await start({ ...chatInput, id, parentRunId: chatInput.id, prompt: "Continue" })
  expect(bounded.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
   conversation: { ...rootConversation, parentId: chatInput.id, turn: 2 },
   history: [{ role: "user", text: chatInput.prompt }, { role: "assistant", text: "Hello back" }],
  }))
 })
 it("does not carry a Managed Agents thread into the bounded profile", async () => {
  select()
  mocks.read.mockResolvedValue({ ...saved, target: { ...saved.target, runtime: "managed_chat" } })
  const reply = await start({ ...chatInput, id: ID(75), parentRunId: chatInput.id, prompt: "Continue" })
  expect(reply.status).toBe(409)
  expect(await reply.json()).toMatchObject({ failure: { code: "conversation_changed" }, reserved: false })
  expect(bounded.start).not.toHaveBeenCalled()
 })
 it("lets the current composer receive the saved terminal result from the same settlement", async () => {
  select()
  mocks.read.mockResolvedValue(saved)
  bounded.start.mockResolvedValue({ state: "pending", runId: chatInput.id })
  const reply = await start()
  expect(reply.ok).toBe(true)
  expect(await reply.json()).toMatchObject({ run: { id: chatInput.id, credits: 2, result: { summary: "Hello back" } } })
  expect(bounded.start).toHaveBeenCalledTimes(1)
 })
 it("routes Stop through the owned run even after generation is disabled", async () => {
  bounded.stop.mockResolvedValue("requested")
  expect(await stopWorkspaceResearch(chatInput.id, chatTarget)).toEqual({ ok: true, requested: true })
  expect(bounded.stop).toHaveBeenCalledExactlyOnceWith({ runId: chatInput.id, actorId: scoped.user.id, organizationId: WORKSPACE })
  expect(mocks.managedStopPort).not.toHaveBeenCalled()
 })
})

describe("default-off managed message route and existing stop action", () => {
 const chatTarget = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
 const chatInput = { ...input, target: chatTarget, prompt: "Hello", maximumCredits: 1, tariffVersion: "managed-plain-chat-v1-proposed" }
 const snapshot = () => ({ version: 1, id: chatInput.id, status: "succeeded", credits: null,
  result: { responseKind: "answer", runId: chatInput.id, target: chatTarget, title: "Answer", summary: "Hello back",
   items: [], questions: [], sources: [] }, resultRevision: 1, applicability: "read_only" })
 const admitted = () => {
  const port = { reserve: vi.fn(async () => ({ state: "reserved" as const, runId: chatInput.id, created: true as const, dispatch: false as const })) }
  mocks.managedPort.mockResolvedValue(port)
  return port
 }
 const selectManaged = () => {
  vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "managed"); vi.stubEnv("OPENAI_PROJECT_ID", "proj_fixture")
  mocks.context.mockResolvedValue({ user: { id: ID(90) }, canvasId: null, graph: graph(), target: chatTarget })
 }
 it("quotes and reserves existing-objective research on the scoped wallet while managed chat is selected", async () => {
  selectManaged()
  vi.stubEnv("WORKSPACE_AI_ENABLED_ORG_ID", WORKSPACE)
  mocks.context.mockResolvedValue({ user: { id: ID(90) }, canvasId: null, graph: graph(), objective: particle(1, "objective"), target })
  expect(await quoteWorkspaceResearch(target)).toMatchObject({ maximumCredits: input.maximumCredits, tariffVersion: input.tariffVersion })
  await handleWorkspaceResearch(request(input))
  expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({ organizationId: WORKSPACE, task: "research" }))
  expect(mocks.managedRun).not.toHaveBeenCalled()
 })
 it("reads and saves through the scoped question port without a new quote/reservation", async () => {
  selectManaged()
  const projection = { id: ID(50), revision: 1, draftRevision: 2 }
  const questions = { read: vi.fn(async () => ({ state: "ready", runId: chatInput.id, question: projection })),
   saveDraft: vi.fn(async () => ({ state: "conflict", runId: chatInput.id, question: projection, dispatch: false })) }
  mocks.questionPort.mockResolvedValue({ state: "managed", conversation: { questions, readAuthority: vi.fn(async () => questionAuthority()) } })
  expect(await readManagedWorkspaceQuestion({ id: chatInput.id, target: chatTarget })).toMatchObject({ state: "ready", question: projection })
  const command = { id: chatInput.id, target: chatTarget, questionId: ID(50), revision: 1, draftRevision: 1, operationId: ID(52), draft: [] }
  expect(await saveManagedWorkspaceQuestionDraft(command)).toMatchObject({ state: "conflict", question: projection })
  expect(questions.saveDraft).toHaveBeenCalledExactlyOnceWith({ questionId: ID(50), revision: 1, draftRevision: 1, operationId: ID(52), draft: [] })
  expect(mocks.questionPort).toHaveBeenCalledWith(expect.objectContaining({ runId: chatInput.id, organizationId: WORKSPACE, actorId: ID(90), questionsEnabled: false }))
  expect(mocks.stagingPolicy).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it.each(["stale", "revoked", "transport", "invalid question operation"])("keeps independent owned Stop available after %s question cancellation", async failure => {
  const cancelQuestion = vi.fn()
  if (failure === "transport") cancelQuestion.mockRejectedValue(new Error("Private failure"))
  else cancelQuestion.mockResolvedValue({ state: "denied", runId: chatInput.id, reason: "question_changed", dispatch: false })
  mocks.questionPort.mockResolvedValue(failure === "revoked" ? { state: "denied", runId: chatInput.id, reason: "access_denied", dispatch: false }
   : { state: "managed", conversation: { questions: { cancelQuestion } } })
  mocks.managedStopPort.mockResolvedValue({ state: "managed", runId: chatInput.id })
  mocks.managedStop.mockResolvedValue({ state: "requested", runId: chatInput.id })
  mocks.context.mockRejectedValue(new Error("Revoked content"))
  const result = await cancelManagedWorkspaceQuestion({ id: chatInput.id, target: chatTarget, questionId: ID(50), revision: 1, draftRevision: 2,
   operationId: failure === "invalid question operation" ? "invalid" : ID(52) })
  expect(result).toEqual({ ok: true, requested: true, questionCanceled: false })
  expect(mocks.managedStop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ operationId: managedNormalChatStopOperationId(chatInput.id) }))
  expect(mocks.context).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it("carries durable waiting through the existing stream without inventing completion", async () => {
  const pendingQuestion = { id: ID(50), revision: 1, draftRevision: 2, state: "pending", canSubmit: true,
   questionnaire: { title: "A question", items: [{ name: "direction", prompt: "Which direction?", description: null,
    required: true, multiple: false, choices: [{ value: "small", label: "Small", description: null }], input: null }] },
   draft: [], lastDraftOperationId: ID(51), receipt: null, cancellation: null }
  const run = { version: 1, id: chatInput.id, status: "running", credits: null, result: null,
   resultRevision: null, applicability: "unavailable", pendingQuestion }
  expect(researchSnapshotSchema.safeParse(run).success).toBe(true)
  expect(researchSnapshotSchema.safeParse({ ...snapshot(), pendingQuestion }).success).toBe(false)
  expect(researchSnapshotSchema.safeParse({ ...run, pendingQuestion: { ...pendingQuestion, providerSessionId: "private" } }).success).toBe(false)
  const response = researchChatStream({ runId: chatInput.id, requestId: chatInput.id, target: chatTarget,
   scope: { organizationId: WORKSPACE, canvasId: null, userId: ID(90) } }, async () => Response.json({ run }))
  const text = await response.text()
  expect(text).toContain('"run.snapshot"'); expect(text).not.toContain('"run.terminal"')
  const receive = createResearchProgressReceiver({ runId: chatInput.id, target: chatTarget, userId: ID(90) }, "chat")
  const events = text.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)))
   .filter(part => part.type === "data-research").map(part => part.data)
  expect(events.map(event => receive(event)?.kind)).toEqual(["run.started", "run.snapshot"])
  expect(receive(events[1])).toBeNull()
  expect(() => receive({ ...events[1], sequence: 3, kind: "run.terminal", payload: { status: "succeeded" } })).toThrow()
 })
 it("uses an explicit existing-run response command with no new quote/reservation fields", () => {
  const command = { id: chatInput.id, target: chatTarget, kind: "managed_question_response", questionId: ID(50),
   revision: 1, draftRevision: 2, operationId: ID(52), mode: "answer" }
  expect(managedQuestionResponseRequestSchema.safeParse(command).success).toBe(true)
  expect(managedQuestionResponseRequestSchema.safeParse({ ...command, providerSessionId: "private" }).success).toBe(false)
  expect(managedQuestionResponseRequestSchema.safeParse({ ...command, maximumCredits: 0 }).success).toBe(false)
 })
 const policyId = "66666666-6666-4666-8666-666666666666"
 const selectStaging = () => {
  selectManaged(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENVIRONMENT", "staging"); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID", policyId)
  vi.stubEnv("VERCEL", "1"); vi.stubEnv("VERCEL_TARGET_ENV", "staging")
 }
 const ready = () => ({ state: "ready", binding: { policyId, environment: "staging", providerProjectId: "proj_fixture" },
  expiresAt: "2026-11-17T00:00:00.000Z", allowanceMicrodollars: 1_000_000, submissionsUsed: 3, remainingSubmissions: 17,
  activeNewTurns: 0, memberMaxCredits: 0, maximumProviderExposureMicrodollars: null, providerExpenseState: "unknown", dispatch: false })
 const stagingInput = () => ({ ...chatInput, maximumCredits: 0, billingMode: "staging_allowance", tariffVersion: "managed-plain-chat-staging-v1" })
 describe("uploaded CSV budget", () => {
  const question = "How much did we spend on Outreach?"
  const file = {
   name: "campaign-budget.csv",
   content: "Category,USD\nOutreach,350.10\nMaterials,800\nOutreach,245.20\nTravel,200\nOutreach,275.05\n",
  }
  const source = { actorId: ID(90), root: null, question, reference: { id: ID(81), revision: ID(82) } }
  const prompt = JSON.stringify({ message: question, attachedText: file })
  const selectBudget = () => {
   selectStaging()
   vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ATTACHMENTS", "1")
   mocks.chat.mockResolvedValue({ data: file, error: null })
  }
  const budgetInput = () => ({ ...stagingInput(), prompt })

  it.each([null, ID(83)])("rechecks the attachment before admitting the exact reply (chat root %s)", async root => {
   selectBudget()
   const port = admitted()
   const value = { ...budgetInput(), ...(root ? { parentRunId: ID(84) } : {}) }
   const expectedReply = {
    kind: "uploaded_csv_budget", name: file.name, category: "Outreach", total: "870.35",
    rows: [[2, 13, 28], [4, 43, 58], [6, 70, 85]],
   }
   const saved = snapshot()
   mocks.managedRun.mockResolvedValue({
    state: "recorded", runId: chatInput.id,
    snapshot: { ...saved, result: { ...saved.result, summary: JSON.stringify(expectedReply) } },
   })

   const response = await executeWorkspaceResearch(request(value), undefined, undefined, undefined, { ...source, root })
   expect(mocks.managedRun).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ budgetReply: expect.any(String) }))
   expect(JSON.parse(mocks.managedRun.mock.calls[0][0].budgetReply)).toEqual(expectedReply)
   expect(response.status).toBe(200)
   expect(JSON.parse((await response.json()).run.result.summary)).toEqual(expectedReply)
   expect(mocks.chat).toHaveBeenCalledExactlyOnceWith("private_chat_attachment", {
    p_org: WORKSPACE, p_actor: source.actorId, p_canvas: null, p_conversation: root ?? chatInput.id,
    p_existing: Boolean(root), p_file: null, p_reference: source.reference,
   })
   expect(mocks.chat.mock.invocationCallOrder[0]).toBeLessThan(port.reserve.mock.invocationCallOrder[0])
   expect(port.reserve).toHaveBeenCalledTimes(1)
  })

  it.each([
   ["revoked", "42501", source.actorId, file.content, true],
   ["stale revision", "P0002", source.actorId, file.content, true],
   ["changed content", null, source.actorId, file.content.replace("350.10", "350.11"), true],
   ["mismatched actor", null, ID(91), file.content, false],
  ] as const)("refuses %s before reserving or using a provider", async (_case, code, actorId, content, expectedRead) => {
   selectBudget()
   mocks.chat.mockResolvedValue(code ? { data: null, error: { code } } : { data: { ...file, content }, error: null })
   const response = await executeWorkspaceResearch(request(budgetInput()), undefined, undefined, undefined, { ...source, actorId })
   expect(response.status).toBe(409)
   expect(await response.json()).toMatchObject({ reserved: false, failure: { code: "sources_changed" } })
   expect(mocks.chat).toHaveBeenCalledTimes(expectedRead ? 1 : 0)
   expect(mocks.managedPort).not.toHaveBeenCalled()
   expect(mocks.reserve).not.toHaveBeenCalled()
   expect(mocks.managedRun).not.toHaveBeenCalled()
   expect(mocks.managedClient).not.toHaveBeenCalled()
   expect(mocks.provider).not.toHaveBeenCalled()
  })

  it("does not accept client-supplied upload metadata as a trusted source", async () => {
   selectBudget()
   const forged = await handleWorkspaceResearch(request({ ...budgetInput(), uploadedBudget: source }))
   expect(await forged.json()).toMatchObject({ failure: { code: "invalid_request" }, reserved: false })
   expect(mocks.managedPort).not.toHaveBeenCalled()
   admitted()
   mocks.managedRun.mockResolvedValue({ state: "recorded", runId: chatInput.id, snapshot: snapshot() })
   const response = await handleWorkspaceResearch(request(budgetInput()))
   expect(response.status).toBe(200)
   expect(mocks.chat).not.toHaveBeenCalled()
   expect(mocks.managedRun.mock.calls[0][0]).not.toHaveProperty("budgetReply")
  })
 })
 const selectNative = () => {
  selectStaging();vi.stubEnv("WORKSPACE_AI_MANAGED_NATIVE_CONTEXT_ENABLED","1")
  return managedNormalChatDeployment()
 }
 const nativePrepared = (configurationHash:string) => {
  const disclosure=knowledgeDisclosure({id:"document:mission",kind:"document",title:"Mission",href:"/workspace",revision:null,
   content:"Authorized native text",contentAvailable:true},"read",6000)
  const binding=managedChatNativeContextSchema.parse({profileHash:configurationHash,sourceId:disclosure.id,sourceVersion:"b".repeat(64),snapshotVersion:"c".repeat(64),
   disclosureHash:createHash("sha256").update(JSON.stringify(disclosure)).digest("hex"),
   dependencies:{version:1,contextFingerprint:"d".repeat(64),records:[{id:disclosure.id,kind:"document",fingerprint:"e".repeat(64)}]},
   sources:[{id:disclosure.id,kind:"workspace",title:disclosure.title,href:disclosure.href,revision:disclosure.revision,checkedAt:disclosure.evidence.checkedAt,evidence:disclosure.evidence}]})
  return {state:"prepared" as const,runId:chatInput.id,binding,disclosure}
 }
 const nativeInput = (deployment:ReturnType<typeof selectNative>,context=[{id:"document:mission",revision:null as string|null}]) =>
  ({...stagingInput(),tariffVersion:deployment.configuration.tariff.version,context})
 it("managed native route advertises capability only for the exact policy profile and passes one authoritative disclosure",async()=>{
  const deployment=selectNative(), prepared=nativePrepared(deployment.configuration.configurationHash), port=admitted()
  mocks.stagingPolicy.mockResolvedValue({...ready(),nativeContextProfileHash:deployment.configuration.configurationHash})
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({nativeContext:{sourceKind:"native_document",maximumSources:1,maximumCharacters:6000}})
  mocks.nativePrepare.mockResolvedValue(prepared);mocks.managedRun.mockResolvedValue({state:"recorded",runId:chatInput.id,snapshot:snapshot()})
  expect((await handleWorkspaceResearch(request(nativeInput(deployment)))).ok).toBe(true)
  expect(mocks.nativePrepare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({runId:chatInput.id,reference:{id:"document:mission",revision:null},configuration:deployment.configuration}))
  expect(mocks.managedPort).toHaveBeenCalledWith(expect.objectContaining({nativeContext:prepared.binding}))
  expect(mocks.managedRun).toHaveBeenCalledWith(expect.objectContaining({nativeDisclosure:prepared.disclosure}))
  expect(port.reserve).toHaveBeenCalledTimes(1)
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.file).not.toHaveBeenCalled();expect(mocks.config).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects a stale native selection before admission and passes only the new saved passage for the same question", async () => {
  const deployment = selectNative()
  const { prepareManagedNativeContext } = await vi.importActual<typeof import("@/features/workspace-ai/server/managed-conversation")>("@/features/workspace-ai/server/managed-conversation")
  mocks.nativePrepare.mockImplementation(prepareManagedNativeContext)
  const sourceId = "document:native-guide"
  const oldSection = { id: "native-guide", title: "Board handbook", slug: "native-guide", lastUpdated: "2026-11-24T21:00:00.000Z",
   content: "<p>The board workshop meets in the Cedar Room.</p>" }
  const passage = "The board workshop meets in the Juniper Room."
  const currentSection = { ...oldSection, lastUpdated: "2026-11-24T22:00:00.000Z", content: `<p>${passage}</p>` }
  const sourceVersion = createHash("sha256").update(JSON.stringify(currentSection)).digest("hex")
  mocks.chat.mockImplementation(async (command, args) => {
   expect(command).toBe("manage_workspace_ai_conversation")
   expect(args).toMatchObject({ p_action: "native_source", p_id: chatInput.id, p_org_id: WORKSPACE, p_actor_id: ID(90), p_payload: { sourceId, canvasId: null } })
   return { data: { state: "native_source", runId: chatInput.id, organizationId: WORKSPACE, actorId: ID(90), canvasId: null,
    configurationHash: deployment.configuration.configurationHash, policyId, sourceId, sourceVersion, snapshotVersion: "c".repeat(64), section: currentSection }, error: null }
  })
  const prompt = "Which room hosts the board workshop?"
  const send = (revision: string) => handleWorkspaceResearch(request({ ...nativeInput(deployment, [{ id: sourceId, revision }]), prompt }))
  const stale = await send(oldSection.lastUpdated)
  expect(stale.status).toBe(409)
  expect(await stale.json()).toMatchObject({ failure: { code: "sources_changed" }, reserved: false })
  expect(mocks.managedPort).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
  expect(mocks.managedRun).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()

  const port = admitted()
  mocks.managedRun.mockResolvedValue({ state: "recorded", runId: chatInput.id, snapshot: snapshot() })
  const fresh = await send(currentSection.lastUpdated)
  expect(await mocks.nativePrepare.mock.results.at(-1)?.value).toMatchObject({ state: "prepared" })
  expect(await fresh.json()).toMatchObject({ run: snapshot() })
  expect(fresh.status).toBe(200)
  expect(mocks.managedPort).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ request: expect.objectContaining({ prompt }),
   nativeContext: expect.objectContaining({ sourceId, sourceVersion, sources: [expect.objectContaining({ title: oldSection.title,
    href: "/workspace/roadmap/native-guide?returnTo=%2Fworkspace%3Fdrawer%3Ddocuments", revision: currentSection.lastUpdated,
    evidence: expect.objectContaining({ location: { kind: "reader_text", start: 0, end: passage.length } }) })] }) }))
  expect(mocks.managedRun).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nativeDisclosure: expect.objectContaining({ id: sourceId,
   title: oldSection.title, revision: currentSection.lastUpdated, content: passage }) }))
  expect(JSON.stringify(mocks.managedRun.mock.calls[0][0].nativeDisclosure)).not.toContain("Cedar Room")
  expect(port.reserve).toHaveBeenCalledTimes(1)
 })
 it.each([
  { code: "40001", at: "native_ready", inherited: false, failure: "sources_changed", reserved: false },
  { code: "42501", at: "native_ready", inherited: false, failure: "sources_changed", reserved: false },
  { code: "40001", at: "native_ready", inherited: true, failure: "conversation_changed", reserved: false },
  { code: "42501", at: "native_ready", inherited: true, failure: "conversation_changed", reserved: false },
  { code: "40001", at: "parent", inherited: true, failure: "conversation_changed", reserved: false },
  { code: "42501", at: "parent", inherited: true, failure: "conversation_changed", reserved: false },
  { code: "transport", at: "parent", inherited: true, failure: "verification_unavailable", reserved: false },
  { code: "transport", at: "native_ready", inherited: false, failure: "reservation_uncertain", reserved: true },
 ])("keeps native admission $code at $at distinct from transport loss (inherited $inherited)", async ({ code, at, inherited, failure, reserved }) => {
  const deployment = selectNative(), configurationHash = deployment.configuration.configurationHash
  const { createManagedConversationPort } = await vi.importActual<typeof import("@/features/workspace-ai/server/managed-conversation")>("@/features/workspace-ai/server/managed-conversation")
  const prepared = nativePrepared(configurationHash), parentRunId = ID(50), actorId = ID(90)
  mocks.managedPort.mockImplementation(createManagedConversationPort)
  mocks.nativePrepare.mockResolvedValue(prepared)
  const calls: string[] = []
  mocks.chat.mockImplementation(async (command, args) => {
   expect(command).toBe("manage_workspace_ai_conversation")
   calls.push(args.p_action)
   if (args.p_action === at) {
    if (at === "native_ready") expect(args.p_payload).toMatchObject({ inheritNativeContext: inherited, nativeContext: prepared.binding })
    if (code === "transport") throw new TypeError("Connection dropped")
    return { data: null, error: { code, message: "Private database detail" } }
   }
   if (args.p_action === "parent") return { data: { state: "authorized", status: "succeeded", targetRevision: 0, canvasId: null,
    identity: { runId: parentRunId, organizationId: WORKSPACE, actorId, conversationId: parentRunId, parentRunId: null,
     turn: 1, draftRevision: 0, configurationHash, accessRevision: "a".repeat(64), inputHash: "b".repeat(64) },
    providerSessionId: "session", rootTurnId: "root", previousRootTurnId: null, knownRootTurnIds: [],
    nativeContextProfileHash: configurationHash, nativeContext: prepared.binding }, error: null }
   throw new Error("Unexpected conversation operation")
  })
  const body = inherited ? { ...nativeInput(deployment, []), parentRunId } : nativeInput(deployment)
  const rejected = await handleWorkspaceResearch(request(body))
  const response = await rejected.json()
  expect(rejected.status).toBe(409)
  expect(response).toMatchObject({ failure: { code: failure }, reserved })
  expect(JSON.stringify(response)).not.toContain("Private database detail")
  expect(calls).toEqual(at === "parent" ? ["parent"] : inherited ? ["parent", "native_ready"] : ["native_ready"])
  expect(mocks.managedRun).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it.each([undefined,null,"f".repeat(64)])("managed native route withholds capability on missing/null/foreign native policy hash: %j",async nativeContextProfileHash=>{
  const deployment=selectNative()
  mocks.stagingPolicy.mockResolvedValue({...ready(),questionProfileHash:deployment.configuration.configurationHash,nativeContextProfileHash})
  expect(await quoteWorkspaceResearch(chatTarget)).toHaveProperty("error")
  expect(mocks.nativePrepare).not.toHaveBeenCalled();expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it.each([undefined,ID(50)])("managed native route keeps a zero-source root/continuation on the capability profile (parent %j)",async parentRunId=>{
  const deployment=selectNative(), port=admitted()
  mocks.managedRun.mockResolvedValue({state:"recorded",runId:chatInput.id,snapshot:snapshot()})
  const response=await handleWorkspaceResearch(request({...nativeInput(deployment,[]),...(parentRunId?{parentRunId}:{})}))
  expect(response.ok).toBe(true)
  expect(mocks.nativePrepare).not.toHaveBeenCalled()
  expect(mocks.managedPort).toHaveBeenCalledWith(expect.not.objectContaining({nativeContext:expect.anything()}))
  expect(mocks.managedPort.mock.calls.every(([input])=>input.configurationHash===deployment.configuration.configurationHash)).toBe(true)
  expect(port.reserve).toHaveBeenCalledTimes(1)
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.file).not.toHaveBeenCalled()
 })
 it("managed native route rejects selected context when capability is OFF before authentication/admission",async()=>{
  selectStaging()
  mocks.stagingPolicy.mockResolvedValue({...ready(),nativeContextProfileHash:"f".repeat(64)})
  expect(await quoteWorkspaceResearch(chatTarget)).not.toHaveProperty("nativeContext")
  mocks.context.mockClear()
  const body={...stagingInput(),context:[{id:"document:mission",revision:null}]}
  expect(researchRequestSchema.safeParse(body).success).toBe(true)
  expect((await handleWorkspaceResearch(request(body))).ok).toBe(false)
  expect(mocks.context).not.toHaveBeenCalled();expect(mocks.nativePrepare).not.toHaveBeenCalled();expect(mocks.managedPort).not.toHaveBeenCalled();expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it("managed native route preserves the old chat and requests an explicit new thread on profile transition",async()=>{
  const deployment=selectNative()
  mocks.managedPort.mockRejectedValue(Object.assign(new Error("Private profile detail"),{reason:"profile_changed"}))
  const response=await handleWorkspaceResearch(request({...nativeInput(deployment,[]),parentRunId:ID(50)}))
  expect(await response.json()).toEqual({error:"Start a new chat to use the updated AI capabilities. Your previous chat is saved.",failure:{code:"managed_profile_changed"},reserved:false})
  expect(mocks.managedRun).not.toHaveBeenCalled();expect(mocks.managedClient).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it.each(["denied","unknown"])("managed native route preserves %s producer failure without reservation/fallback",async state=>{
  const deployment=selectNative()
  mocks.nativePrepare.mockResolvedValue({state,runId:chatInput.id,reason:state==="denied"?"source_changed":"native_context_unavailable",dispatch:false})
  expect((await handleWorkspaceResearch(request(nativeInput(deployment)))).ok).toBe(false)
  expect(mocks.managedPort).not.toHaveBeenCalled();expect(mocks.managedRun).not.toHaveBeenCalled();expect(mocks.managedClient).not.toHaveBeenCalled()
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.file).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each([
  {context:[{id:"document:one",revision:null},{id:"document:two",revision:null}]},
  {context:[{id:"file:upload",revision:null}]},{context:[{id:"person:contact",revision:null}]},{context:[{id:"particle:objective",revision:null}]},
  {context:[{id:"document:one",revision:null,content:"Injected source"}]},
 ])("managed native schema rejects unsupported references without weakening positive-credit requests: %j",async value=>{
  selectNative()
  expect(researchRequestSchema.safeParse({...stagingInput(),...value}).success).toBe(false)
  expect((await handleWorkspaceResearch(request({...stagingInput(),...value}))).ok).toBe(false)
  expect(mocks.context).not.toHaveBeenCalled();expect(mocks.nativePrepare).not.toHaveBeenCalled();expect(mocks.managedPort).not.toHaveBeenCalled()
 })
 it("managed native schema retains other staging restrictions and existing positive-credit multisource parsing",()=>{
  const references=[{id:"file:upload",revision:null},{id:"person:contact",revision:null}]
  expect(researchRequestSchema.safeParse({...chatInput,maximumCredits:1,context:references}).success).toBe(true)
  expect(researchRequestSchema.safeParse({...stagingInput(),context:[]}).success).toBe(true)
  expect(researchRequestSchema.safeParse({...stagingInput(),context:[{id:"document:mission",revision:null}]}).success).toBe(true)
  expect(researchRequestSchema.safeParse({...stagingInput(),embeddingApproval:"approved"}).success).toBe(false)
  expect(researchRequestSchema.safeParse({...stagingInput(),publicResearch:{version:1,destination:"openai_web_search",brief:"Public community garden planning",approved:true}}).success).toBe(false)
  expect(researchRequestSchema.safeParse({...stagingInput(),maximumCredits:1}).success).toBe(false)
 })
 const localProject = "proj_9fuec1Uk2s9xPos2mrUzloNn", localPolicy = "e9c195b3-cc4e-53f1-90e3-92e413111c28"
 const localScope = { origin: "http://localhost:3190", host: "localhost:3190", urlOrigin: "http://localhost:3190", resolvedSupabaseUrl: "https://zsgpmivauqfsnrqbrgqb.supabase.co" }
 const localRequest = (body: unknown = stagingInput(), origin = localScope.origin, host = localScope.host, url = localScope.origin) =>
  new Request(`${url}/api/workspace-ai/research`, { method: "POST", headers: { origin, host, "Content-Type": "application/json" }, body: JSON.stringify(body) })
 const selectLocal = () => {
  selectStaging(); vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", "")
  vi.stubEnv("OPENAI_PROJECT_ID", localProject); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID", localPolicy)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_ENABLED", "1"); vi.stubEnv("WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED", "")
  mocks.localSupabaseUrl = localScope.resolvedSupabaseUrl
  mocks.actionHeaders.mockResolvedValue(new Headers({ origin: localScope.origin, host: localScope.host }))
  const candidate = managedNormalChatDeployment(localScope)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_APPROVED_HASH", candidate.configuration.configurationHash)
  return managedNormalChatDeployment(localScope)
 }
 it("recovers the saved local question through the real question loader and public status action", async () => {
  selectLocal()
  vi.stubEnv("WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED", "1")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID", "e1d9accb-cbed-5d75-8ad7-6f2799f21188")
  const deployment = managedNormalChatDeployment(localScope)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_APPROVED_HASH", deployment.configuration.configurationHash)
  expect(deployment.configuration.configurationHash).toBe("44e10482e4c7cc0a68901c2cd51f2edb34d5d84c1e876db18f9b541172960676")
  const runId = "acce01d3-ff9a-49ae-8893-fd979f04ce23", actorId = "159ca5a7-024d-4dc1-abf0-5a53400ee683"
  const target = { mode: "new_objective" as const, organizationId: actorId, canvasId: null, revision: 0 }
  const pendingQuestion = { id: "a24ff712-ce9f-4aad-b2b0-7a98b3e9793f", revision: 1, draftRevision: 0, state: "pending", canSubmit: true,
   questionnaire: { title: "Choose a format", items: [{ name: "format", prompt: "Which format should I use?", description: null,
    required: true, multiple: false, choices: [{ value: "brief", label: "Brief", description: null }, { value: "detailed", label: "Detailed", description: null }], input: null }] },
   draft: [], lastDraftOperationId: null, receipt: null, cancellation: null }
  const identity = { runId, organizationId: actorId, actorId, conversationId: runId, parentRunId: null, turn: 1, draftRevision: 0,
   configurationHash: deployment.configuration.configurationHash, accessRevision: "a".repeat(64), inputHash: "b".repeat(64) }
  mocks.context.mockResolvedValue({ user: { id: actorId }, canvasId: null, graph: graph([]), target })
  mocks.read.mockResolvedValue({ id: runId, status: "running", target: { ...target, kind: "particle_research", runtime: "managed_chat", userId: actorId,
   conversation: { id: runId, parentId: null, turn: 1, draftRevision: 0 } }, prompt: "Choose a format", proposal: null, charged_credits: null, cancel_requested_at: null })
  const actual = await vi.importActual<typeof import("@/features/workspace-ai/server/managed-conversation")>("@/features/workspace-ai/server/managed-conversation")
  mocks.questionPort.mockImplementation(actual.loadManagedQuestionConversationPort)
  mocks.chat.mockImplementation(async (name: string, args: { p_action?: string; p_payload?: unknown }) => {
   if (name === "manage_workspace_research_conversation") return { data: { deleted: false }, error: null }
   expect(name).toBe("manage_workspace_ai_managed_question")
   expect(args.p_payload).toEqual({ configurationHash: identity.configurationHash, questionsEnabled: true })
   return { data: args.p_action === "load" ? { state: "loaded", runId, identity, canvasId: null, prompt: "Choose a format" }
    : { state: "ready", runId, question: pendingQuestion }, error: null }
  })
  const recovered = await readResearchRun(runId, target)
  expect(mocks.questionPort.mock.calls).toEqual([[{ runId, organizationId: actorId, actorId,
   configurationHash: identity.configurationHash, questionsEnabled: true }]])
  expect(await mocks.questionPort.mock.results[0].value).toMatchObject({ state: "managed" })
  expect(mocks.chat.mock.calls.filter(([name]) => name === "manage_workspace_ai_managed_question").map(([, args]) => args)).toEqual([
   { p_action: "load", p_id: runId, p_org_id: actorId, p_actor_id: actorId, p_payload: { configurationHash: identity.configurationHash, questionsEnabled: true } },
   { p_action: "read", p_id: runId, p_org_id: actorId, p_actor_id: actorId, p_payload: { configurationHash: identity.configurationHash, questionsEnabled: true } },
  ])
  expect(recovered).toMatchObject({ id: runId, status: "running", pendingQuestion })
  expect(await getWorkspaceResearch(runId, target)).toMatchObject({ run: { id: runId, status: "running", pendingQuestion } })
  expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it("explicit localhost gate quotes and reserves once without widening the accounting payload", async () => {
  const deployment = selectLocal(), port = admitted()
  mocks.stagingPolicy.mockResolvedValue({ ...ready(), binding: { policyId: localPolicy, environment: "staging", providerProjectId: localProject } })
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ billingMode: "staging_allowance", maximumCredits: 0 })
  mocks.managedRun.mockResolvedValue({ state: "recorded", runId: chatInput.id, snapshot: snapshot() })
  expect(await (await handleWorkspaceResearch(localRequest())).json()).toHaveProperty("run.id", chatInput.id)
  expect(port.reserve).toHaveBeenCalledExactlyOnceWith(deployment.configuration)
  expect(mocks.managedRun).toHaveBeenCalledWith(expect.objectContaining({ localSurface: deployment.localSurface }))
  expect(JSON.stringify(port.reserve.mock.calls[0])).not.toContain("localhost")
  expect(mocks.config).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each(["missing hash", "hosted hash", "local off", "production", "Vercel spoof", "wrong port", "127 alias", "wrong host", "wrong origin", "wrong target", "wrong project", "wrong policy", "backend", "questions"])("explicit localhost gate denies %s before authentication/admission/keys", async failure => {
  selectLocal()
  let origin = localScope.origin, host = localScope.host, url = localScope.origin
  if (failure === "missing hash") vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_APPROVED_HASH", "")
  if (failure === "hosted hash") vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_APPROVED_HASH", "129f4cfa0b4dcfd1855420d6b2aac5fb42c89802193ac8049c10cdcceb5cfa83")
  if (failure === "local off") vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_ENABLED", "0")
  if (failure === "production") vi.stubEnv("NODE_ENV", "production")
  if (failure === "Vercel spoof") { vi.stubEnv("VERCEL", "1"); vi.stubEnv("VERCEL_TARGET_ENV", "staging") }
  if (failure === "wrong port") { origin = "http://localhost:3008"; host = "localhost:3008"; url = origin }
  if (failure === "127 alias") { origin = "http://127.0.0.1:3190"; host = "127.0.0.1:3190"; url = origin }
  if (failure === "wrong host") host = "other.example"
  if (failure === "wrong origin") origin = "https://other.example"
  if (failure === "wrong target") mocks.localSupabaseUrl = "https://production.supabase.co"
  if (failure === "wrong project") vi.stubEnv("OPENAI_PROJECT_ID", "proj_other")
  if (failure === "wrong policy") vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID", ID(60))
  if (failure === "backend") vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "legacy")
  if (failure === "questions") vi.stubEnv("WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED", "1")
  mocks.actionHeaders.mockResolvedValue(new Headers({ origin, host }))
  expect(await quoteWorkspaceResearch(chatTarget)).toHaveProperty("error")
  expect((await handleWorkspaceResearch(localRequest(stagingInput(), origin, host, url))).ok).toBe(false)
  expect(mocks.context).not.toHaveBeenCalled(); expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.stagingPolicy).not.toHaveBeenCalled()
  expect(mocks.managedPort).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
  expect(mocks.config).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("explicit localhost gate rejects a mismatched request URL despite matching Origin and Host", async () => {
  selectLocal()
  expect((await handleWorkspaceResearch(localRequest(stagingInput(), localScope.origin, localScope.host, "http://localhost:3008"))).ok).toBe(false)
  expect(mocks.context).not.toHaveBeenCalled(); expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled()
  expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.config).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("explicit localhost gate keeps owned Stop available after local generation is disabled", async () => {
  selectLocal(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_LOCAL_ENABLED", "0")
  mocks.managedStopPort.mockResolvedValue({ state: "managed", runId: chatInput.id })
  mocks.managedStop.mockResolvedValue({ state: "requested", runId: chatInput.id })
  expect(await stopWorkspaceResearch(chatInput.id, chatTarget)).toEqual({ ok: true, requested: true })
  expect(mocks.context).not.toHaveBeenCalled()
 })
 const selectQuestions = () => { selectStaging(); vi.stubEnv("WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED", "1") }
 const questionAuthority = () => ({ state: "authorized", identity: { runId: chatInput.id, organizationId: WORKSPACE, actorId: ID(90) }, canvasId: null })
 const questionCommand = () => ({ id: chatInput.id, target: chatTarget, kind: "managed_question_response", questionId: ID(50),
  revision: 1, draftRevision: 2, operationId: ID(52), mode: "answer" })
 it.each([undefined, null, "foreign"])("denies an unapproved question profile quote: %s", async questionProfileHash => {
  selectQuestions(); mocks.stagingPolicy.mockResolvedValue({ ...ready(), questionProfileHash })
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "staging_not_authorized" } })
  expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it("quotes only the exact separately authorized question profile", async () => {
  selectQuestions(); mocks.stagingPolicy.mockResolvedValue({ ...ready(), questionProfileHash: managedNormalChatDeployment().configuration.configurationHash })
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ billingMode: "staging_allowance", maximumCredits: 0,
   tariffVersion: "managed-questionnaire-staging-v1", stagingAllowance: { remainingSubmissions: 17, memberBilling: "disabled" } })
 })
 it("blocks browser question response commands when the separate profile switch is OFF", async () => {
  selectStaging()
  expect(await (await handleWorkspaceResearch(request(questionCommand()))).json()).toMatchObject({ failure: { code: "admission_closed" }, reserved: true })
  expect(mocks.questionPort).not.toHaveBeenCalled(); expect(mocks.questionRun).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it.each(["canvas", "actor", "organization"])("denies a mismatched %s before reading, drafting or claiming an answer", async mismatch => {
  selectQuestions()
  const base = questionAuthority()
  const authority = { ...base, ...(mismatch === "canvas" ? { canvasId: ID(55) } : { identity: { ...base.identity,
   ...(mismatch === "actor" ? { actorId: ID(91) } : { organizationId: ID(56) }) } }) }
  const questions = { read: vi.fn(), saveDraft: vi.fn(), claimResponse: vi.fn() }
  mocks.questionPort.mockResolvedValue({ state: "managed", conversation: { questions, readAuthority: vi.fn(async () => authority) } })
  expect(await readManagedWorkspaceQuestion({ id: chatInput.id, target: chatTarget })).toMatchObject({ state: "denied", reason: "access_denied" })
  expect(await saveManagedWorkspaceQuestionDraft({ id: chatInput.id, target: chatTarget, questionId: ID(50), revision: 1, draftRevision: 2, operationId: ID(52), draft: [] })).toMatchObject({ state: "denied", reason: "access_denied" })
  expect(await (await handleWorkspaceResearch(request(questionCommand()))).json()).toMatchObject({ failure: { code: "access_denied" }, reserved: true })
  expect(questions.read).not.toHaveBeenCalled(); expect(questions.saveDraft).not.toHaveBeenCalled(); expect(questions.claimResponse).not.toHaveBeenCalled()
  expect(mocks.questionRun).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it("opens a deferred same-run answer stream after one response claim and no reservation", async () => {
  selectQuestions(); vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "1"); vi.useFakeTimers()
  const claim = { state: "claimed", runId: chatInput.id, questionId: ID(50), revision: 1, draftRevision: 2, operationId: ID(52), dispatch: true }
  const claimResponse = vi.fn(async () => claim)
  mocks.questionPort.mockResolvedValue({ state: "managed", conversation: { questions: { claimResponse }, readAuthority: vi.fn(async () => questionAuthority()) } })
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  mocks.questionRun.mockImplementation(async (value: import("@/features/workspace-ai/managed-types").ManagedQuestionResponseInput) => {
   const revision = { questionId: value.request.questionId, revision: value.request.revision, draftRevision: value.request.draftRevision,
    operationId: value.request.operationId, kind: value.request.mode }
   expect(await value.port.questions!.claimResponse(revision)).toMatchObject({ state: "claimed" })
   expect(await value.port.questions!.claimResponse(revision)).toMatchObject({ state: "unknown" })
   await pending
   return { state: "recorded", runId: chatInput.id, snapshot: snapshot() }
  })
  const value = request(questionCommand()); value.headers.set("x-coach-house-chat", "1")
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
   const response = await handleWorkspaceResearch(value); reader = response.body!.getReader()
   const decoder = new TextDecoder(); let text = decoder.decode((await reader.read()).value)
   expect(text).toContain('"start"')
   while (!text.includes('"run.started"')) text += decoder.decode((await reader.read()).value)
   await vi.advanceTimersByTimeAsync(10000)
   while (!text.includes('"phase.changed"')) text += decoder.decode((await reader.read()).value)
   expect(claimResponse).toHaveBeenCalledTimes(1); expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.managedRun).not.toHaveBeenCalled()
   finish()
   for (;;) { const part = await reader.read(); if (part.done) break; text += decoder.decode(part.value) }
   expect(text).toContain('"run.terminal"'); expect(vi.getTimerCount()).toBe(0)
  } finally { finish(); await reader?.cancel(); vi.useRealTimers() }
 })
 it.each(["unknown", "denied"])("preserves the same run without SDK work on %s answer claim", async state => {
  selectQuestions()
  mocks.questionPort.mockResolvedValue({ state: "managed", conversation: { readAuthority: vi.fn(async () => questionAuthority()), questions: { claimResponse: vi.fn(async () => state === "unknown"
   ? { state, runId: chatInput.id, questionId: ID(50), operationId: ID(52), reason: "question_unavailable", dispatch: false }
   : { state, runId: chatInput.id, reason: "work_exhausted", dispatch: false }) } } })
  expect(await (await handleWorkspaceResearch(request(questionCommand()))).json()).toMatchObject({ reserved: true,
   failure: { code: state === "unknown" ? "run_interrupted" : "work_exhausted" } })
  expect(mocks.questionRun).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it("keeps custom chat on the managed executor when the legacy backend is selected", async () => {
  vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "legacy")
  expect(await quoteWorkspaceResearch(chatTarget, undefined, true)).toMatchObject({ failure: { code: "ai_disabled" } })
  const req = request(chatInput)
  req.headers.set("x-managed-only", "1")
  expect(await (await handleWorkspaceResearch(req)).json()).toMatchObject({ reserved: false, failure: { code: "ai_disabled" } })
  expect(mocks.account).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects an arbitrary funded ceiling even when its hash and nonempty evidence match", async () => {
  selectManaged()
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1")
  const { configuration } = managedNormalChatDeployment()
  vi.stubEnv("WORKSPACE_AI_MANAGED_COMMERCIAL_PROFILE", JSON.stringify({
    configurationHash: configuration.configurationHash, boundEvidence: "offline-test-profile",
    maximumProviderExposureMicrodollars: 20000, sessionSpendLimitCents: 1,
    tariff: { ...configuration.tariff, version: "fixture-paid" },
  }))
  try {
    expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "provider_exposure_unbounded" } })
    expect(mocks.account).not.toHaveBeenCalled()
    expect(mocks.managedRun).not.toHaveBeenCalled()
    expect(mocks.reserve).not.toHaveBeenCalled()
  } finally { vi.stubEnv("WORKSPACE_AI_MANAGED_COMMERCIAL_PROFILE", undefined) }
 })
 it("quotes the authorized submission allowance without inventing a credit balance or provider ceiling", async () => {
  selectStaging(); mocks.stagingPolicy.mockResolvedValue(ready())
  expect(await quoteWorkspaceResearch(chatTarget)).toEqual({ billingMode: "staging_allowance", maximumCredits: 0,
   tariffVersion: "managed-plain-chat-staging-v1", provider: "OpenAI", model: "gpt-6.1-sol",
   stagingAllowance: { maximumSubmissions: 20, remainingSubmissions: 17, expiresAt: ready().expiresAt, memberBilling: "disabled" } })
  expect(mocks.stagingPolicy).toHaveBeenCalledExactlyOnceWith({ policyId, environment: "staging", providerProjectId: "proj_fixture",
   organizationId: WORKSPACE, actorId: ID(90) })
  expect(mocks.account).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled()
 })
 it.each(["staging_disabled", "staging_not_authorized", "staging_expired", "staging_quota_exhausted", "staging_capacity_busy",
  "staging_allowance_unapproved", "staging_allowance_observed_exhausted"])("keeps staging policy denial explicit: %s", async reason => {
  selectStaging(); mocks.stagingPolicy.mockResolvedValue({ state: "denied", policyId, reason, dispatch: false })
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: reason } })
  expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it.each(["unknown", "foreign project", "foreign policy"])("withholds a quote on %s policy readback", async failure => {
  selectStaging()
  mocks.stagingPolicy.mockResolvedValue(failure === "unknown" ? { state: "unknown", policyId, reason: "accounting_unavailable", dispatch: false }
   : { ...ready(), binding: { ...ready().binding, ...(failure === "foreign project" ? { providerProjectId: "proj_foreign" } : { policyId: chatInput.id }) } })
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "admission_unavailable" } })
  expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it.each(["missing Vercel", "preview", "production", "missing policy"])("requires the trusted custom staging binding: %s", async failure => {
  selectStaging()
  if (failure === "missing Vercel") vi.stubEnv("VERCEL", "")
  else if (failure === "missing policy") vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_STAGING_POLICY_ID", "")
  else vi.stubEnv("VERCEL_TARGET_ENV", failure)
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "staging_not_authorized" } })
  const response = await handleWorkspaceResearch(request(stagingInput()))
  expect(await response.json()).toMatchObject({ failure: { code: "staging_not_authorized" }, reserved: false })
  expect(mocks.stagingPolicy).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it("keeps the staging generation switch OFF despite a complete deployment binding", async () => {
  selectStaging(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "")
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "ai_disabled" } })
  expect(await (await handleWorkspaceResearch(request(stagingInput()))).json()).toMatchObject({ failure: { code: "ai_disabled" }, reserved: false })
  expect(mocks.stagingPolicy).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled()
 })
 it("passes the trusted policy into exactly one zero-member-credit admission", async () => {
  selectStaging(); const port = admitted()
  mocks.managedRun.mockImplementation(async (value: ManagedNormalChatInput) => {
   expect(await value.port.reserve(value.configuration)).toMatchObject({ state: "reserved" })
   return { state: "recorded", runId: chatInput.id, snapshot: snapshot() }
  })
  expect(await (await handleWorkspaceResearch(request(stagingInput()))).json()).toHaveProperty("run.id", chatInput.id)
  expect(port.reserve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ staging: { policyId, environment: "staging", providerProjectId: "proj_fixture" },
   maxCredits: 0, maximumProviderExposureMicrodollars: null, boundEvidence: null, memberBillingEnabled: false }))
  expect(mocks.stagingPolicy).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled(); expect(mocks.settle).not.toHaveBeenCalled()
 })
 it("requires the current staging agreement and tariff before admission", async () => {
  selectStaging()
  expect(await (await handleWorkspaceResearch(request(chatInput))).json()).toMatchObject({ failure: { code: "staging_not_authorized" }, reserved: false })
  expect(await (await handleWorkspaceResearch(request({ ...stagingInput(), tariffVersion: "stale" }))).json()).toMatchObject({ failure: { code: "pricing_changed" }, reserved: false })
  expect(mocks.managedPort).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
 })
 it("keeps zero-credit staging agreement explicit and ordinary/form requests positive", () => {
  expect(researchRequestSchema.safeParse({ ...chatInput, maximumCredits: 0 }).success).toBe(false)
  expect(researchRequestSchema.safeParse({ ...chatInput, billingMode: "staging_allowance" }).success).toBe(false)
  expect(researchRequestSchema.safeParse({ ...chatInput, maximumCredits: 0, billingMode: "staging_allowance" }).success).toBe(true)
  expect(researchRequestSchema.safeParse({ ...input, maximumCredits: 0, billingMode: "staging_allowance" }).success).toBe(false)
  expect(researchRequestSchema.safeParse({ ...chatInput, target: { schemaVersion: 2, mode: "create_form", organizationId: WORKSPACE, canvasId: null },
   maximumCredits: 0, billingMode: "staging_allowance" }).success).toBe(false)
 })
 it("cannot select staging through a browser agreement on the ordinary backend", async () => {
  const response = await handleWorkspaceResearch(request({ ...chatInput, maximumCredits: 0, billingMode: "staging_allowance" }))
  expect(await response.json()).toMatchObject({ failure: { code: "staging_not_authorized" }, reserved: false })
  expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled()
 })
 it("denies selected but disabled chat before legacy configuration, ports or credentials", async () => {
  selectManaged()
  const response = await handleWorkspaceResearch(request(chatInput))
  expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ failure: { code: "ai_disabled" }, reserved: false })
  expect(mocks.config).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled(); expect(mocks.managedPort).not.toHaveBeenCalled(); expect(mocks.managedClient).not.toHaveBeenCalled()
  expect(await quoteWorkspaceResearch(chatTarget)).toMatchObject({ failure: { code: "ai_disabled" } })
  expect(mocks.config).not.toHaveBeenCalled()
 })
 it("keeps an unbounded managed denial JSON and never falls back to legacy inference", async () => {
  selectManaged(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1"); vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "1")
  const reserve = vi.fn(async () => ({ state: "denied", runId: chatInput.id, reason: "provider_exposure_unbounded" }))
  mocks.managedPort.mockResolvedValue({ reserve })
  const value = request(chatInput); value.headers.set("x-coach-house-chat", "1")
  const response = await handleWorkspaceResearch(value)
  expect(response.headers.get("content-type")).toContain("application/json")
  expect(await response.json()).toMatchObject({ failure: { code: "provider_exposure_unbounded" }, reserved: false })
  expect(mocks.provider).not.toHaveBeenCalled(); expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.settle).not.toHaveBeenCalled()
  expect(mocks.managedClient).not.toHaveBeenCalled(); expect(mocks.managedRun).not.toHaveBeenCalled(); expect(reserve).toHaveBeenCalledTimes(1)
 })
 it.each([false, true])("preserves the durable plain-answer envelope; chat stream=%s", async stream => {
  selectManaged(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1")
  if (stream) vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "1")
  admitted(); mocks.managedRun.mockResolvedValue({ state: "recorded", runId: chatInput.id, snapshot: snapshot() })
  const value = request(chatInput); value.headers.set("x-coach-house-chat", "1")
  const response = await handleWorkspaceResearch(value)
  if (stream) {
   const text = await response.text(); expect(text).toContain('"run.snapshot"'); expect(text).toContain('"run.terminal"'); expect(text).toContain("Hello back")
  } else expect(await response.json()).toMatchObject({ run: { id: chatInput.id, result: { responseKind: "answer", summary: "Hello back" } } })
  expect(mocks.config).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled(); expect(mocks.settle).not.toHaveBeenCalled()
 })
 it.each(["reservation_uncertain", "run_interrupted"])("preserves unknown app identity without another inference: %s", async failure => {
  selectManaged(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1")
  admitted(); mocks.managedRun.mockResolvedValue({ state: "unknown", runId: chatInput.id, failure, reserved: true })
  const response = await handleWorkspaceResearch(request(chatInput))
  expect(await response.json()).toMatchObject({ failure: { code: failure }, reserved: true })
  expect(mocks.managedRun).toHaveBeenCalledTimes(1); expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("opens the existing stream and heartbeats before deferred completion with exactly one reservation", async () => {
  selectManaged(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ENABLED", "1"); vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "1")
  vi.useFakeTimers()
  const port = admitted()
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  mocks.managedRun.mockImplementation(async (value: ManagedNormalChatInput) => {
   expect(await value.port.reserve(value.configuration)).toMatchObject({ state: "reserved" })
   expect(await value.port.reserve(value.configuration)).toMatchObject({ state: "unknown" })
   await pending
   return { state: "recorded", runId: chatInput.id, snapshot: snapshot() }
  })
  const value = request(chatInput); value.headers.set("x-coach-house-chat", "1")
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
   const response = await handleWorkspaceResearch(value)
   reader = response.body!.getReader()
   const decoder = new TextDecoder()
   let text = decoder.decode((await reader.read()).value)
   expect(text).toContain('"start"')
   while (!text.includes('"run.started"')) text += decoder.decode((await reader.read()).value)
   await vi.advanceTimersByTimeAsync(10_000)
   while (!text.includes('"phase.changed"')) text += decoder.decode((await reader.read()).value)
   expect(text).not.toContain('"run.terminal"')
   expect(port.reserve).toHaveBeenCalledTimes(1)
   finish()
   for (;;) { const part = await reader.read(); if (part.done) break; text += decoder.decode(part.value) }
   expect(text).toContain('"run.snapshot"'); expect(text).toContain('"run.terminal"')
   expect(vi.getTimerCount()).toBe(0)
  } finally { finish(); await reader?.cancel(); vi.useRealTimers() }
 })
 it("stops a managed run after reload while disclosure is denied and policy is off", async () => {
  mocks.managedStopPort.mockResolvedValue({ state: "managed", runId: input.id })
  mocks.managedStop.mockResolvedValue({ state: "requested", runId: input.id })
  mocks.context.mockRejectedValue(new Error("Source access revoked"))
  expect(await stopWorkspaceResearch(input.id, target)).toMatchObject({ ok: true, requested: true })
  expect(mocks.managedStopPort).toHaveBeenCalledWith({ runId: input.id, organizationId: target.organizationId, actorId: ID(90) })
  expect(mocks.managedStop).toHaveBeenCalledWith(expect.objectContaining({ operationId: managedNormalChatStopOperationId(input.id) }))
  expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.context).not.toHaveBeenCalled()
 })
 it("does not fall back to legacy stop after a denied actor or unknown managed lookup", async () => {
  mocks.auth.mockResolvedValue({ user: { id: ID(91) }, activeOrg: { orgId: WORKSPACE } })
  mocks.managedStopPort.mockResolvedValue({ state: "unknown", runId: input.id, reason: "accounting_unavailable" })
  expect(await stopWorkspaceResearch(input.id, target)).toHaveProperty("error")
  expect(mocks.managedStop).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled()
 })
})

describe("opt-in research progress transport",()=>{
 const streamingRequest=()=>{const value=request();value.headers.set("Accept","text/event-stream, application/json");return value}
 it.each(["allowed","revoked","changed","stopped","lookup failed"])("reauthorizes unsaved previews before disclosure: %s", async outcome => {
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  const context=await mocks.context()
  const candidate:ResearchResult={runId:input.id,target,title:"Private candidate",summary:"",questions:[],sources:[],items:[],
   dependencies:{version:1,contextFingerprint:researchContextFingerprint(context),records:[]}}
  mocks.provider.mockResolvedValue({canceled:false,result:candidate,responseId:"response",usage:{input:10,cachedInput:0,output:2}})
  mocks.context.mockResolvedValueOnce(context)
  if(outcome==="revoked") mocks.context.mockRejectedValueOnce(new Error("private access denial"))
  else if(outcome==="changed") mocks.context.mockResolvedValueOnce({...context,objective:{...context.objective,title:"Changed"}})
  const running={id:input.id,status:"running",target:{...target,kind:"particle_research"},proposal:null,charged_credits:null,cancel_requested_at:outcome==="stopped"?"2026-10-31T12:00:00Z":null}
  if(outcome==="lookup failed") mocks.read.mockRejectedValueOnce(new Error("private ledger failure"))
  else if(!["revoked","changed"].includes(outcome)) mocks.read.mockResolvedValueOnce(running)
  mocks.read.mockResolvedValue({ ...running,status:"succeeded",proposal:JSON.stringify(candidate) })
  const wire=await (await handleWorkspaceResearch(streamingRequest())).text()
  expect(wire.includes('"preview.updated"')).toBe(outcome==="allowed")
  const previewFrame=wire.split("\n\n").find(frame=>frame.includes('"preview.updated"'))
  expect((previewFrame ?? "").includes("Private candidate")).toBe(outcome==="allowed")
  expect(previewFrame ?? "").not.toContain("contextFingerprint")
  // A later authorized durable read is independent of the optional preview.
  expect(wire).toContain('"run.snapshot"')
  expect(wire).not.toContain("private access denial");expect(wire).not.toContain("private ledger failure")
  expect(mocks.settle).toHaveBeenCalledTimes(1);expect(mocks.provider).toHaveBeenCalledTimes(1)
  expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it("withholds the final snapshot when source authorization fails after settlement",async()=>{
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  const context=await mocks.context()
  mocks.context.mockResolvedValueOnce(context).mockRejectedValue(new Error("private revoked source"))
  const wire=await (await handleWorkspaceResearch(streamingRequest())).text()
  expect(wire).not.toContain('"run.snapshot"');expect(wire).not.toContain("private revoked source")
  expect(wire).toContain('"recovering"');expect(mocks.settle).toHaveBeenCalledTimes(1)
 })
 it("preserves JSON unless server-side qualification is enabled",async()=>{
  expect((await handleWorkspaceResearch(streamingRequest())).headers.get("content-type")).toContain("application/json")
 })
 it("does not advertise an unsaved preview as ready when settlement fails",async()=>{
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  const context=await mocks.context()
  const candidate:ResearchResult={runId:input.id,target,title:"Unsaved candidate",summary:"",questions:[],sources:[],items:[],
   dependencies:{version:1,contextFingerprint:researchContextFingerprint(context),records:[]}}
  mocks.provider.mockResolvedValue({canceled:false,result:candidate,responseId:"response",usage:{input:10,cachedInput:0,output:2}})
  mocks.read.mockResolvedValue({id:input.id,status:"running",target:{...target,kind:"particle_research"},proposal:null,charged_credits:null,cancel_requested_at:null})
  mocks.settle.mockRejectedValue(new Error("private settlement failure"))
  const wire=await (await handleWorkspaceResearch(streamingRequest())).text()
  expect(wire).toContain('"preview.updated"');expect(wire).toContain('"phase":"recovering"')
  expect(wire).not.toContain('"result.ready"');expect(wire).not.toContain('"run.terminal"')
  expect(wire).not.toContain("private settlement failure")
  expect(mocks.reconcile).toHaveBeenCalledTimes(1);expect(mocks.provider).toHaveBeenCalledTimes(1)
 })
 it("keeps admission failures outside an admitted stream",async()=>{
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  mocks.reserve.mockRejectedValue(new AiAdmissionDenied("credits_unavailable","private"))
  const response=await handleWorkspaceResearch(streamingRequest())
  expect(response.status).toBe(409)
  expect(response.headers.get("content-type")).toContain("application/json")
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("streams only after admission and emits terminal status after settlement/readback",async()=>{
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  mocks.provider.mockImplementation(async({onPhase})=>{
   expect(mocks.claim).toHaveBeenCalledTimes(1)
   onPhase("reading")
   return {canceled:false,result:null,responseId:"response",usage:{input:10,cachedInput:0,output:2}}
  })
  const response=await handleWorkspaceResearch(streamingRequest())
  expect(response.headers.get("content-type")).toContain("text/event-stream")
  const text=await response.text()
  expect(text).toContain('"phase":"reading"');expect(text).toContain('"RUN_ERROR"')
  expect(text).not.toContain(input.prompt)
  expect(mocks.settle).toHaveBeenCalledTimes(1);expect(mocks.read).toHaveBeenCalledTimes(1)
  expect(mocks.settle.mock.invocationCallOrder[0]).toBeLessThan(mocks.read.mock.invocationCallOrder[0])
 })
 it("keeps interrupted generation recoverable without false terminal status",async()=>{
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM","1")
  mocks.provider.mockRejectedValue(new Error("private provider error"))
  const text=await (await handleWorkspaceResearch(streamingRequest())).text()
  expect(text).toContain('"phase":"recovering"')
  expect(text).not.toContain("private provider error");expect(text).not.toContain("run.terminal")
  expect(mocks.reconcile).toHaveBeenCalledWith(input.id,null)
  expect(mocks.reserve).toHaveBeenCalledTimes(1);expect(mocks.provider).toHaveBeenCalledTimes(1)
 })
})
describe("complete request admission capacity", () => {
 it("rejects schema overhead before quoting or reserving, even when the prompt alone fits", async () => {
  const context = await mocks.context(), config = mocks.config()
  const promptOnlyBytes = Buffer.byteLength(JSON.stringify([{role:"user",content:researchPrompt(context, input)}]) + researchInstructions)
  mocks.config.mockReturnValue({...config,maxInputBytes:promptOnlyBytes})
  expect(await quoteWorkspaceResearch(target)).toEqual({error:researchRecovery.context_too_large.message,failure:{code:"context_too_large"}})
  expect(mocks.account).not.toHaveBeenCalled()
  expect(await (await handleWorkspaceResearch(request())).json()).toEqual({error:researchRecovery.context_too_large.message,failure:{code:"context_too_large"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.claim).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.settle).not.toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it("rechecks the actual Unicode request after a context-only quote", async () => {
  const context = await mocks.context(), config = mocks.config()
  const quoteBytes = Buffer.byteLength(JSON.stringify(researchProviderRequest(config,[{role:"user",content:researchPrompt(context,{...input,prompt:""})}])))
  mocks.config.mockReturnValue({...config,maxInputBytes:quoteBytes + 1000})
  expect(await quoteWorkspaceResearch(target)).toEqual({maximumCredits:20,tariffVersion:"test",provider:"OpenAI",model:"fixture",availableCredits:0})
  expect(await (await handleWorkspaceResearch(request({...input,prompt:"界".repeat(1000)}))).json()).toMatchObject({failure:{code:"context_too_large"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each([0,-1])("handles the complete request byte boundary (%s)", async delta => {
  const context = await mocks.context(), config = mocks.config()
  const bytes = Buffer.byteLength(JSON.stringify(researchProviderRequest(config,[{role:"user",content:researchPrompt(context,input)}])))
  mocks.config.mockReturnValue({...config,maxInputBytes:bytes + delta})
  const response = await handleWorkspaceResearch(request())
  expect(response.status).toBe(delta === 0 ? 200 : 400)
  expect(mocks.reserve).toHaveBeenCalledTimes(delta === 0 ? 1 : 0)
  expect(mocks.provider).toHaveBeenCalledTimes(delta === 0 ? 1 : 0)
 })
})

describe("research request boundary",()=>{
 it("rejects a foreign origin before reading data or reserving credits",async()=>{
  expect((await handleWorkspaceResearch(request(input,"https://outside.example"))).status).toBe(403)
  expect(mocks.context).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it("does not spend or call a provider when authorization fails",async()=>{
  mocks.context.mockRejectedValue(new Error("Access denied"))
  expect((await handleWorkspaceResearch(request())).status).toBe(400)
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects changed quotes before spending",async()=>{
  expect((await handleWorkspaceResearch(request({...input,maximumCredits:1}))).status).toBe(400)
  expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it.each(["context","config"] as const)("redacts %s admission exceptions before any reservation",async source=>{
  mocks[source].mockImplementation(()=>{throw new Error("private-email@example.org / database credentials")})
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toEqual({error:researchRecovery.admission_unavailable.message,failure:{code:"admission_unavailable"},reserved:false})
  expect(await quoteWorkspaceResearch(target)).toEqual({error:researchRecovery.admission_unavailable.message,failure:{code:"admission_unavailable"}})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each(["malformed","schema","oversized"])("rejects %s input with fixed guidance before context access",async kind=>{
  const body=kind==="malformed"?"{private invalid body":JSON.stringify(kind==="oversized"?{...input,prompt:"x".repeat(12001)}:{...input,prompt:undefined})
  const response=await handleWorkspaceResearch(new Request("http://localhost:3008/api/workspace-ai/research",{method:"POST",headers:{origin:"http://localhost:3008"},body}))
  expect(await response.json()).toEqual({error:researchRecovery.invalid_request.message,failure:{code:"invalid_request"},reserved:false})
  expect(mocks.context).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled()
 })
 it("requires renewed quote review without reserving at a changed price",async()=>{
  const response=await handleWorkspaceResearch(request({...input,tariffVersion:"old"}))
  expect(await response.json()).toEqual({error:researchRecovery.pricing_changed.message,failure:{code:"pricing_changed"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each(["credits_unavailable","usage_limit","capacity_busy","ai_disabled"] as const)("reports confirmed %s rejection without a recoverable run",async reason=>{
  mocks.reserve.mockRejectedValue(new AiAdmissionDenied(reason,"Private ledger detail"))
  const response=await handleWorkspaceResearch(request())
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({error:researchRecovery[reason].message,failure:{code:reason},reserved:false})
  expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
  expect(mocks.settle).not.toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled();expect(mocks.read).not.toHaveBeenCalled()
 })
 it("retains an uncertain reservation for same-run recovery without claiming or settling",async()=>{
  mocks.reserve.mockRejectedValueOnce(new Error("Lost response after database commit, private ledger detail"))
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toEqual({error:researchRecovery.reservation_uncertain.message,failure:{code:"reservation_uncertain"},reserved:true})
  mocks.read.mockResolvedValueOnce({id:input.id,status:"reserved",target:{...target,kind:"particle_research"},proposal:null,charged_credits:0,cancel_requested_at:null})
  expect(await getWorkspaceResearch(input.id,target)).toMatchObject({run:{id:input.id,status:"reserved",result:null}})
  expect(mocks.reserve).toHaveBeenCalledTimes(1)
  expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
  expect(mocks.settle).not.toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it.each(["claim","settle"] as const)("keeps confirmed reservation after %s failure even if reconciliation fails",async source=>{
  mocks[source].mockRejectedValueOnce(new Error("private ledger details"))
  mocks.reconcile.mockRejectedValueOnce(new Error("private reconciliation details"))
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toEqual({error:researchRecovery.run_interrupted.message,failure:{code:"run_interrupted"},reserved:true})
  expect(mocks.reconcile).toHaveBeenCalledWith(input.id,null)
  expect(mocks.reserve).toHaveBeenCalledTimes(1)
 })
 it("returns a duplicate run without repeating the provider call",async()=>{
  mocks.reserve.mockResolvedValue({created:false})
  expect((await handleWorkspaceResearch(request())).status).toBe(200)
  expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("reserves with the authenticated actor and settles measured failures",async()=>{
  expect((await handleWorkspaceResearch(request())).status).toBe(200)
  expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({actorId:ID(90),task:"research",target:expect.objectContaining({userId:ID(90)})}))
  expect(mocks.settle).toHaveBeenCalledWith(expect.objectContaining({status:"failed",proposal:null,usage:{input:10,cachedInput:0,output:2}}))
 })
 it("leaves interrupted reservations recoverable without replaying",async()=>{
  mocks.provider.mockImplementation(async ({onResponse})=>{await onResponse("unexpected-search-response");throw new Error("Unexpected external research activity")})
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toMatchObject({reserved:true})
  expect(mocks.reconcile).toHaveBeenCalledWith(ID(2),"unexpected-search-response")
  expect(mocks.provider).toHaveBeenCalledTimes(1);expect(mocks.settle).not.toHaveBeenCalled()
 })
 it.each([false,true])("retains timeout recovery with response correlation=%s and no guessed settlement",async correlated=>{
  mocks.provider.mockImplementation(async ({onResponse})=>{
   if(correlated) await onResponse("timeout-response")
   throw new DOMException("Private source and provider details","TimeoutError")
  })
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toEqual({error:researchRecovery.run_interrupted.message,failure:{code:"run_interrupted"},reserved:true})
  expect(mocks.reconcile).toHaveBeenCalledWith(input.id,correlated?"timeout-response":null)
  expect(mocks.provider).toHaveBeenCalledTimes(1)
  expect(mocks.settle).not.toHaveBeenCalled()
 })
 it("settles observed cancellation with measured usage and no proposal",async()=>{
  mocks.provider.mockResolvedValueOnce({canceled:true,result:null,responseId:"response",usage:{input:100,cachedInput:10,output:20}})
  mocks.read.mockResolvedValueOnce({id:input.id,status:"canceled",target:{...target,kind:"particle_research"},proposal:null,charged_credits:0,cancel_requested_at:"2026-10-30T12:00:00Z"})
  const response=await handleWorkspaceResearch(request())
  expect(await response.json()).toMatchObject({run:{status:"canceled",result:null,credits:0}})
  expect(mocks.settle).toHaveBeenCalledWith(expect.objectContaining({status:"canceled",usage:{input:100,cachedInput:10,output:20},proposal:null,responseId:"response"}))
  expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it("settles an unclaimed canceled request without a provider call",async()=>{
  mocks.claim.mockResolvedValue(false)
  await handleWorkspaceResearch(request())
  expect(mocks.provider).not.toHaveBeenCalled()
  expect(mocks.settle).toHaveBeenCalledWith(expect.objectContaining({status:"canceled",usage:{input:0,cachedInput:0,output:0}}))
 })
})

describe("revision request and recovery",()=>{
 it("rejects oversized selected-plan context before reserving credits",async()=>{
  mocks.config.mockReturnValue({tariff:{version:"test"},maxCredits:20,maxCost:40000,maxInputBytes:30})
  const response=await handleWorkspaceResearch(request())
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({reserved:false,error:expect.stringMatching(/too large/)})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("binds plan identity and revision into the reservation and recovers it privately",async()=>{
  const revised={...target,plan:{id:ID(50),revision:2}},objective=particle(1,"objective")
  if(objective.type!=="objective")throw Error()
  objective.data.planning={plans:[{id:ID(50),revision:2,title:"Current",particleIds:[]}],proposals:[]}
  mocks.context.mockResolvedValue({user:{id:ID(90)},canvasId:null,graph:graph([objective]),objective,target:revised})
  mocks.read.mockResolvedValue({id:ID(2),status:"failed",target:{...revised,kind:"particle_research",userId:ID(90),canvasId:null},proposal:null,charged_credits:0,cancel_requested_at:null})
  expect((await handleWorkspaceResearch(request({...input,target:revised}))).status).toBe(200)
  expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({target:expect.objectContaining({plan:revised.plan})}))
  expect((await readResearchRun(ID(2),revised)).id).toBe(ID(2))
  expect(mocks.context).toHaveBeenLastCalledWith(revised,false)
  await expect(readResearchRun(ID(2),{...revised,plan:{id:ID(51),revision:2}})).rejects.toThrow()
  expect((await readResearchRun(ID(2),{...revised,revision:10,plan:{id:ID(50),revision:3}})).id).toBe(ID(2))
  await expect(readResearchRun(ID(2),target)).rejects.toThrow()
 })
})


describe("saved research disclosure", () => {
 const source = {id:`person:${ID(20)}`,title:"Private contact",href:"/workspace",revision:"v1",kind:"workspace" as const,checkedAt:"2026-10-30T12:00:00.000Z"}
 const record = {id:source.id,kind:"person" as const,title:source.title,content:"Private details",href:"/workspace",revision:"v1",contentAvailable:true}
 const initial = {user:{id:ID(90)},canvasId:null,graph:graph(),objective:particle(1,"objective"),target} as ResearchContext
 const saved = (): ResearchResult => ({dependencies:{version:1,contextFingerprint:researchContextFingerprint(initial),records:[{id:record.id,kind:record.kind,fingerprint:knowledgeFingerprint(record)}]},runId:ID(2),target,title:"Private result",summary:"Contact details derived from evidence",questions:[],items:[],sources:[source]})
 const setRun = (result=saved()) => mocks.read.mockResolvedValue({id:ID(2),status:"succeeded",target:{...target,kind:"particle_research",userId:ID(90),canvasId:null},proposal:JSON.stringify(result),charged_credits:2,cancel_requested_at:null})
 it("reopens only after exact-ID source checks and preserves historical evidence", async () => {
  setRun();mocks.load.mockResolvedValue([record])
  expect(await readResearchRun(ID(2),target)).toMatchObject({ version: 1, result: saved(), resultRevision: 1, applicability: "review_required" })
  expect(mocks.load).toHaveBeenCalledWith("person","",source.id)
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.settle).not.toHaveBeenCalled()
 })
 it.each(["revoked","changed","foreign","unknown"])("withholds all derived content for %s evidence",async kind => {
  const value=saved()
  if(kind==="unknown")value.sources[0]={...source,id:"unsupported:private"}
  setRun(value)
  if(kind==="changed")mocks.load.mockResolvedValue([{...record,revision:"v2"}])
  if(kind==="foreign")mocks.load.mockResolvedValue([{...record,id:`person:${ID(21)}`}])
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/^A research source changed or is no longer accessible/)
  expect(mocks.settle).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("retries a failed source reader on the same run without regeneration or billing",async()=>{
  setRun();mocks.load.mockRejectedValueOnce(new Error("Private contact email and database detail")).mockResolvedValue([record])
  expect(await getWorkspaceResearch(ID(2),target)).toEqual({error:researchRecovery.verification_unavailable.message,failure:{code:"verification_unavailable"}})
  const recovered=await getWorkspaceResearch(ID(2),target)
  expect(recovered).toMatchObject({run:{id:ID(2),status:"succeeded",result:saved()}})
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.settle).not.toHaveBeenCalled()
 })
 it("keeps duplicate-request verification failures attached to their existing reservation",async()=>{
  setRun();mocks.reserve.mockResolvedValue({created:false});mocks.load.mockRejectedValue(new Error("Private reader error"))
  const response=await handleWorkspaceResearch(request())
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({error:researchRecovery.verification_unavailable.message,failure:{code:"verification_unavailable"},reserved:true})
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it("masks unexpected context and ledger errors without claiming permanent revocation",async()=>{
  for(const reader of [mocks.context,mocks.read]) {
   reader.mockRejectedValueOnce(new Error("Private actor, database, or storage information"))
   expect(await getWorkspaceResearch(ID(2),target)).toEqual({error:researchRecovery.verification_unavailable.message,failure:{code:"verification_unavailable"}})
  }
 })
 it.each([null,"not json",JSON.stringify({summary:"Private invalid content"})])("offers discard for malformed successful saved results (%s)",async proposal=>{
  setRun();mocks.read.mockResolvedValue({...await mocks.read(),proposal})
  expect(await getWorkspaceResearch(ID(2),target)).toEqual({error:researchRecovery.invalid_result.message,failure:{code:"invalid_result"}})
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("returns typed discard guidance for historical and foreign-scope results",async()=>{
  const value=saved();delete value.dependencies;setRun(value)
  expect(await getWorkspaceResearch(ID(2),target)).toEqual({error:researchRecovery.legacy_result.message,failure:{code:"legacy_result"}})
  setRun()
  expect(await getWorkspaceResearch(ID(2),{...target,objectiveId:ID(99)})).toEqual({error:researchRecovery.scope_mismatch.message,failure:{code:"scope_mismatch"}})
  expect(mocks.load).not.toHaveBeenCalled()
 })
 it("keeps readable history after unrelated context changes while refusing stale proposal application",async()=>{
  const value=saved()
  mocks.load.mockResolvedValue([record])
  const changed={...initial,objective:{...initial.objective!,title:"Unrelated new plan title"}}
  await expect(assertResearchSourcesAccessible(changed,value,"history")).resolves.toBeUndefined()
  await expect(assertResearchSourcesAccessible(changed,value)).rejects.toMatchObject({code:"sources_changed"})
  mocks.load.mockResolvedValue([])
  await expect(assertResearchSourcesAccessible(changed,value,"history")).rejects.toMatchObject({code:"sources_changed"})
  mocks.load.mockRejectedValue(new Error("Reader offline"))
  await expect(assertResearchSourcesAccessible(changed,value,"history")).rejects.toMatchObject({code:"verification_unavailable"})
 })
 it("does not reuse access from a prior reopen",async()=>{
  setRun();mocks.load.mockResolvedValue([record])
  await readResearchRun(ID(2),target)
  mocks.load.mockResolvedValue([])
 mocks.account.mockResolvedValue({enabled:true,paymentReview:false,lots:[]})
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/source changed/)
 })
 it("does not leak a saved result through duplicate-request recovery",async()=>{
  setRun();mocks.reserve.mockResolvedValue({created:false})
  const response=await handleWorkspaceResearch(request())
  expect(response.status).toBe(409)
  const body=await response.json()
  expect(body).toMatchObject({reserved:true,failure:{code:"sources_changed"}})
  expect(body).not.toHaveProperty("run")
  expect(JSON.stringify(body)).not.toContain("Contact details")
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled()
 })
 it("withholds historical results without dependency tracking",async()=>{
  const value=saved();delete value.dependencies;setRun(value)
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/predates complete access tracking/)
  expect(mocks.load).not.toHaveBeenCalled()
 })
 it("withholds uncited inputs even with no visible citations",async()=>{
  const value=saved();value.sources=[];setRun(value)
  mocks.load.mockResolvedValue([record])
  expect((await readResearchRun(ID(2),target)).result?.sources).toEqual([])
  mocks.load.mockResolvedValue([])
 mocks.account.mockResolvedValue({enabled:true,paymentReview:false,lots:[]})
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/source changed/)
 })
 it("detects changed content even when revisions are null or unchanged",async()=>{
  const original={...record,revision:null},value=saved()
  value.sources=[];value.dependencies!.records[0].fingerprint=knowledgeFingerprint(original);setRun(value)
  mocks.load.mockResolvedValue([original])
  await readResearchRun(ID(2),target)
  mocks.load.mockResolvedValue([{...original,content:"Changed private details"}])
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/source changed/)
 })
 it("withholds results when initial objective context changes without a revision bump",async()=>{
  setRun();mocks.load.mockResolvedValue([record])
  mocks.context.mockResolvedValue({...initial,objective:{...initial.objective,description:"Changed purpose"}})
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/source changed/)
  expect(mocks.load).not.toHaveBeenCalled()
 })
 it("rechecks extracted file content, not only its unchanged metadata",async()=>{
  const file={...record,id:`file:${ID(22)}`,kind:"document" as const,content:"File metadata",contentAvailable:false}
  const detail={...file,content:"Private document body",contentAvailable:true},value=saved()
  value.sources=[];value.dependencies!.records=[{id:file.id,kind:file.kind,fingerprint:knowledgeFingerprint(file),detailFingerprint:knowledgeFingerprint(detail)}]
  setRun(value);mocks.load.mockResolvedValue([file]);mocks.file.mockResolvedValue(detail)
  await readResearchRun(ID(2),target)
  mocks.file.mockResolvedValue({...detail,content:"Replaced body"})
  await expect(readResearchRun(ID(2),target)).rejects.toThrow(/source changed/)
  mocks.file.mockRejectedValue(Error("Private storage path"))
  await expect(readResearchRun(ID(2),target)).rejects.toMatchObject({code:"verification_unavailable"})
  expect(mocks.file).toHaveBeenCalledTimes(3)
 })
 it.each(["runId","revision","objectiveId","organizationId","plan"])("rejects saved %s provenance mismatch before source access",async field=>{
  const value=saved()
  if(field==="runId")value.runId=ID(99)
  else if(field==="revision")value.target={...target,revision:1}
  else if(field==="plan")Object.assign(value,{target:{...target,plan:{id:ID(50),revision:0}}})
  else value.target={...target,[field]:ID(99)}
  setRun(value)
  await expect(readResearchRun(ID(2),target)).rejects.toMatchObject({code:"invalid_result"})
  expect(mocks.load).not.toHaveBeenCalled()
 })
})


describe("previous research discovery",()=>{
 beforeEach(()=>{
  mocks.context.mockResolvedValue({user:{id:ID(90)},activeOrg:{orgId:WORKSPACE},target,canvasId:ID(60),objective:particle(1,"objective")})
  mocks.canvas.mockResolvedValue({data:{state:{workspaceCatalog:{version:1,defaultName:"Main",entries:[{id:ID(60),name:"Board",state:{},createdAt:"2026-11-07T00:00:00Z",updatedAt:"2026-11-07T00:00:00Z"}]}}}})
  mocks.history.mockResolvedValue([{id:ID(2),status:"succeeded",created_at:"2026-10-30T10:00:00+00:00"}])
 })
 it("uses verified actor/canvas/objective scope and returns only bounded metadata",async()=>{
  const selection={...target,plan:{id:ID(50),revision:2}}
  expect(await listWorkspaceResearch(selection)).toEqual({runs:[{id:ID(2),status:"succeeded",created_at:"2026-10-30T10:00:00+00:00"}]})
  expect(mocks.context).toHaveBeenCalledWith(selection,false)
  expect(mocks.history).toHaveBeenCalledWith({organizationId:WORKSPACE,actorId:ID(90),objectiveId:ID(1),canvasId:ID(60),planId:ID(50)})
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.read).not.toHaveBeenCalled()
 })
 it("keeps new-plan history separate from selected-plan history",async()=>{
  await listWorkspaceResearch(target)
  expect(mocks.history).toHaveBeenCalledWith(expect.objectContaining({planId:null}))
 })
 it("rejects revoked context before discovery without leaking diagnostics",async()=>{
  mocks.context.mockRejectedValue(new Error("private permission detail"))
  expect(await listWorkspaceResearch(target)).toEqual({error:"Previous research could not be loaded. Try again."})
  expect(mocks.history).not.toHaveBeenCalled()
 })
 it.each([null,Array.from({length:13},()=>({id:ID(2),status:"succeeded",created_at:"2026-10-30T10:00:00Z"})),[{id:ID(2),status:"succeeded",created_at:"2026-10-30T10:00:00Z",prompt:"private"}],[{id:ID(2),status:"unknown",created_at:"invalid"}]].map(rows=>({rows})))("fails closed on malformed history $rows",async ({rows})=>{
  mocks.history.mockResolvedValue(rows)
  expect(await listWorkspaceResearch(target)).toEqual({error:"Previous research could not be loaded. Try again."})
 })
 it("does not expose database failures",async()=>{
  mocks.history.mockRejectedValue(new Error("private database detail"))
  expect(await listWorkspaceResearch(target)).toEqual({error:"Previous research could not be loaded. Try again."})
 })
})


describe("new objective request and recovery", () => {
 const newTarget = {mode:"new_objective" as const,organizationId:WORKSPACE,canvasId:null,revision:0}
 function setup() {
  const context={user:{id:ID(90)},activeOrg:{orgId:WORKSPACE},canvasId:null,graph:graph([]),target:newTarget}
  mocks.context.mockResolvedValue(context)
  mocks.read.mockResolvedValue({id:ID(2),status:"failed",target:{...newTarget,kind:"particle_research",userId:ID(90)},proposal:null,charged_credits:0,cancel_requested_at:null})
  return context
 }
 it("reserves exactly the server actor and canvas without a persisted objective",async()=>{
  setup()
  const response=await handleWorkspaceResearch(request({...input,target:newTarget}))
  expect(response.status).toBe(200)
  expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({task:"research",actorId:ID(90),target:{...newTarget,kind:"particle_research",userId:ID(90),conversation:{id:input.id,parentId:null,turn:1,draftRevision:0}}}))
  expect(mocks.provider).toHaveBeenCalledTimes(1)
 })
 it("rejects a fake placeholder ID before any reservation",async()=>{
  setup()
  const response=await handleWorkspaceResearch(request({...input,target:{...newTarget,objectiveId:ID(1)}}))
  expect(response.status).toBe(400);expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects new versus existing and different-canvas recovery",async()=>{
  setup()
  await expect(readResearchRun(ID(2),target)).rejects.toThrow()
  await expect(readResearchRun(ID(2),{...newTarget,canvasId:ID(50)})).rejects.toThrow()
 })
 it("discovers run metadata scoped to actor and canvas without an objective",async()=>{
  setup();mocks.history.mockResolvedValue([])
  expect(await listWorkspaceResearch(newTarget)).toEqual({runs:[]})
  expect(mocks.history).toHaveBeenCalledWith({organizationId:WORKSPACE,actorId:ID(90),objectiveId:null,canvasId:null,planId:null})
 })
 it("recovers a confirmed application receipt without returning generated content or repeating work",async()=>{
  const context=setup(),objective=particle(99,"objective")
  if(objective.type!=="objective")throw Error()
  objective.data.planning={plans:[],proposals:[{id:ID(100),planId:ID(101),baseRevision:null,title:"Saved proposal",particleIds:[],authorId:ID(90),createdAt:"2026-10-30T10:00:00Z",status:"pending",researchRunId:ID(2)}]}
  mocks.context.mockResolvedValue({...context,graph:graph([objective])})
  mocks.read.mockResolvedValue({id:ID(2),status:"succeeded",target:{...newTarget,kind:"particle_research",userId:ID(90)},proposal:"private saved output",charged_credits:2,cancel_requested_at:null})
  expect(await readResearchRun(ID(2),newTarget)).toEqual({version:1,id:ID(2),status:"succeeded",credits:2,result:null,appliedObjectiveId:ID(99),resultRevision:1,applicability:"already_applied"})
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled()
  mocks.canvas.mockResolvedValue({data:{state:{workspaceCatalog:{version:1,defaultName:"Workspace",defaultDeleted:true,entries:[]}}},error:null})
  await expect(readResearchRun(ID(2),newTarget)).rejects.toMatchObject({code:"verification_unavailable"})
 })
})

describe("durable research snapshot boundary", () => {
const result = { runId: ID(2), target: { organizationId: WORKSPACE, objectiveId: ID(1), revision: 0 },
  title: "Plan", summary: "", questions: [], items: [], sources: [] }
const snapshot = { version: 1, id: ID(2), status: "succeeded", credits: 2, result, resultRevision: 1, applicability: "review_required" }


  it("accepts saved success or its separate application receipt", () => {
    expect(researchSnapshotSchema.parse(snapshot)).toEqual(snapshot)
    const receipt = { ...snapshot, result: null, appliedObjectiveId: ID(3), applicability: "already_applied" }
    expect(researchSnapshotSchema.parse(receipt)).toEqual(receipt)
  })
  it.each(["reserved", "running", "reconciling", "failed", "canceled"])("withholds results and receipts for %s", status => {
    expect(researchSnapshotSchema.safeParse({ ...snapshot, status, result: null, resultRevision: null, applicability: "unavailable" }).success).toBe(true)
    expect(researchSnapshotSchema.safeParse({ ...snapshot, status }).success).toBe(false)
    expect(researchSnapshotSchema.safeParse({ ...snapshot, status, result: null, appliedObjectiveId: ID(3) }).success).toBe(false)
  })
  it.each([
    { result: null }, { appliedObjectiveId: ID(3) }, { id: ID(4) }, { status: "complete" },
    { result: { ...result, items: [{ title: "Incomplete item" }] } },
    { credits: -1 }, { credits: "2" }, { resultRevision: 123 },
    { resultRevision: 0 }, { resultRevision: null }, { resultRevision: undefined },
    { version: 2 }, { version: undefined }, { applicability: "already_applied" },
    { applicability: "unavailable" }, { applicability: "apply" },
  ])("rejects inconsistent or malformed snapshots: %j", patch => {
    expect(researchSnapshotSchema.safeParse({ ...snapshot, ...patch }).success).toBe(false)
  })
})

describe("reviewed public brief admission and recovery",()=>{
 const publicResearch={version:1 as const,destination:"openai_web_search" as const,brief:"Public community garden planning",approved:true as const}
 it("quotes only the exact reviewed public intent and hashes it into the existing reservation",async()=>{
  const base=mocks.config();mocks.config.mockReturnValue({...base,maxSearchCalls:1,publicResearchAvailable:true})
  expect(await quoteWorkspaceResearch(target,publicResearch)).toMatchObject({maximumCredits:20,publicResearchAvailable:true})
  expect(mocks.config).toHaveBeenLastCalledWith(publicResearch,target.organizationId)
  await handleWorkspaceResearch(request({...input,publicResearch}))
  expect(mocks.provider.mock.calls[0][0].request.publicResearch).toEqual(publicResearch)
  const first=mocks.reserve.mock.calls[0][0].hash
  await handleWorkspaceResearch(request({...input,publicResearch:{...publicResearch,brief:"Different exact approved public brief"}}))
  expect(mocks.reserve.mock.calls[1][0].hash).not.toBe(first)
  expect(mocks.reserve.mock.calls[0][0]).toMatchObject({id:input.id,actorId:ID(90),organizationId:WORKSPACE})
 })
 it("rejects model-purpose consent, stale public quotes and malformed destination before reservation",async()=>{
  for(const publicResearchValue of [{...publicResearch,approved:false},{...publicResearch,purpose:"safe"},{...publicResearch,destination:"unapproved"}]) expect((await handleWorkspaceResearch(request({...input,publicResearch:publicResearchValue}))).status).toBe(400)
  const base=mocks.config();mocks.config.mockReturnValue({...base,tariff:{...base.tariff,version:"changed-explicit-search-price"}})
  expect(await (await handleWorkspaceResearch(request({...input,publicResearch}))).json()).toMatchObject({failure:{code:"pricing_changed"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("retains interrupted public effects under existing response correlation without replay or false zero-cost settlement",async()=>{
  mocks.provider.mockImplementation(async hooks=>{await hooks.onResponse("public-response");throw new Error("unknown search usage")})
  const response=await handleWorkspaceResearch(request({...input,publicResearch}))
  expect((await response.json()).reserved).toBe(true)
  expect(mocks.correlate).toHaveBeenCalledWith(input.id,"public-response")
  expect(mocks.reconcile).toHaveBeenCalledWith(input.id,"public-response");expect(mocks.settle).not.toHaveBeenCalled()
  mocks.reserve.mockResolvedValue({created:false})
  await handleWorkspaceResearch(request({...input,publicResearch}))
  expect(mocks.provider).toHaveBeenCalledTimes(1)
 })
})


describe("quoted model and durable research receipt",()=>{
 it("binds the exact model even when operator version and maximum charge are unchanged",async()=>{
  const {researchConfig}=await vi.importActual<typeof import("@/features/workspace-ai/server/research-config")>("@/features/workspace-ai/server/research-config")
  vi.stubEnv("WORKSPACE_AI_ENABLED","true");vi.stubEnv("OPENAI_API_KEY","fixture-only")
  const rate={version:"operator-unchanged",model:"fixture-model-a",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000}
  vi.stubEnv("WORKSPACE_AI_RATE_CARD",JSON.stringify(rate))
  const approved=researchConfig();expect(researchConfig()).toEqual(approved)
  vi.stubEnv("WORKSPACE_AI_RATE_CARD",JSON.stringify({...rate,model:"fixture-model-b"}))
  const current=researchConfig();expect(current.maxCredits).toBe(approved.maxCredits);expect(current.tariff.version).not.toBe(approved.tariff.version)
  mocks.config.mockReturnValue(current)
  const response=await handleWorkspaceResearch(request({...input,tariffVersion:approved.tariff.version,maximumCredits:approved.maxCredits}))
  expect(await response.json()).toMatchObject({failure:{code:"pricing_changed"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("requires a new quote when the completed-source contract adds linked Sheet composition",async()=>{
  const {researchConfig}=await vi.importActual<typeof import("@/features/workspace-ai/server/research-config")>("@/features/workspace-ai/server/research-config")
  vi.stubEnv("WORKSPACE_AI_ENABLED","true");vi.stubEnv("OPENAI_API_KEY","fixture-only")
  vi.stubEnv("WORKSPACE_AI_FORM_OUTPUTS","0");vi.stubEnv("WORKSPACE_AI_DATA_VIEW_OUTPUTS","1");vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION","1")
  const tariff={version:"operator-unchanged",model:"fixture-model",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000}
  vi.stubEnv("WORKSPACE_AI_RATE_CARD",JSON.stringify(tariff))
  const previous=`private-${createHash("sha256").update(JSON.stringify({tariff,contract:"research-v15-existing-views",forms:false,views:true})).digest("hex").slice(0,40)}`
  const current=researchConfig();expect(current.tariff.version).not.toBe(previous);mocks.config.mockReturnValue(current)
  const response=await handleWorkspaceResearch(request({...input,tariffVersion:previous,maximumCredits:current.maxCredits}))
  expect(await response.json()).toMatchObject({failure:{code:"pricing_changed"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it.each(["research-v16-linked-sheet-views","research-v17-concrete-private-drafts","research-v18-bounded-private-requests"])("requires a fresh quote for prior contract %s even when model, bounds and charge are unchanged",async previousContract=>{
  const {researchConfig}=await vi.importActual<typeof import("@/features/workspace-ai/server/research-config")>("@/features/workspace-ai/server/research-config")
  vi.stubEnv("WORKSPACE_AI_ENABLED","true");vi.stubEnv("OPENAI_API_KEY","fixture-only")
  vi.stubEnv("WORKSPACE_AI_FORM_OUTPUTS","0");vi.stubEnv("WORKSPACE_AI_DATA_VIEW_OUTPUTS","0")
  const tariff={version:"operator-unchanged",model:"fixture-model",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000}
  vi.stubEnv("WORKSPACE_AI_RATE_CARD",JSON.stringify(tariff))
  const current=researchConfig()
  const previous=`private-${createHash("sha256").update(JSON.stringify({tariff,contract:previousContract,forms:false,views:false,bounds:{maxRounds:3,maxOutputTokens:3000,maxInputBytes:20000}})).digest("hex").slice(0,40)}`
  mocks.config.mockReturnValue(current)
  const response=await handleWorkspaceResearch(request({...input,tariffVersion:previous,maximumCredits:current.maxCredits}))
  expect(await response.json()).toMatchObject({failure:{code:"pricing_changed"},reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("reads the saved model and approved maximum with the settled charge, never today's quote",async()=>{
  mocks.read.mockResolvedValue({id:ID(2),status:"failed",target:{...target,kind:"particle_research"},proposal:null,charged_credits:0,cancel_requested_at:null,tariff:{version:"saved-version",model:"saved-model",privateExtra:"must-not-leak"},max_credits:12})
  const receipt=await readResearchRun(ID(2),target)
  expect(receipt).toMatchObject({credits:0,processing:{provider:"OpenAI",model:"saved-model",tariffVersion:"saved-version",maximumCredits:12}})
  expect(JSON.stringify(receipt)).not.toContain("privateExtra");expect(mocks.config).not.toHaveBeenCalled()
 })
 it("keeps legacy missing receipt details unknown",async()=>{
  expect(await readResearchRun(ID(2),target)).not.toHaveProperty("processing")
 })
})


describe("explicit composer context admission",()=>{
 it("does not reserve after the request is canceled during context preparation",async()=>{
  const controller=new AbortController();controller.abort()
  const canceled=new Request(request(),{signal:controller.signal})
  await handleWorkspaceResearch(canceled)
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects unavailable context before reserving or calling a provider",async()=>{
  const response=await handleWorkspaceResearch(request({...input,context:[{id:"document:missing",revision:"1"}]}))
  expect(await response.json()).toMatchObject({reserved:false,failure:{code:"sources_changed"}})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("binds selected references into idempotency and passes verified text to the provider",async()=>{
  const document={id:"document:mission",kind:"document",title:"Mission",content:"Neighborhood garden evidence",revision:"1",href:"/workspace",contentAvailable:true}
  mocks.load.mockResolvedValue([document]);mocks.file.mockResolvedValue(document)
  await handleWorkspaceResearch(request())
  const first=mocks.reserve.mock.calls[0][0].hash
  await handleWorkspaceResearch(request({...input,context:[{id:document.id,revision:"1"}]}))
  expect(mocks.reserve.mock.calls[1][0].hash).not.toBe(first)
  expect(mocks.provider.mock.calls[1][0].preparedContext.records[0].content).toBe(document.content)
 })
})


describe("canvas chat SDK transport admission", () => {
 it.each(["new", "replay", "denied"])("retains the existing admission and settlement path: %s", async mode => {
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "1")
  const chatTarget = { mode: "new_objective", organizationId: WORKSPACE, canvasId: null, revision: 0 }
  mocks.context.mockResolvedValue({ user: { id: ID(90) }, canvasId: null, graph: graph(), target: chatTarget })
  mocks.read.mockResolvedValue({ id: ID(2), status: "failed", target: { ...chatTarget, kind: "particle_research", userId: ID(90) }, proposal: null, charged_credits: 0, cancel_requested_at: null })
  if (mode === "replay") mocks.reserve.mockResolvedValue({ created: false })
  if (mode === "denied") mocks.reserve.mockRejectedValue(new AiAdmissionDenied("credits_unavailable", "private"))
  const req = request({ ...input, target: chatTarget })
  req.headers.set("x-coach-house-chat", "1")
  const response = await handleWorkspaceResearch(req)
  const wire = await response.text()
  if (mode === "new") {
   expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1")
   expect(wire).toContain('"type":"data-research"')
   expect(wire).toContain('"run.terminal"')
   expect(mocks.provider).toHaveBeenCalledTimes(1)
   expect(mocks.settle).toHaveBeenCalledTimes(1)
  } else {
   expect(response.headers.get("content-type")).toContain("application/json")
   expect(mocks.provider).not.toHaveBeenCalled()
   expect(mocks.settle).not.toHaveBeenCalled()
  }
  expect(mocks.reserve).toHaveBeenCalledTimes(1)
 })
})

it.each(["deleted", "lookup failed"])("withholds a conversation run after chat lifecycle check: %s", async state => {
 const newTarget={mode:"new_objective" as const,organizationId:WORKSPACE,canvasId:null,revision:0}
 mocks.context.mockResolvedValue({user:{id:ID(90)},canvasId:null,graph:graph(),target:newTarget})
 mocks.read.mockResolvedValue({id:ID(2),status:"failed",target:{...newTarget,kind:"particle_research",userId:ID(90),conversation:{id:ID(2),parentId:null,turn:1,draftRevision:0}},proposal:null,charged_credits:0,cancel_requested_at:null})
 mocks.chat.mockResolvedValue(state==="deleted"?{data:{deleted:true},error:null}:{data:null,error:{code:"42501"}})
 await expect(readResearchRun(ID(2),newTarget)).rejects.toMatchObject({code:"verification_unavailable"})
 expect(mocks.chat).toHaveBeenCalledWith("manage_workspace_research_conversation",expect.objectContaining({p_actor_id:ID(90),p_root_id:ID(2),p_operation:"read"}))
})

it.each(["answer", "clarify"] as const)("settles %s as paid success and replays the same read-only result", async responseKind => {
 const target = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
 const context = { user: { id: ID(90) }, canvasId: null, graph: graph(), target } as ResearchContext
 mocks.context.mockResolvedValue(context)
 const reply: ResearchResult = { target, runId: input.id, responseKind, answerEvidenceIds: [], title: "Pilot question", summary: "How many volunteers?", items: [], questions: [], decisions: [], removeReferences: [], sources: [], dependencies: { version: 1, contextFingerprint: researchContextFingerprint(context), records: [] } }
 mocks.provider.mockResolvedValue({ canceled: false, result: reply, responseId: "reply", usage: { input: 100, cachedInput: 10, output: 20 } })
 mocks.read.mockResolvedValue({ id: input.id, status: "succeeded", target: { ...target, kind: "particle_research", userId: ID(90), conversation: { id: input.id, parentId: null, turn: 1, draftRevision: 0 } }, proposal: JSON.stringify(reply), charged_credits: 1, cancel_requested_at: null })
 const response = await handleWorkspaceResearch(request({ ...input, target }))
 expect(response.status).toBe(200)
 expect((await response.json()).run).toMatchObject({ status: "succeeded", applicability: "read_only", credits: 1, result: { responseKind } })
 expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: "succeeded", usage: { input: 100, cachedInput: 10, output: 20 }, proposal: JSON.stringify(reply) }))
 mocks.reserve.mockResolvedValue({ created: false })
 expect((await (await handleWorkspaceResearch(request({ ...input, target }))).json()).run.applicability).toBe("read_only")
 expect(mocks.provider).toHaveBeenCalledTimes(1)
 expect(mocks.settle).toHaveBeenCalledTimes(1)
})

it.each(["failed", "running", "canceled"])("withholds a %s run receipt after canvas revocation", async status => {
 const raw = await mocks.read()
 mocks.read.mockResolvedValue({ ...raw, status })
 mocks.canvas.mockResolvedValue({ data: { state: { workspaceCatalog: { version: 1, defaultName: "Workspace", defaultDeleted: true, entries: [] } } } })
 await expect(readResearchRun(ID(2),target)).rejects.toMatchObject({code:"verification_unavailable"})
 expect(mocks.provider).not.toHaveBeenCalled()
})
it("withholds research discovery when the final canvas check fails", async () => {
 const context = await mocks.context()
 mocks.context.mockResolvedValue({ ...context, activeOrg: { orgId: WORKSPACE } })
 mocks.history.mockResolvedValue([])
 mocks.canvas.mockRejectedValue(new Error("Private database detail"))
 expect(await listWorkspaceResearch(target)).toEqual({ error: "Previous research could not be loaded. Try again." })
})


describe("embedding disclosure through quote, admission and saved receipt",()=>{
 const pricedBase={tariff:{version:"test",model:"fixture",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000},maxRounds:3,maxOutputTokens:1500,maxCredits:20,maxCost:40000,maxInputBytes:20000,maxSearchCalls:0}
 const transport=vi.fn()
 beforeEach(()=>{mocks.config.mockReturnValue(pricedBase);mocks.embedding.mockReturnValue({policy:embeddingDisclosureFixture,qualifiedSourceIds:new Set(["document:mission"]),transport});transport.mockReset()})
 it("quotes the qualified terms without transport, reserves those exact terms and preserves selected context",async()=>{
  const document={id:"document:mission",kind:"document",title:"Mission",content:"Neighborhood garden evidence",revision:"1",href:"/workspace",contentAvailable:true}
  mocks.load.mockResolvedValue([document]);mocks.file.mockResolvedValue(document)
  const quote=await quoteWorkspaceResearch(target)
  expect(quote).toMatchObject({embedding:embeddingDisclosureFixture})
  expect(transport).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled()
  if (!("tariffVersion" in quote)) throw Error("Expected quote")
  await handleWorkspaceResearch(request({...input,tariffVersion:quote.tariffVersion,embeddingApproval:quote.tariffVersion,maximumCredits:quote.maximumCredits,context:[{id:document.id,revision:"1"}]}))
  expect(mocks.reserve.mock.calls[0][0].tariff.embedding.processing).toEqual(embeddingDisclosureFixture.processing)
  expect(mocks.provider.mock.calls[0][0]).toMatchObject({documentEmbedding:{transport},preparedContext:{records:[{content:document.content}]}})
  expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(mocks.provider.mock.invocationCallOrder[0])
  const reservation=mocks.reserve.mock.calls[0][0]
  mocks.read.mockResolvedValue({id:input.id,status:"failed",target:{...target,kind:"particle_research"},proposal:null,charged_credits:0,cancel_requested_at:null,tariff:reservation.tariff,max_credits:reservation.maxCredits})
  mocks.embedding.mockImplementation(()=>{throw Error("Today's configuration is unavailable")})
  expect(await readResearchRun(input.id,target)).toMatchObject({credits:0,processing:{embedding:embeddingDisclosureFixture,tariffVersion:quote.tariffVersion}})
 })
 it.each(["provider","destination","retention","training","qualification","tokenizerQualification","model","dimensions","maxInputBytes","maxInputTokens","maxCalls","microdollarsPerMillion"])("rejects changed %s before reservation or provider dispatch",async field=>{
  const quote=await quoteWorkspaceResearch(target)
  if (!("tariffVersion" in quote)) throw Error("Expected quote")
  const policy=structuredClone(embeddingDisclosureFixture)
  if(field in policy.processing) Object.assign(policy.processing,{[field]:"changed"})
  else Object.assign(policy,{[field]:typeof policy[field as keyof typeof policy]==="number"?Number(policy[field as keyof typeof policy])+1:"another-model"})
  mocks.embedding.mockReturnValue({policy,qualifiedSourceIds:new Set(),transport})
  expect(await (await handleWorkspaceResearch(request({...input,tariffVersion:quote.tariffVersion,embeddingApproval:quote.tariffVersion,maximumCredits:quote.maximumCredits}))).json()).toMatchObject({reserved:false,failure:{code:"pricing_changed"}})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled();expect(transport).not.toHaveBeenCalled()
 })
 it("requires explicit approval of the embedding terms before reserving",async()=>{
  const quote=await quoteWorkspaceResearch(target)
  if (!("tariffVersion" in quote)) throw Error("Expected quote")
  expect(await (await handleWorkspaceResearch(request({...input,tariffVersion:quote.tariffVersion,maximumCredits:quote.maximumCredits}))).json()).toMatchObject({reserved:false,failure:{code:"pricing_changed"}})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects incomplete registration without falling back to undisclosed processing",async()=>{
  mocks.embedding.mockReturnValue({policy:{...embeddingDisclosureFixture,processing:undefined},qualifiedSourceIds:new Set(),transport})
  expect(await quoteWorkspaceResearch(target)).toHaveProperty("error")
  expect(await (await handleWorkspaceResearch(request())).json()).toMatchObject({reserved:false})
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled()
 })
})
