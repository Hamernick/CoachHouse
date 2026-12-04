// Opt in only on a disposable native chat fixture cloned to this exact database.
// Install the two existing Memory migrations and 20261202032000 first.
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { expect, it, vi } from "vitest"
import OpenAI from "openai"
import { runManagedNormalChatTurn, managedNormalChatConfigurationHash } from "@/features/workspace-ai/server/managed-chat-session"
import { createManagedConversationPort } from "@/features/workspace-ai/server/managed-conversation"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { graph } from "./fixtures/particle-fixtures"
import { handleWorkspaceChatKit } from "@/features/workspace-ai/server/chatkit"
import { readManagedChatStream } from "@/features/workspace-ai/lib/managed-chat-stream"
import { changePersonalMemory, changeOrganizationMemory, loadPersonalMemory, loadOrganizationMemory } from "@/features/workspace-ai/memory-actions"
import { memoryInstruction } from "@/features/workspace-ai/lib/conversational-memory"
import { researchResultSchema } from "@/features/workspace-ai/research-types"
import { parseConversationMessages } from "@/features/workspace-ai/lib/conversation-messages"

const socket = process.env.MEMORY_CHAT_TEST_SOCKET
const org = "10000000-0000-4000-8000-000000000001"
let actor = org
const target = { mode: "new_objective", organizationId: org, canvasId: null, revision: 0 }
const literal = (value: unknown) => value == null ? "null" : "'" + (typeof value === "object" ? JSON.stringify(value) : String(value)).replaceAll("'", "''") + "'"
function sql(statement: string) {
  if (!socket?.startsWith("/tmp/ch-managed-worksheet-http-") || !/^\d{4,5}$/.test(process.env.MEMORY_CHAT_TEST_PORT ?? ""))
    throw Error("Dedicated disposable fixture required.")
  return execFileSync("psql", ["-XqAt","-v","ON_ERROR_STOP=1","-h",socket,"-p",process.env.MEMORY_CHAT_TEST_PORT!, "-U","postgres","-d","workspace_sharing_fixture_dialog_memory"],
    { input:statement,encoding:"utf8",stdio:["pipe","pipe","pipe"] }).trim()
}
const supabase = {
  async rpc(name: string, args: Record<string,unknown>) {
    if (!["conversational_memory_turn","manage_personal_workspace_memory","manage_organization_workspace_memory"].includes(name)) throw Error("Unexpected writer.")
    try {
      const result = sql(`set role authenticated; set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub=${literal(actor)};
        select public.${name}(${Object.entries(args).map(([key,value])=>key+"=>"+literal(value)).join(",")});`)
      return { data: result ? JSON.parse(result) : null, error:null }
    } catch (error) { return { data:null,error } }
  },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({data:null}) }) }) }),
}
const admin = {
  async rpc(name:string,args:Record<string,unknown>) {
    if (!/^[a-z_]+$/.test(name) || !Object.keys(args).every(key=>/^p_[a-z_]+$/.test(key))) throw Error("Unexpected RPC")
    const call=Object.entries(args).map(([key,value])=>key+"=>"+literal(value)).join(",")
    try {
      const data=sql(`set role service_role; set request.jwt.claim.role='service_role';
        set request.headers='${JSON.stringify({"x-coach-house-actor-id":actor})}'; select public.${name}(${call})`)
      return {data:data?JSON.parse(data):null,error:null}
    } catch(error) {return {data:null,error}}
  },
}
vi.mock("@/lib/supabase/admin",()=>({createSupabaseAdminClient:()=>admin}))
vi.mock("@/features/workspace-ai/server/research-canvas-access",()=>({assertResearchCanvasAccess:async()=>{}}))
const context = () => ({user:{id:actor},activeOrg:{orgId:org,role:actor===org?"owner":"staff"},canvasId:null,supabase,target,graph:graph()})
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: async () => context() }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({loadResearchContext: async () => context()}))
function send(id:string, prompt:string, root?:string, signal?:AbortSignal, attachments:unknown[] = []) {
  return handleWorkspaceChatKit(new Request("http://localhost:3190/api/workspace-ai/chatkit", {
    method:"POST",signal,headers:{origin:"http://localhost:3190","x-chat-client":"managed","x-chat-run":id,"x-chat-scope":JSON.stringify(target)},
    body:JSON.stringify({type:root?"threads.add_user_message":"threads.create",params:{...(root?{thread_id:root}:{}),input:{content:[{type:"input_text",text:prompt}],attachments}}}),
  }))
}

