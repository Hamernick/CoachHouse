import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createHash } from "node:crypto"
const mocks = vi.hoisted(() => ({ attachmentRpc: vi.fn(), native: vi.fn(), drive: vi.fn(), personalMemory: vi.fn(), organizationMemory: vi.fn(), load: vi.fn(), context: vi.fn(), provider: vi.fn(), team: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.attachmentRpc }) }))
vi.mock("openai",()=>({default:class {responses={create:mocks.provider}}}))
vi.mock("@/features/workspace-ai/server/knowledge-records",async original => ({...await original<typeof import("@/features/workspace-ai/server/knowledge-records")>(),knowledgeLoader:()=>mocks.load}))
vi.mock("@/features/workspace-ai/server/research-context",()=>({loadResearchContext:mocks.context}))
vi.mock("@/features/workspace-particles/server",()=>({loadParticleAssigneesAction:mocks.team}))
vi.mock("@/features/workspace-ai/server/managed-conversation", () => ({ prepareManagedNativeContext: mocks.native }))
vi.mock("@/features/workspace-ai/server/knowledge-drive", async original => ({ ...await original<typeof import("@/features/workspace-ai/server/knowledge-drive")>(), readKnowledgeDrive: mocks.drive }))
vi.mock("@/features/workspace-ai/server/personal-memory", async original => ({ ...await original<typeof import("@/features/workspace-ai/server/personal-memory")>(),
 readPersonalMemory: mocks.personalMemory, readOrganizationMemory: mocks.organizationMemory }))
