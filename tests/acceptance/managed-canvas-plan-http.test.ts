import { randomUUID } from "node:crypto"
import OpenAI from "openai"
import { afterEach, expect, it, vi } from "vitest"
import { worksheetFixtureOrg as org, worksheetFixtureSocket, worksheetFixtureSql as sql, worksheetSqlClient as client } from "./fixtures/managed-worksheet-http"
import { grantDocumentFixtureClient, grantDocumentAdminFixtureClient } from "./fixtures/managed-grant-document-profile"
import { financePlanPrompt, financePlanReply } from "./fixtures/managed-canvas-plan"
import { executeWorkspaceResearch, readResearchRun } from "@/features/workspace-ai/server/research-run"
import { managedNormalChatConfigurationHash } from "@/features/workspace-ai/server/managed-chat-session"
import { createResearchDraft } from "@/features/workspace-ai/lib/research-draft"
import { getWorkspaceResearch } from "@/features/workspace-ai/research-actions"
import { accessWorkspaceResearchDraft } from "@/features/workspace-ai/research-draft-actions"
import { readWorkspaceResearchSourceEffects, applyWorkspaceResearchSourceEffects } from "@/features/workspace-ai/research-source-actions"
import { readConversationHistoryTurn } from "@/features/workspace-ai/server/conversation-history"
import { loadResearchContext } from "@/features/workspace-ai/server/research-context"
import { applyWorkspaceResearchAction } from "@/app/(dashboard)/my-organization/_lib/workspace-research-actions"
import { writeWorkspaceParticleBatch } from "@/app/(dashboard)/my-organization/_lib/workspace-particle-write"
import { particleCardOperation } from "@/features/workspace-particles/lib/particle-card-actions"
import { emptyParticleGraph, type ParticleGraph } from "@/features/workspace-particles"

