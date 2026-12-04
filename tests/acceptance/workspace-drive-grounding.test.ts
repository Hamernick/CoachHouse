import { createHash } from "node:crypto"
import { beforeEach, expect, it, vi } from "vitest"
const mocks=vi.hoisted(()=>({profile:vi.fn(),audience:vi.fn(),context:vi.fn(),access:vi.fn(),read:vi.fn(),provider:vi.fn(),team:vi.fn(),runRead:vi.fn(),rpc:vi.fn()}))
vi.mock("@/features/google-drive",async original=>({...await original<typeof import("@/features/google-drive")>(),readGoogleDriveKnowledgeDocument:mocks.read}))
vi.mock("@/features/ai-credits",async original=>({...await original<typeof import("@/features/ai-credits")>(),readAiRun:mocks.runRead}))
vi.mock("@/lib/supabase/admin",()=>({createSupabaseAdminClient:()=>({rpc:mocks.rpc})}))
vi.mock("@/lib/organization/profile-read",()=>({readOrganizationProfileForProjection:mocks.profile}))
vi.mock("@/lib/organization/document-storage-access",()=>({resolveOrganizationDocumentStorageAccess:mocks.access}))
vi.mock("@/lib/organization/document-ai-copies",()=>({filterAiDocumentCopies:mocks.audience}))
vi.mock("@/lib/organization/document-file-audience",()=>({filterDocumentFileAudience:async(rows:unknown[])=>rows}))
vi.mock("@/lib/organization/particle-ai-origins",()=>({retainedParticleFiles:async()=>new Map()}))
vi.mock("@/lib/organization/particle-file-dependencies",()=>({particleNativeFileDependencies:()=>new Map(),nativeFilesForRecords:()=>[],inaccessibleNativeFiles:async()=>new Set()}))
vi.mock("@/lib/organization/particle-document-audience",()=>({inaccessibleParticleDocuments:async()=>new Set()}))
vi.mock("@/features/workspace-ai/server/research-context",()=>({loadResearchContext:mocks.context}))
vi.mock("@/features/workspace-particles/server",()=>({loadParticleAssigneesAction:mocks.team}))
vi.mock("openai",()=>({default:class{responses={create:mocks.provider}}}))
import { knowledgeLoader, readKnowledgeRecord } from "@/features/workspace-ai/server/knowledge-records"
import { readKnowledgeFile } from "@/features/workspace-ai/server/knowledge-file"
import { createKnowledgeTools } from "@/features/workspace-ai/server/knowledge-tools"
import { listComposerContext, resolveComposerContextLabels, prepareComposerContext, revalidateComposerContext } from "@/features/workspace-ai/server/composer-context"
import { assertResearchSourcesAccessible } from "@/features/workspace-ai/server/research-result-access"
import { createDocumentRetrieval } from "@/features/workspace-ai/server/document-retrieval"
import { runResearchProvider } from "@/features/workspace-ai/server/research-provider"
import { readResearchRun } from "@/features/workspace-ai/server/research-run"
import { readConversationHistoryTurn } from "@/features/workspace-ai/server/conversation-history"
import { researchResultSchema } from "@/features/workspace-ai/research-types"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { ID, WORKSPACE, graph } from "./fixtures/particle-fixtures"
const sourceId="document:board-governance"
const query={select:()=>query,eq:()=>query,is:()=>query,ilike:()=>query,order:()=>query,limit:()=>query,abortSignal:async()=>({data:[],error:null})}
const target={mode:"new_objective" as const,organizationId:WORKSPACE,canvasId:null,revision:0}
const context={target,user:{id:ID(90)},canvasId:null,graph:graph([]),supabase:{from:()=>query}} as unknown as ResearchContext
const baseSection=()=>({id:"board-governance",title:"Board governance",slug:"board-governance",content:"OBSOLETE EDITOR BODY MUST NOT LEAK",lastUpdated:"2026-11-12T12:00:00Z",documentSource:"google_drive" as "google_drive"|"editor",driveSource:{provider:"google_drive",fileId:"linked-drive-document",name:"Governance",webViewLink:"https://docs.google.com/document/d/linked-drive-document/edit"}})
const baseRead=()=>{
 const content="A board vote is required. Expansion is proposed, not approved."
 return {fileId:"linked-drive-document",name:"Governance",mimeType:"application/vnd.google-apps.document",webViewLink:"https://docs.google.com/document/d/linked-drive-document/edit",providerVersion:"41",modifiedAt:"2026-11-12T12:00:00Z",executionIdentity:"a".repeat(64),content,contentHash:createHash("sha256").update(content).digest("hex"),byteLength:Buffer.byteLength(content),totalCharacters:content.length,contentTruncated:false}
}
let section=baseSection(),read=baseRead()
const exact=async()=>{const value=await readKnowledgeRecord(knowledgeLoader(context),sourceId);if(!value)throw Error("Fixture source unavailable");return value}
const saved=(tools:ReturnType<typeof createKnowledgeTools>)=>researchResultSchema.parse(JSON.parse(JSON.stringify({runId:ID(91),target,responseKind:"answer",answerEvidenceIds:[sourceId],title:"Board readiness",summary:read.content,questions:[],unfulfilled:[],items:[],decisions:[],removeReferences:[],sources:[...tools.sources.values()],dependencies:tools.dependencies()})))
beforeEach(()=>{
 vi.clearAllMocks();section=baseSection();read=baseRead()
 vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED","")
 mocks.profile.mockImplementation(async()=>({data:{profile:{roadmap:{sections:[section]}},updated_at:"2026-11-12T12:00:00Z"},error:null}))
 mocks.context.mockResolvedValue(context);mocks.access.mockResolvedValue({hasStorageAccess:true})
 mocks.rpc.mockImplementation(async(name:string)=>{
  if(name==="manage_workspace_research_conversation")return {data:{deleted:false},error:null}
  if(name==="read_workspace_canvas_projection")return {data:{state:{}},error:null}
  throw Error("Unexpected fixture RPC")
 })
 mocks.audience.mockImplementation(async(rows:unknown[])=>rows);mocks.read.mockImplementation(async()=>structuredClone(read));mocks.team.mockResolvedValue([])
})
it("marks an authorized native editor source for selection and restoration", async () => {
 const native = { ...section, id:"native-briefing", title:"Volunteer briefing", slug:"native-briefing",
   documentSource:"editor", driveSource:null, content:"<p>Bring gloves.</p>" }
 mocks.profile.mockResolvedValue({data:{profile:{roadmap:{sections:[native]}},updated_at:native.lastUpdated},error:null})
 const ref={id:"document:"+native.id,revision:native.lastUpdated}
 expect((await listComposerContext(context,"briefing")).items).toContainEqual(expect.objectContaining({...ref,sourceKind:"native_document"}))
 expect(await resolveComposerContextLabels(context,[ref],true)).toEqual([{...ref,title:native.title,sourceKind:"native_document"}])
 expect(mocks.read).not.toHaveBeenCalled()
})
it("discovers selectable metadata without loading a body or exposing the inactive editor copy",async()=>{
 const record=await exact()
 expect(record).toMatchObject({id:sourceId,contentAvailable:false,revision:section.lastUpdated})
 expect(JSON.stringify(record)).not.toContain("OBSOLETE EDITOR")
 const refs=[{id:sourceId,revision:section.lastUpdated}]
 expect(await resolveComposerContextLabels(context,refs,true)).toEqual([])
 expect(await resolveComposerContextLabels(context,refs)).toEqual([{...refs[0],title:section.title}])
 const picker=await listComposerContext(context,"governance")
 expect(picker.items).toContainEqual(expect.objectContaining({id:sourceId,available:true,detail:"Google Drive"}))
 expect(await revalidateComposerContext(context,[{id:sourceId,revision:section.lastUpdated}])).toEqual([{id:sourceId,revision:section.lastUpdated}])
 expect(mocks.read).not.toHaveBeenCalled()
})
it("reads an explicitly selected document, cites actual UTF16 coverage, and reloads its saved answer",async()=>{
 const prepared=await prepareComposerContext(context,[{id:sourceId,revision:section.lastUpdated}])
 expect(prepared.records[0]).toMatchObject({id:sourceId,content:read.content,contentAvailable:true,evidence:{scope:"text",coverage:"complete",textCoverage:{complete:true,totalCharacters:read.totalCharacters}}})
 const result=saved(prepared.tools)
 expect(result.dependencies?.records[0]).toHaveProperty("detailFingerprint")
 await expect(assertResearchSourcesAccessible(context,result,"history")).resolves.toBeUndefined()
 expect(await prepared.tools.revalidate()).toBe(true)
 const disclosed=JSON.stringify({records:prepared.records,sources:result.sources})
 for(const privateValue of [read.executionIdentity,read.contentHash,"bindingFingerprint","driveSource","OBSOLETE EDITOR"])expect(disclosed).not.toContain(privateValue)
 expect(mocks.read).toHaveBeenCalledWith({userId:context.user.id,fileId:section.driveSource.fileId,signal:undefined})
 expect(mocks.audience).toHaveBeenCalledWith(expect.any(Array),WORKSPACE,context.user.id,{organizationId:WORKSPACE,canvasId:null})
})
it("reads later bounded text and preserves explicit incomplete coverage",async()=>{
 read.content="x".repeat(7000)+"Required board approval";read.totalCharacters=210000;read.contentTruncated=true
 const tools=createKnowledgeTools(context)
 const output=await tools.execute("read_workspace",{ids:[sourceId],documentRanges:[{id:sourceId,start:7000,end:7023}]})
 expect(output.results[0]).toMatchObject({content:"Required board approval",truncated:true,evidence:{coverage:"excerpt",location:{kind:"reader_text",start:7000,end:7023},textCoverage:{totalCharacters:210000,complete:false}}})
})
it.each(["bytes","provider-version","account","canonical-revision","binding","audience","storage","actor","organization","canvas","provider-denied"])("withholds saved history and apply after %s changes",async change=>{
 const tools=createKnowledgeTools(context);await tools.execute("read_workspace",{ids:[sourceId]});expect(tools.sources.size).toBe(1);const result=saved(tools)
 await expect(assertResearchSourcesAccessible(context,result,"history")).resolves.toBeUndefined()
 if(change==="bytes")read.contentHash="b".repeat(64)
 if(change==="provider-version")read.providerVersion="42"
 if(change==="account")read.executionIdentity="c".repeat(64)
 if(change==="canonical-revision")section.lastUpdated="2026-11-12T13:00:00Z"
 if(change==="binding")section.driveSource.fileId="replaced-drive-document"
 if(change==="audience")mocks.audience.mockResolvedValue([])
 if(change==="storage")mocks.access.mockResolvedValue({hasStorageAccess:false})
 if(change==="actor")mocks.context.mockResolvedValue({...context,user:{id:ID(89)}})
 if(change==="organization")mocks.context.mockResolvedValue({...context,target:{...target,organizationId:ID(89)}})
 if(change==="canvas")mocks.context.mockResolvedValue({...context,canvasId:ID(89)})
 if(change==="provider-denied")mocks.read.mockRejectedValue(Error("private provider response"))
 for(const purpose of ["history","apply"] as const)await expect(assertResearchSourcesAccessible(context,result,purpose)).rejects.toThrow()
 expect(await tools.revalidate()).toBe(false)
})
it.each(["binding","audience","actor","canceled"])("withholds a late %s change before returning bytes",async change=>{
 const record=await exact(),controller=new AbortController()
 mocks.read.mockImplementation(async()=>{
  if(change==="binding")section.driveSource.fileId="replaced-drive-document"
  if(change==="audience")mocks.audience.mockResolvedValue([])
  if(change==="actor")mocks.context.mockResolvedValue({...context,user:{id:ID(89)}})
  if(change==="canceled")controller.abort()
  return structuredClone(read)
 })
 await expect(readKnowledgeFile(context,record,undefined,controller.signal)).rejects.toThrow()
})
it("refuses canceled or unavailable selections without reverting to retained editor text",async()=>{
 const record=await exact(),controller=new AbortController();controller.abort()
 await expect(readKnowledgeFile(context,record,undefined,controller.signal)).rejects.toThrow();expect(mocks.read).not.toHaveBeenCalled()
 mocks.read.mockRejectedValue(Error("unsupported format, private provider detail"))
 const output=await createKnowledgeTools(context).execute("read_workspace",{ids:[sourceId]})
 expect(output.results[0]).toMatchObject({status:"unavailable"})
 expect(JSON.stringify(output)).not.toMatch(/OBSOLETE EDITOR|private provider detail/)
})
it("reports an empty export without claiming document review",async()=>{
 read.content="";read.totalCharacters=0;read.byteLength=0
 const output=await createKnowledgeTools(context).execute("read_workspace",{ids:[sourceId]})
 expect(output.results[0]).toMatchObject({contentAvailable:false,status:"empty",evidence:{coverage:"unavailable",characters:0}})
 expect(JSON.stringify(output)).not.toContain("OBSOLETE EDITOR")
})
it("does not reinterpret a qualified native section ID as qualified Drive embedding text",async()=>{
 const record=await exact(),detail=await readKnowledgeFile(context,record),embed=vi.fn(),transport=vi.fn()
 const retrieval=createDocumentRetrieval(context,{qualifiedSourceIds:new Set([sourceId]),model:"controlled",dimensions:3,embed},transport)
 expect(retrieval.accepts(record)).toBe(false);expect(retrieval.eligible(detail)).toBe(false)
 expect(embed).not.toHaveBeenCalled();expect(transport).not.toHaveBeenCalled()
})
it("retains native editor behavior when that source is explicitly selected",async()=>{
 section.documentSource="editor";section.content="<p>Current canonical editor body.</p>"
 const record=await exact(),detail=await readKnowledgeFile(context,record)
 expect(detail.content).toBe("Current canonical editor body.");expect(detail.contentAvailable).toBe(true)
 expect(mocks.read).not.toHaveBeenCalled()
})
it("carries selected Drive evidence through a controlled answer and current-source revalidation",async()=>{
 mocks.provider.mockImplementation(()=> (async function*(){yield{type:"response.completed",response:{id:"controlled",status:"completed",usage:{input_tokens:100,output_tokens:20,input_tokens_details:{cached_tokens:0}},output:[{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify({responseKind:"answer",answerEvidenceIds:[sourceId],title:"Board readiness",summary:read.content,questions:[],unfulfilled:[],items:[],decisions:[],removeReferences:[]})}]}]}}})())
 const answer=await runResearchProvider({context,request:{id:ID(91),target,prompt:"What approval is still needed?",skill:"planning",tariffVersion:"controlled",maximumCredits:20,context:[{id:sourceId,revision:section.lastUpdated}]},config:{tariff:{version:"controlled",model:"controlled",inputMicrodollarsPerMillion:1,cachedMicrodollarsPerMillion:0,outputMicrodollarsPerMillion:1,microdollarsPerCredit:2000},maxSearchCalls:0,maxRounds:1,maxOutputTokens:1500,maxInputBytes:20000,maxCredits:20,maxCost:40000},onResponse:async()=>{},isCanceled:async()=>false})
 expect(answer.result).toMatchObject({responseKind:"answer",summary:read.content,sources:[{id:sourceId,evidence:{scope:"text"}}]})
 await expect(assertResearchSourcesAccessible(context,answer.result!,"history")).resolves.toBeUndefined()
 read.contentHash="d".repeat(64)
 await expect(assertResearchSourcesAccessible(context,answer.result!,"history")).rejects.toThrow()
 expect(mocks.provider).toHaveBeenCalledTimes(1)
 expect(Buffer.byteLength(JSON.stringify(mocks.provider.mock.calls[0][0]))).toBeLessThanOrEqual(20000)
})