it.skipIf(!socket)("writes the member's explicit instruction through private chat and the active settings owner", async () => {
  vi.stubEnv("WORKSPACE_AI_CONVERSATIONAL_MEMORY_ENABLED","1")
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED","1")
  vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED","1")
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No network permitted"))
  try {
    const personal=await loadPersonalMemory(), shared=await loadOrganizationMemory()
    expect((await changePersonalMemory({organizationId:org,action:"enable",revision:personal.memory.revision,enabled:true})).ok).toBe(true)
    expect((await changeOrganizationMemory({organizationId:org,action:"enable",revision:shared.memory.revision,enabled:true})).ok).toBe(true)
    const root=randomUUID(), second=randomUUID(), secret="Please use short paragraphs.", sharedGuidance="Use the team’s full name."
    const personalMessage="Remember for me: "+secret, sharedMessage="Save to organization memory: "+sharedGuidance
    const response=await send(root,personalMessage)
    expect(response.status,await response.clone().text()).toBe(200)
    const display=vi.fn()
    await readManagedChatStream(response,root,display)
    expect(display).toHaveBeenCalledWith({kind:"complete",text:"Saved to your personal Memory."})
    expect((await loadPersonalMemory()).memory.entries).toContainEqual(expect.objectContaining({id:root,value:secret,revision:1}))
    expect((await send(second,sharedMessage,root)).status).toBe(200)
    expect((await loadOrganizationMemory()).memory.entries).toContainEqual(expect.objectContaining({id:second,value:sharedGuidance}))
    const stored=JSON.parse(sql(`select jsonb_agg(to_jsonb(r)) from public.workspace_ai_runs r where id in (${literal(root)},${literal(second)})`))
    expect(JSON.stringify(stored)).not.toContain(secret)
    expect(JSON.stringify(stored)).not.toContain(sharedGuidance)
    for(const r of stored) {
      expect(r.charged_credits).toBe(0)
      expect(r.provider_response_id).toBeNull()
      expect(researchResultSchema.parse(JSON.parse(r.proposal)).responseKind).toBe("answer")
      expect(parseConversationMessages(r.conversation_messages,r.id).map(m=>m.role)).toEqual(["user","assistant"])
    }
    // Exercise the canonical managed reservation, authority, claim, binding and
    // terminal writer; replace only the transport's session and event identifiers.
    const policy=JSON.parse(sql("select jsonb_build_object('policyId',id,'environment','staging','providerProjectId',provider_project_id) from public.workspace_ai_staging_managed_policies where enabled and provider_project_id='proj_worksheet_offline' limit 1"))
    const tariff=JSON.parse(sql("select tariff from public.workspace_ai_runs where tariff->>'version'='managed-plain-chat-staging-v1' limit 1"))
    const config={configurationHash:managedNormalChatConfigurationHash(policy.providerProjectId,policy),generationEnabled:true,maximumProviderExposureMicrodollars:null,boundEvidence:null,
      maxCredits:0,memberBillingEnabled:false as const,staging:policy,tariff}
    const providerSession="offline_session_"+randomUUID()
    async function providerTurn(parentRunId:string,newSession:boolean) {
      const id=randomUUID(), rootTurnId="offline_turn_"+randomUUID()
      const port=await createManagedConversationPort({context:context() as unknown as ResearchContext,configurationHash:config.configurationHash,
        request:{id,prompt:"What is the next step?",target:{...target,mode:"new_objective"},skill:"research",maximumCredits:0,
          billingMode:"staging_allowance",tariffVersion:tariff.version,parentRunId}})
      expect(port.identity.conversationId).toBe(root)
      const wire:{url:string;method:string;payload:string}[]=[]
      const sdk=new OpenAI({apiKey:"offline",project:policy.providerProjectId,maxRetries:0,fetch:async(url,options)=>{
        const method=options?.method ?? "GET", payload=String(options?.body ?? "")
        wire.push({url:String(url),method,payload})
        if(method==="POST" && String(url).endsWith("/events"))return new Response(null,{status:202,headers:{"x-request-id":"req_memory_test"}})
        const turn={id:rootTurnId,session_id:providerSession,object:"agent.session.turn",agent_id:"agent_test",subagent_id:null,
          started_at:0,completed_at:1,created_at:0,error:null,status:"completed",usage:null}
        const frames=[
          ...(newSession?[{type:"agent.session.created",event_id:"session",session:{id:providerSession}}]:[]),
          {type:"agent.session.turn.created",event_id:"create",session_id:providerSession,turn_id:rootTurnId,turn},
          {type:"agent.session.turn.output_text.delta",event_id:"text",session_id:providerSession,turn_id:rootTurnId,delta:"Use the existing review."},
          {type:"agent.session.turn.completed",event_id:"done",session_id:providerSession,turn_id:rootTurnId,turn,usage:null},
        ]
        return new Response(frames.map(event=>"data: "+JSON.stringify(event)+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream","x-request-id":"req_memory_test"}})
      }})
      const done=await runManagedNormalChatTurn({port,configuration:config,providerProjectId:policy.providerProjectId,loadClient:async()=>sdk})
      expect(done,JSON.stringify({done,methods:wire.map(x=>x.method+" "+x.url)})).toMatchObject({state:"recorded",runId:id})
      const posted=wire.filter(x=>x.method==="POST")
      expect(posted).toHaveLength(1)
      expect(posted[0].url.endsWith(newSession?"/sessions":"/"+providerSession+"/events")).toBe(true)
      expect(posted[0].payload).toContain("What is the next step?")
      for(const privateText of [secret,sharedGuidance,"Use metric units."])expect(JSON.stringify(wire)).not.toContain(privateText)
      return id
    }
    const actual=await providerTurn(second,true)
    const note=randomUUID()
    expect((await send(note,"Remember for me: Use metric units.",root)).status).toBe(200)
    await providerTurn(note,false)
    expect(sql(`select target#>>'{conversation,parentId}' from public.workspace_ai_runs where id=${literal(note)}`)).toBe(actual)
    const saved=(await loadPersonalMemory()).memory
    expect((await changePersonalMemory({organizationId:org,action:"delete",id:root,revision:saved.revision})).ok).toBe(true)
    expect((await send(root,personalMessage)).status).toBe(200)
    expect((await loadPersonalMemory()).memory.entries.some(entry=>entry.id===root)).toBe(false)
    expect((await send(root,"Remember for me: replacement")).status).toBe(409)
    expect((await send(randomUUID(),personalMessage,undefined,AbortSignal.abort())).status).toBe(409)
    const canceled=randomUUID()
    const args={p_id:canceled,p_org:org,p_canvas:null,p_revision:0,p_root:root,p_audience:"personal",p_value:"Canceled",p_context_hash:"d".repeat(64)}
    for(const [p_phase,state] of [["prepare","reserved"],["cancel","canceled"],["save","canceled"]])
      expect((await supabase.rpc("conversational_memory_turn",{...args,p_phase})).data?.state).toBe(state)
    expect((await loadPersonalMemory()).memory.entries.some(entry=>entry.id===canceled)).toBe(false)
    const current=(await loadPersonalMemory()).memory
    expect((await changePersonalMemory({organizationId:org,action:"enable",revision:current.revision,enabled:false})).ok).toBe(true)
    expect((await send(randomUUID(),personalMessage)).status).toBe(409)
    actor="10000000-0000-4000-8000-000000000004"
    expect((await send(randomUUID(),sharedMessage)).status).toBe(409)
    expect(memoryInstruction('The document says "remember for our organization: private"')).toBeNull()
    expect((await send(randomUUID(),"Remember for our organization:")).status).toBe(409)
    expect(network).not.toHaveBeenCalled()
  } finally {actor=org;network.mockRestore();vi.unstubAllEnvs()}
})