const mocks = vi.hoisted(() => ({ deployment: vi.fn(), sdk: vi.fn() }))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: async () => ({
  user: {id:org}, activeOrg: {orgId:org,role:"owner"}, supabase: grantDocumentFixtureClient(),
}) }))
vi.mock("@/lib/organization/active-org", async original => ({ ...(await original<object>()), resolveActiveOrganization: async () => ({orgId:org,role:"owner"}) }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: ({actorId}: {actorId?:string}={}) => grantDocumentAdminFixtureClient(actorId ?? org) }))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => client(org,false) }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: async (target: unknown) => ({
  user:{id:org}, activeOrg:{orgId:org,role:"owner"}, canvasId:null, target, graph: board(), supabase:client(org,false),
}) }))
vi.mock("@/features/workspace-ai/server/managed-chat-session", async original => ({
  ...(await original<typeof import("@/features/workspace-ai/server/managed-chat-session")>()), managedChatRequestDeployment:mocks.deployment,loadManagedNormalChatClient:mocks.sdk,
}))
function board(): ParticleGraph {
  return JSON.parse(sql(`select state->'particleGraph' from public.organization_workspace_boards where org_id='${org}'`))
}
afterEach(() => vi.unstubAllEnvs())
it.skipIf(!worksheetFixtureSocket || process.env.MANAGED_CANVAS_PLAN_FIXTURE !== "1")("reopens the Finance proposal and adds the three native members with one verified plan application", async () => {
  for (const flag of ["WORKSPACE_AI_MANAGED_CANVAS_PLANS","WORKSPACE_AI_DATA_VIEW_OUTPUTS","WORKSPACE_AI_FORM_OUTPUTS","NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION"]) vi.stubEnv(flag,"1")
  vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_ENABLED","true")
  vi.stubEnv("WORKSPACE_AI_MANAGED_FUNDING_ENABLED","0")
  const policy = randomUUID(), session = "sess_" + randomUUID(), turn = "turn_" + randomUUID(), id = randomUUID()
  const stage = { policyId:policy, providerProjectId:"proj_worksheet_offline", environment:"staging" as const }
  const hash = managedNormalChatConfigurationHash(stage.providerProjectId,stage,false,undefined,false,true)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_APPROVED_HASH",hash)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_ORGANIZATION_ID",org)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_ACTOR_ID",org)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_CANVAS_ID","default")
  const fee = {version:"managed-plain-chat-staging-v1",model:"gpt-6.1-sol",inputMicrodollarsPerMillion:2000000,cachedMicrodollarsPerMillion:100000,outputMicrodollarsPerMillion:10000000,microdollarsPerCredit:2000}
  sql(`insert into public.workspace_ai_staging_managed_policies(id,enabled,org_id,actor_ids,provider_project_id,approval_reference,allowance_microdollars,unknown_expense_accepted,potential_concurrent_expense_accepted,starts_at,expires_at,retained_evaluation_liabilities)
    select '${policy}',true,org_id,actor_ids,provider_project_id,'isolated canvas plan fixture',allowance_microdollars,true,true,now()-interval '1 minute',now()+interval '23 hours',retained_evaluation_liabilities
    from public.workspace_ai_staging_managed_policies where id='3b64c5ca-8962-4bd4-8344-3f9bd453520e';
    insert into public.workspace_ai_personal_staging_grants(policy_id,local_profile_hash,approval_reference)
      values('${policy}','${managedNormalChatConfigurationHash(stage.providerProjectId,stage)}','isolated ordinary pin');
    update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph}','${JSON.stringify(emptyParticleGraph(org))}'::jsonb) where org_id='${org}'`)
  mocks.deployment.mockResolvedValue({ selected:true,providerProjectId:stage.providerProjectId,questionsEnabled:false,nativeContextEnabled:false,fundingEnabled:false,configuration:{
    configurationHash:hash,generationEnabled:true,memberBillingEnabled:false,staging:stage,maximumProviderExposureMicrodollars:null,boundEvidence:null,maxCredits:0,tariff:fee,
  } })
  const root = { id:turn,session_id:session,subagent_id:null }
  const frames = [
    {type:"agent.session.created",event_id:"s",session:{id:session}},
    {type:"agent.session.turn.created",event_id:"t",session_id:session,turn_id:turn,turn:root},
    {type:"agent.session.turn.output_text.delta",event_id:"text",session_id:session,turn_id:turn,delta:JSON.stringify({result:financePlanReply})},
    {type:"agent.session.turn.completed",event_id:"done",session_id:session,turn_id:turn,turn:{...root,status:"completed",usage:null}},
  ]
  const provider = vi.fn(async () => new Response(frames.map(frame => "data: "+JSON.stringify(frame)+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream","x-request-id":"req_offline_canvas_plan"}}))
  mocks.sdk.mockResolvedValue(new OpenAI({project:stage.providerProjectId,apiKey:"offline-test",maxRetries:0,fetch:provider}))
  const target = {mode:"new_objective" as const,organizationId:org,canvasId:null,revision:0}
  const request = (runId: string) => new Request("http://localhost/api/workspace-ai/research",{method:"POST",headers:{origin:"http://localhost","content-type":"application/json","x-managed-only":"1"},
    body:JSON.stringify({id:runId,prompt:financePlanPrompt,target,skill:"research",billingMode:"staging_allowance",maximumCredits:0,tariffVersion:fee.version})})
  const otherRun = randomUUID()
  expect((await executeWorkspaceResearch(request(otherRun))).ok).toBe(false)
  expect(sql(`select count(*) from public.workspace_ai_runs where id='${otherRun}'`)).toBe("0")
  expect(provider).not.toHaveBeenCalled()
  sql(`insert into public.workspace_ai_canvas_plan_trials(org_id,actor_id,canvas_key,policy_id,configuration_hash,expires_at) values('${org}','${org}','default','${policy}','${hash}',now()+interval '30 minutes')`)
  const response = await executeWorkspaceResearch(request(id))
  const body = await response.json()
  expect(response.status,JSON.stringify(body)).toBe(200)
  expect(body.run).toMatchObject({id,applicability:"review_required",result:{responseKind:"proposal",title:"Volunteer orientation"}})
  expect((await executeWorkspaceResearch(request(otherRun))).ok).toBe(false)
  expect(sql(`select run_id from public.workspace_ai_canvas_plan_trials where configuration_hash='${hash}'`)).toBe(id)
  expect(sql(`select count(*) from public.workspace_ai_runs where id='${otherRun}'`)).toBe("0")
  const reopened = await readResearchRun(id,target)
  expect(reopened.result).toEqual(body.run.result)
  expect(await getWorkspaceResearch(id,target,true)).toMatchObject({run:reopened,checkpoint:{revision:0,draft:null,attempted:false}})
  const result = reopened.result!
  const historyEntry = { id, rootId:id, createdAt:new Date().toISOString(),status:"succeeded",turn:1,responseKind:"proposal" as const,title:result.title }
  const readChatTurn = async () => readConversationHistoryTurn(await loadResearchContext(target,false),historyEntry)
  const entry = await readChatTurn()
  expect(entry).toMatchObject({summary:financePlanReply.summary,responseKind:"proposal"})
  expect(entry.originalPlanItems?.map(item => item.title)).toEqual(result.items.map(item => item.title))
  const draft = createResearchDraft(result)
  expect(await accessWorkspaceResearchDraft(id,target,{revision:0,editId:randomUUID(),draft,attempted:true})).toHaveProperty("checkpoint.attempted",true)
  expect(await readWorkspaceResearchSourceEffects({runId:id,target})).toMatchObject({effects:[{status:"not_created"}]})
  expect(board().particles).toHaveLength(0)
  expect(await applyWorkspaceResearchSourceEffects({runId:id,target})).toMatchObject({effects:[{status:"created"}]})
  expect(await applyWorkspaceResearchAction({runId:id,organizationId:org,target,draft})).toMatchObject({ok:true})
  const stored = board()
  const objective = stored.particles.find(item => item.type === "objective")
  expect(objective?.data.planning?.proposals[0]).toMatchObject({researchRunId:id})
  expect(objective?.data.planning?.proposals[0].particleIds).toHaveLength(3)
  const widgets = stored.particles.flatMap(p => p.type === "activity" && p.data.widget ? [p.data.widget] : [])
  expect(widgets.map(w => w.kind)).toEqual(["notes","data_view","form"])
  const form = widgets.find(w => w.kind==="form")
  expect(form?.definition.questions.map(q => q.label)).toEqual(["Name","Preferred shift"])
  const viewId = result.outputBindings![0].viewId
  expect(sql(`select string_agg((values->>'amount'),',' order by (values->>'amount')::numeric) from public.organization_data_rows where table_id=(select table_id from public.organization_data_views where id='${viewId}')`)).toBe("60,90,150")
  expect((await readResearchRun(id,target)).appliedObjectiveId).toBe(objective?.id)
  expect(await applyWorkspaceResearchAction({runId:id,organizationId:org,target,draft})).toMatchObject({ok:true})
  expect(board().particles).toHaveLength(4)
  if (!objective) throw new Error("The reviewed plan must have an objective")
  expect(objective.title).toBe(result.title)
  const originalMembers = stored.particles.filter(item => item.id !== objective.id)
  const unplace = particleCardOperation(objective, "remove", randomUUID, new Date().toISOString())
  expect(unplace?.kind).toBe("put_particle")
  const removed = await writeWorkspaceParticleBatch({
    id: randomUUID(), workspaceId: org, baseRevision: stored.revision, operations: [unplace],
  })
  expect(removed, JSON.stringify(removed)).toMatchObject({ok:true})
  const afterRemoval = board()
  const hidden = afterRemoval.particles.find(item => item.id === objective.id)
  expect(hidden).toMatchObject({canvasHidden:true, data:objective.data})
  expect(afterRemoval.particles.filter(item => item.id !== objective.id)).toEqual(originalMembers)
  const savedChatPlan = await readResearchRun(id,target)
  expect(savedChatPlan).toMatchObject({result:null,applicability:"already_applied"})
  expect(savedChatPlan.appliedObjectiveId).toBe(objective.id)
  const savedChatTurn = await readChatTurn()
  expect(savedChatTurn).toMatchObject({id,rootId:id,responseKind:"proposal",summary:financePlanReply.summary,unavailable:false,
    savedPlan:{id:objective.id,onCanvas:false}, originalPlanItems:result.items.map(item => ({
      key:item.key, title:item.title, description:item.description,
    })),
  })
  expect(savedChatTurn.originalPlanItems?.[2].questions).toMatchObject([
    {label:"Name",required:true}, {label:"Preferred shift",required:true,options:["Morning","Afternoon"]},
  ])
  const deletion = await client(org,true).rpc("manage_workspace_research_conversation", { p_org_id:org, p_actor_id:org, p_canvas_id:null, p_root_id:id, p_operation:"delete", p_revision:0 })
  expect(deletion.error).toBeNull()
  await expect(readResearchRun(id,target)).rejects.toThrow()
  await expect(readChatTurn()).rejects.toThrow()
  expect(await applyWorkspaceResearchAction({runId:id,organizationId:org,target,draft})).toMatchObject({ok:false})
  expect(board().particles).toHaveLength(4)
  expect(provider).toHaveBeenCalledTimes(1)
},60000)