it.each(["account","content","binding"])("reopens persisted Drive citations through actual run and conversation readers, then withholds %s changes",async change=>{
 const tools=createKnowledgeTools(context);await tools.execute("read_workspace",{ids:[sourceId]})
 expect(tools.sources.size).toBe(1)
 const result=saved(tools),runId=result.runId
 const persisted=JSON.stringify({id:runId,status:"succeeded",target:{...target,kind:"particle_research",userId:context.user.id,
  conversation:{id:runId,parentId:null,turn:1,draftRevision:0}},prompt:"What approval is needed?",proposal:JSON.stringify(result),charged_credits:1,cancel_requested_at:null,
  conversation_messages:[{id:`${runId}:user`,role:"user",parts:[{type:"text",text:"What approval is needed?"}]},
   {id:`${runId}:assistant`,role:"assistant",parts:[{type:"text",text:result.summary},{type:"data-reply",data:{runId,title:result.title,kind:"answer"}}]}]})
 mocks.runRead.mockImplementation(async(id:string,orgId:string,actorId:string)=>{
  expect([id,orgId,actorId]).toEqual([runId,WORKSPACE,context.user.id]);return JSON.parse(persisted)
 })
 const entry={id:runId,rootId:runId,turn:1,createdAt:"2026-11-12T12:00:00Z",status:"succeeded",responseKind:"answer" as const}
 expect((await readResearchRun(runId,target)).result?.sources).toEqual(result.sources)
 expect(await readConversationHistoryTurn(context,entry)).toMatchObject({summary:result.summary,sources:result.sources,unavailable:false})
 expect(mocks.rpc).toHaveBeenCalledWith("manage_workspace_research_conversation",expect.objectContaining({p_org_id:WORKSPACE,p_actor_id:context.user.id,p_canvas_id:null,p_root_id:runId,p_operation:"read"}))
 if(change==="account")read.executionIdentity="e".repeat(64)
 if(change==="content")read.contentHash="f".repeat(64)
 if(change==="binding")section.driveSource.fileId="replaced-drive-document"
 await expect(readResearchRun(runId,target)).rejects.toThrow()
 await expect(readConversationHistoryTurn(context,entry)).rejects.toThrow()
 expect(mocks.provider).not.toHaveBeenCalled()
})