import { prepareComposerContext, prepareManagedNativeComposerContext, fitManagedNativeComposerContext, listComposerContext } from "@/features/workspace-ai/server/composer-context"
import { nativeDocumentKnowledgeRecord } from "@/features/workspace-ai/server/knowledge-records"
import { knowledgeDisclosure } from "@/features/workspace-ai/server/knowledge-evidence"
import { knowledgeFingerprint } from "@/features/workspace-ai/server/research-dependencies"
import type { ManagedNativeContextPrepared } from "@/features/workspace-ai/managed-conversation-types"
import { managedChatCreateRequest, managedChatContinuationRequest, managedChatRequestFits } from "@/features/workspace-ai/server/managed-chat-session"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { runResearchProvider } from "@/features/workspace-ai/server/research-provider"
import { planKnowledgeRecords } from "@/features/workspace-ai/server/knowledge-context-records"
import { composerContextReferencesSchema } from "@/lib/workspace/composer-context"
import { composerToken, replaceComposerToken } from "@/features/workspace-particles/lib/composer-token"
import type { KnowledgeRecord } from "@/features/workspace-ai/research-types"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { ID, WORKSPACE, graph, particle } from "./fixtures/particle-fixtures"
import { revalidateWorkspaceComposerContext } from "@/features/workspace-ai/context-actions"
const target={organizationId:WORKSPACE,mode:"new_objective" as const,canvasId:null,revision:0}
const context={user:{id:ID(90)},canvasId:null,target,graph:graph()} as ResearchContext
const document: KnowledgeRecord={id:"document:mission",kind:"document",title:"Mission",content:"The selected plan must support neighborhood gardens.",revision:"1",href:"/workspace",contentAvailable:true}
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED","0");vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED","0");mocks.context.mockResolvedValue(context);mocks.load.mockImplementation(async kind=>kind==="document"?[document]:[]);mocks.team.mockResolvedValue([])})
afterEach(()=>vi.unstubAllEnvs())
describe("composer context evidence",()=>{
 it("uploads bounded UTF-8 bytes and sends only the actor-bound saved content to the managed bridge", async () => {
  const { uploadPrivateChatAttachment } = await import("@/features/workspace-ai/server/private-chat-attachment")
  const { handleWorkspaceChatKit } = await import("@/features/workspace-ai/server/chatkit")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ATTACHMENTS", "1")
  vi.stubEnv("WORKSPACE_CHATKIT_SERVICE_URL", "https://service.test")
  vi.stubEnv("WORKSPACE_CHATKIT_BRIDGE_KEY", "0".repeat(64))
  const origin = "https://workspace.test", run = ID(42), file = { name: "plan.md", content: "Neighborhood planting" }
  const ref = { id: ID(43), revision: ID(44) }
  mocks.attachmentRpc.mockResolvedValueOnce({ data: { name: file.name, reference: ref }, error: null })
    .mockResolvedValueOnce({ data: file, error: null })
  const upload = (bytes: Uint8Array<ArrayBuffer>) => {
    const form = new FormData()
    form.set("target", JSON.stringify(target)); form.set("uploadScope", run)
    form.set("file", new File([bytes], file.name, { type: "text/markdown" }))
    return uploadPrivateChatAttachment(new Request(origin + "/api/workspace-ai/attachments", { method: "POST", headers: { origin }, body: form }))
  }
  expect((await upload(new Uint8Array([0xff]))).status).toBe(422)
  expect(mocks.attachmentRpc).not.toHaveBeenCalled()
  expect(await (await upload(new TextEncoder().encode(file.content))).json()).toEqual({ name: file.name, reference: ref })
  expect(mocks.attachmentRpc).toHaveBeenCalledWith("private_chat_attachment", expect.objectContaining({
    p_actor: context.user.id, p_org: target.organizationId, p_conversation: run, p_file: file, p_reference: null }))
  const send = (scope: string) => handleWorkspaceChatKit(new Request(origin + "/api/workspace-ai/chatkit", {
    method: "POST", headers: { origin, "x-chat-client": "managed", "x-chat-upload-scope": scope, "x-chat-scope": JSON.stringify(target),
      "x-chat-run": run, "x-chat-quote": JSON.stringify({ maximumCredits: 1, tariffVersion: "fixture" }) },
    body: JSON.stringify({ type: "threads.create", params: { input: { attachments: [ref], content: [{ type: "input_text", text: "Summarize" }] } } }),
  }))
  const forward = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"))
  try {
    expect((await send(ID(45))).status).toBe(409)
    expect(forward).not.toHaveBeenCalled()
    expect((await send(run)).ok).toBe(true)
    const { turn, message } = JSON.parse(String(forward.mock.calls[0][1]?.body))
    expect(turn.managedOnly).toBe(true)
    expect(JSON.parse(turn.prompt)).toEqual({ message: "Summarize", attachedText: file })
    expect(message.params.input.attachments).toEqual([])
    expect(mocks.attachmentRpc).toHaveBeenCalledWith("private_chat_attachment", expect.objectContaining({ p_actor: context.user.id, p_conversation: run, p_reference: ref }))
  } finally { forward.mockRestore() }
 })
 it("reopens the same saved thread after the ChatKit service recovers", async () => {
  const { handleWorkspaceChatKit } = await import("@/features/workspace-ai/server/chatkit")
  const history = await import("@/features/workspace-ai/server/chatkit-history")
  vi.stubEnv("WORKSPACE_CHATKIT_SERVICE_URL", "https://service.test")
  vi.stubEnv("WORKSPACE_CHATKIT_BRIDGE_KEY", "0".repeat(64))
  const thread = history.chatThread(ID(42), "2026-11-19T12:00:00Z", "Saved plan")
  const read = vi.spyOn(history, "readChatThread").mockResolvedValue(thread)
  const forward = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Service offline"))
    .mockResolvedValueOnce(new Response(null, { status: 502 })).mockResolvedValueOnce(Response.json(thread))
  const open = () => handleWorkspaceChatKit(new Request("https://workspace.test/api/workspace-ai/chatkit", {
   method: "POST", headers: { origin: "https://workspace.test", "x-chat-scope": JSON.stringify(target) },
   body: JSON.stringify({ type: "threads.get_by_id", params: { thread_id: thread.id } }),
  }))
  try {
   for (let attempt = 0; attempt < 2; attempt++) {
    const response = await open()
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
   }
   expect(await (await open()).json()).toEqual(thread)
   expect(read).toHaveBeenCalledTimes(3)
   expect(forward).toHaveBeenCalledTimes(3)
  } finally { read.mockRestore(); forward.mockRestore() }
 })
 it("binds ChatKit tags to authorized source titles and revisions before forwarding a turn", async () => {
  const { handleWorkspaceChatKit } = await import("@/features/workspace-ai/server/chatkit")
  vi.stubEnv("WORKSPACE_CHATKIT_SERVICE_URL", "https://service.test")
  vi.stubEnv("WORKSPACE_CHATKIT_BRIDGE_KEY", "0".repeat(64))
  const forward = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"))
  const request = (revision: string) => new Request("https://workspace.test/api/workspace-ai/chatkit", {
   method: "POST", headers: { origin: "https://workspace.test", "x-chat-scope": JSON.stringify(target),
    "x-chat-run": ID(42), "x-chat-quote": JSON.stringify({ maximumCredits: 10, tariffVersion: "fixture" }) },
   body: JSON.stringify({ type: "threads.create", params: { input: { attachments: [], content: [
    { type: "input_text", text: "Review " }, { type: "input_tag", id: document.id, text: "Spoofed name", data: { revision } },
   ] } } }),
  })
  try {
   expect((await handleWorkspaceChatKit(request("stale"))).status).toBe(409)
   expect(forward).not.toHaveBeenCalled()
   expect((await handleWorkspaceChatKit(request("1"))).status).toBe(200)
   const body = JSON.parse(String(forward.mock.calls[0][1]?.body))
   expect(body.turn).toMatchObject({ actor: context.user.id, prompt: "Review @{Mission}", context: [{ id: document.id, revision: "1" }] })
   expect(body.message.params.input.content).toEqual([{ type: "input_text", text: body.turn.prompt }])
   const { bridgeHeaders } = await import("@/features/workspace-ai/server/chatkit-bridge")
   const { executeChatKitTurn } = await import("@/features/workspace-ai/server/chatkit-execution")
   const research = await import("@/features/workspace-ai/server/research-run")
   const dispatch = vi.spyOn(research, "executeWorkspaceResearch").mockResolvedValue(Response.json({}, { status: 409 }))
   try {
    const raw = JSON.stringify(body.turn)
    const headers = await bridgeHeaders("execute", raw, "")
    const response = await executeChatKitTurn(new Request("https://workspace.test/execute", { method: "POST", headers, body: raw }))
    await response.text()
    expect(await dispatch.mock.calls[0][0].json()).toMatchObject({ prompt: body.turn.prompt, context: body.turn.context })
    for (const parent of [ID(99), null]) {
     const approved = JSON.stringify({ ...body.turn, quote: { ...body.turn.quote, approvalParent: parent, embeddingApproval: "fixture" } })
     const signed = await bridgeHeaders("execute", approved, "")
     const reply = await executeChatKitTurn(new Request("https://workspace.test/execute", { method: "POST", headers: signed, body: approved }))
     expect(reply.status).toBe(200)
     const event = JSON.parse((await reply.text()).trim())
     if (parent) {
      expect(event).toEqual({ admissionDenied: "conversation_changed" })
      expect(dispatch).toHaveBeenCalledTimes(1)
     }
    }
    expect(dispatch).toHaveBeenCalledTimes(2)
    const approved = await dispatch.mock.calls[1][0].json()
    expect(approved.embeddingApproval).toBe("fixture")
    expect(approved).not.toHaveProperty("approvalParent")
    for (const [reserved, shouldPreserve] of [[false, true], [true, false]]) {
     dispatch.mockResolvedValueOnce(Response.json({ reserved, failure: { code: "credits_unavailable" } }, { status: 409 }))
     const refusal = await executeChatKitTurn(new Request("https://workspace.test/execute", { method: "POST", headers, body: raw }))
     expect(JSON.parse(await refusal.text())).toEqual(shouldPreserve ? { admissionDenied: "credits_unavailable" } : { error: true })
    }
   } finally { dispatch.mockRestore() }
  } finally { forward.mockRestore() }
 })
 it("revalidates exact selected IDs with current actor context and returns references only",async()=>{
  mocks.load.mockImplementation(async (_kind, query, exact) => {
   expect(query).toBe(""); expect(exact).toBeTruthy()
   return exact === "file:old" ? [{...document,id:exact,contentAvailable:false,file:{format:"pdf",size:10}}] : [document]
  })
  const refs=[{id:document.id,revision:"1"},{id:"file:old",revision:"1"}]
  expect(await revalidateWorkspaceComposerContext(target,refs)).toEqual(refs)
  expect(mocks.context).toHaveBeenCalledWith(target,false,{includeDataViewSources:false})
  expect(mocks.load).toHaveBeenCalledWith("document","","file:old")
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("removes revoked, changed, unreadable and failed sources without discarding verified selections",async()=>{
  mocks.load.mockImplementation(async (_kind,_query,exact) => {
   if(exact === "document:failed")throw Error("unavailable")
   if(exact === "document:revoked")return []
   return [{...document,id:exact,revision:exact === "document:changed" ? "2" : "1",contentAvailable:exact !== "document:unreadable"}]
  })
  const refs=["mission","failed","revoked","changed","unreadable"].map(id=>({id:`document:${id}`,revision:"1"}))
  expect(await revalidateWorkspaceComposerContext(target,refs)).toEqual([refs[0]])
  mocks.context.mockRejectedValueOnce(Error("Workspace unavailable"))
  await expect(revalidateWorkspaceComposerContext(target,[refs[0]])).rejects.toThrow("Workspace unavailable")
  expect(mocks.provider).not.toHaveBeenCalled()
 })
 it("rejects injected authority and oversized reference checks before loading context",async()=>{
  await expect(revalidateWorkspaceComposerContext(target,Array.from({length:11},(_,i)=>({id:`file:f${i}`,revision:"1"})))).rejects.toThrow()
  await expect(revalidateWorkspaceComposerContext(target,[{id:document.id,revision:"1",title:"invented"} as never])).rejects.toThrow()
  expect(mocks.context).not.toHaveBeenCalled()
 })
 it("delivers selected contents to the first provider request and retains uncited dependencies",async()=>{
  const result={responseKind:"answer",answerEvidenceIds:[],title:"Garden plan",summary:"Support gardens",questions:[],unfulfilled:[],decisions:[],removeReferences:[],items:[]}
  mocks.provider.mockImplementation(() => (async function* () {
    yield { type:"response.completed", response:{ id:"r1", status:"completed",
      usage:{input_tokens:100,output_tokens:20,input_tokens_details:{cached_tokens:0}},
      output:[{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify(result)}]}],
    } }
  })())
  const config={tariff:{version:"test",model:"fixture",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000},maxSearchCalls:0,maxRounds:1,maxOutputTokens:1500,maxInputBytes:20000,maxCredits:20,maxCost:40000}
  const request={id:ID(9),target,prompt:"Build a plan",skill:"planning" as const,tariffVersion:"test",maximumCredits:20,context:[{id:document.id,revision:document.revision}]}
  const reply=await runResearchProvider({request,context,config,onResponse:async()=>{},isCanceled:async()=>false})
  expect(JSON.stringify(mocks.provider.mock.calls[0][0].input)).toContain(document.content)
  expect(reply.result?.dependencies?.records).toEqual(expect.arrayContaining([expect.objectContaining({id:document.id})]))
  expect(reply.result?.sources).toEqual([]) // Uncited evidence remains a dependency, not an invented citation.
  expect(JSON.parse(mocks.provider.mock.calls[0][0].input[0].content).selectedContext[0].evidence.coverage).toBe("complete")
 })
 it("does not include removed context and rejects revoked, changed or unreadable references",async()=>{
  expect((await prepareComposerContext(context,[])).records).toEqual([])
  expect(mocks.load).not.toHaveBeenCalled()
  await expect(prepareComposerContext(context,[{id:document.id,revision:"old"}])).rejects.toMatchObject({code:"sources_changed"})
  await expect(prepareComposerContext(context,[{id:"document:other",revision:"1"}])).rejects.toMatchObject({code:"sources_changed"})
  mocks.load.mockResolvedValue([{...document,contentAvailable:false}])
  await expect(prepareComposerContext(context,[{id:document.id,revision:"1"}])).rejects.toMatchObject({code:"verification_unavailable"})
 })
 it("revalidates even uncited selected sources before dispatch/apply",async()=>{
  const prepared=await prepareComposerContext(context,[{id:document.id,revision:"1"}])
  mocks.load.mockResolvedValue([{...document,revision:"2"}])
  expect(await prepared.tools.revalidate()).toBe(false)
 })
 it("bounds the combined text across ten references and rejects duplicates or invented authority",async()=>{
  const records=Array.from({length:10},(_,i)=>({...document,id:`document:d${i}`,content:"x".repeat(15000)}))
  mocks.load.mockResolvedValue(records)
  const prepared=await prepareComposerContext(context,records.map(({id,revision})=>({id,revision})))
  const disclosed=prepared.records.map(record=>{if(!("content" in record))throw Error("Expected document evidence, not guidance");return record})
  expect(disclosed.reduce((sum,record)=>sum+record.content.length,0)).toBeLessThanOrEqual(6000)
  expect(disclosed.every(record=>record.truncated)).toBe(true)
  expect(composerContextReferencesSchema.safeParse([{id:document.id,revision:"1",url:"https://evil.test"}]).success).toBe(false)
  expect(composerContextReferencesSchema.safeParse([{id:document.id,revision:"1"},{id:document.id,revision:"1"}]).success).toBe(false)
 })
 it("lists scoped categories without disclosing bodies; plan identity includes its objective",async()=>{
  const owner=particle(1,"objective")
  if(owner.type!=="objective")throw Error("fixture")
  owner.data.planning={plans:[{id:ID(8),title:"Pilot",revision:2,particleIds:[]}],proposals:[{id:ID(7),planId:ID(8),baseRevision:2,title:"Proposed pilot",particleIds:[],authorId:ID(90),createdAt:"2026-11-04T12:00:00Z",status:"pending"}]}
  const scoped={...context,graph:{...context.graph,particles:[owner]}}
  const plans=planKnowledgeRecords(scoped)
  expect(plans[0]).toMatchObject({id:`particle:${owner.id}:plan:${ID(8)}`,revision:`${owner.revision}:2`})
  expect(plans[1].id).toBe(`particle:${owner.id}:proposal:${ID(7)}`)
  expect(plans[1].content).toContain("Proposed")
  mocks.load.mockImplementation(async kind=>kind==="document"?[document]:kind==="particle"?plans:[])
  mocks.team.mockResolvedValue([{id:ID(91),name:"Alice",avatarUrl:"https://example.test/alice.webp"}])
  const listed=await listComposerContext(scoped,"")
  expect(listed.items.map(item=>item.group)).toEqual(["People","Documents","Plans","Plans"])
  expect(listed.items[0]).toMatchObject({title:"Alice",avatarUrl:"https://example.test/alice.webp"})
  expect(JSON.stringify(listed)).not.toContain("avatarSource")
  expect(JSON.stringify(listed)).not.toContain(document.content)
 })
})
describe("managed native composer preparation",()=>{
 const configuration={configurationHash:"a".repeat(64),nativeContextProfileHash:"a".repeat(64),generationEnabled:true,
  maximumProviderExposureMicrodollars:null,boundEvidence:null,maxCredits:0,memberBillingEnabled:false as const,
  staging:{policyId:ID(70),environment:"staging" as const,providerProjectId:"proj_native_fixture"},
  tariff:{version:"native-fixture",model:"fixture",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000}}
 const input={context,runId:ID(71),configuration,references:[{id:document.id,revision:document.revision}]}
 beforeEach(()=>{
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED","1");vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED","1")
  mocks.personalMemory.mockResolvedValue({enabled:true,organizationId:WORKSPACE,userId:context.user.id,revision:1,entries:[{value:"Personal private guidance"}]})
  mocks.organizationMemory.mockResolvedValue({enabled:true,organizationId:WORKSPACE,actorId:context.user.id,revision:2,entries:[{value:"Organization private guidance"}]})
 })
 it("reads no automatic Memory or implicit sources when nothing is selected",async()=>{
  expect(await prepareManagedNativeComposerContext({...input,references:[]})).toEqual({state:"empty",runId:input.runId})
  expect(mocks.native).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled()
  expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it.each(["1",null])("passes the exact selected reference (revision %j) to the producer without generic reads or Memory",async revision=>{
  const prepared={state:"prepared",runId:input.runId,binding:{sourceVersion:"snapshot-cas"},disclosure:{content:"Actual native snapshot"}}
  const reference={id:document.id,revision}
  mocks.native.mockResolvedValue(prepared)
  expect(await prepareManagedNativeComposerContext({...input,references:[reference]})).toBe(prepared)
  expect(mocks.native).toHaveBeenCalledExactlyOnceWith({context,runId:input.runId,configuration,reference})
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it.each([
  {state:"denied",runId:input.runId,reason:"source_changed",dispatch:false},
  {state:"denied",runId:input.runId,reason:"unsupported_source",dispatch:false},
  {state:"denied",runId:input.runId,reason:"access_denied",dispatch:false},
  {state:"denied",runId:input.runId,reason:"admission_closed",dispatch:false},
  {state:"unknown",runId:input.runId,reason:"native_context_unavailable",dispatch:false},
 ])("preserves producer $state/$reason without a generic or Memory fallback",async result=>{
  mocks.native.mockResolvedValue(result)
  expect(await prepareManagedNativeComposerContext(input)).toBe(result)
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled()
  expect(mocks.provider).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it.each([
  {references:[{id:"file:upload",revision:"1"}]}, {references:[{id:"person:contact",revision:"1"}]}, {references:[{id:"particle:objective",revision:"1"}]},
  {references:[...input.references,{id:"document:second",revision:"1"}]},
 ])("rejects an unsupported selection before any source or Memory read: %j",async ({references})=>{
  await expect(prepareManagedNativeComposerContext({...input,references})).rejects.toMatchObject({code:"invalid_request"})
  expect(mocks.native).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled()
  expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it("rejects supplied source content or authority instead of passing it to the producer",async()=>{
  await expect(prepareManagedNativeComposerContext({...input,references:[{...input.references[0],content:"Injected text"} as never]})).rejects.toThrow()
  expect(mocks.native).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled()
  expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it("keeps the existing legacy automatic Memory behavior when both scopes are enabled",async()=>{
  const prepared=await prepareComposerContext(context,[])
  expect(mocks.personalMemory).toHaveBeenCalledExactlyOnceWith(context,WORKSPACE)
  expect(mocks.organizationMemory).toHaveBeenCalledExactlyOnceWith(context,WORKSPACE)
  expect(JSON.stringify(prepared.records)).toContain("Personal private guidance")
  expect(JSON.stringify(prepared.records)).toContain("Organization private guidance")
  expect(mocks.native).not.toHaveBeenCalled()
 })
})
describe("managed native disclosure fitting",()=>{
 function prepared(content="a".repeat(1199)+"\u{1d11e}"+"z".repeat(6000)):ManagedNativeContextPrepared {
  const section=resolveRoadmapSections({roadmap:{sections:[{id:"native-guide",slug:"native-guide",title:"Guide",content,lastUpdated:null,documentSource:"editor"}]}}).find(value=>value.id==="native-guide")
  if(!section)throw Error("Expected native section fixture")
  const record=nativeDocumentKnowledgeRecord(section)
  const disclosure=knowledgeDisclosure(record,"read",6000), evidence=disclosure.evidence, coverage=evidence.textCoverage!
  if(coverage.totalCharacters===null || evidence.readAt===null)throw Error("Expected native fixture")
  return {state:"prepared",runId:ID(71),disclosure,binding:{profileHash:"a".repeat(64),sourceId:record.id,sourceVersion:"b".repeat(64),snapshotVersion:"c".repeat(64),
   disclosureHash:createHash("sha256").update(JSON.stringify(disclosure)).digest("hex"),
   dependencies:{version:1,contextFingerprint:"d".repeat(64),records:[{id:record.id,kind:"document",fingerprint:knowledgeFingerprint(record)}]},
   sources:[{id:record.id,kind:"workspace",title:record.title,href:record.href,revision:record.revision,checkedAt:evidence.checkedAt,
    evidence:{version:1,coverage:"excerpt",scope:"record",checkedAt:evidence.checkedAt,readAt:evidence.readAt,characters:disclosure.content.length,
     textCoverage:{availableCharacters:coverage.availableCharacters,totalCharacters:coverage.totalCharacters,ranges:[{start:0,end:disclosure.content.length}],complete:false},
     location:{kind:"reader_text",start:0,end:disclosure.content.length}}}]}}
 }
 it("fits only the current excerpt and rebinds exact truthful coverage without changing full-source versions/fingerprint",()=>{
  const original=prepared(), fitted=fitManagedNativeComposerContext(original,records=>String((records[0] as {content:string}).content).length<=1200)
  expect(fitted.disclosure.content).toHaveLength(1199)
  expect(fitted.binding).toMatchObject({sourceVersion:original.binding.sourceVersion,snapshotVersion:original.binding.snapshotVersion,dependencies:original.binding.dependencies,
   sources:[{evidence:{coverage:"excerpt",characters:1199,textCoverage:{availableCharacters:7201,totalCharacters:7201,ranges:[{start:0,end:1199}],complete:false},location:{start:0,end:1199}}}]})
  expect(fitted.binding.disclosureHash).toBe(createHash("sha256").update(JSON.stringify(fitted.disclosure)).digest("hex"))
  expect(fitted.binding.disclosureHash).not.toBe(original.binding.disclosureHash)
  expect(original.binding.sources[0].evidence.characters).toBe(6000);expect(original.disclosure.content).toHaveLength(6000)
  expect(mocks.load).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled();expect(mocks.native).not.toHaveBeenCalled()
  expect(mocks.personalMemory).not.toHaveBeenCalled();expect(mocks.organizationMemory).not.toHaveBeenCalled()
 })
 it("refuses an impossible mandatory budget before any reservation or reader fallback",()=>{
  expect(()=>fitManagedNativeComposerContext(prepared(),()=>false)).toThrow(expect.objectContaining({code:"context_too_large"}))
  expect(mocks.native).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it("refuses mismatched producer metadata instead of rebinding unverified content",()=>{
  const original=prepared()
  original.disclosure.content="Changed source body"
  expect(()=>fitManagedNativeComposerContext(original,()=>true)).toThrow()
  expect(mocks.native).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled();expect(mocks.drive).not.toHaveBeenCalled()
 })
 it.each([false,true])("fits the actual UTF-8 SDK request builder (continuation %j), including native metadata",continuation=>{
  const original=prepared("\u6f22".repeat(10000)), prompt="\u6f22".repeat(2000)
  const request={runId:original.runId,prompt,nativeContextEnabled:true,continuation}
  expect(managedChatRequestFits({...request,disclosure:original.disclosure})).toBe(false)
  const fitted=fitManagedNativeComposerContext(original,records=>managedChatRequestFits({...request,disclosure:records[0] as ManagedNativeContextPrepared["disclosure"]}))
  const body=continuation?managedChatContinuationRequest(original.runId,prompt,fitted.disclosure):managedChatCreateRequest(prompt,false,true,fitted.disclosure)
  expect(Buffer.byteLength(JSON.stringify(body),"utf8")).toBeLessThanOrEqual(20000)
  expect(fitted.disclosure.content.length).toBeGreaterThan(0);expect(fitted.disclosure.content.length).toBeLessThan(6000)
  expect(fitted.binding.sources[0].evidence.characters).toBe(fitted.disclosure.content.length)
  expect(fitted.binding.sources[0].evidence.textCoverage.totalCharacters).toBe(10000)
  expect(original.binding.sources[0].evidence.characters).toBe(6000)
 })
})
describe("composer typed menu tokens",()=>{
 it("opens / and @ at boundaries and closes after removing them",()=>{
  expect(composerToken("/",1)).toMatchObject({kind:"create",query:""})
  expect(composerToken("",0)).toBeNull()
  expect(composerToken("Plan with @docs",15)).toMatchObject({kind:"context",query:"docs"})
  for(const value of ["email@example.com","https://host/@docs","/path/file","`@code","@{Mission}"])expect(composerToken(value,value.length)).toBeNull()
 })
 it("preserves prose and caret on insertion in the middle of a request",()=>{
  const value="Use @mi for our plan",caret=7
  expect(replaceComposerToken(value,composerToken(value,caret),caret,"@{Mission}")).toEqual({value:"Use @{Mission}  for our plan",caret:15})
 })
})
