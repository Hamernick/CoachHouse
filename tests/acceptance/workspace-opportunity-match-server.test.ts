import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ID, WORKSPACE, graph, particle } from "./fixtures/particle-fixtures"
import { now, notice, need } from "./fixtures/opportunity-match-fixtures"
import { matchOpportunity } from "@/features/workspace-finance/lib/opportunity-matching"
const mock=vi.hoisted(()=>({project:vi.fn(),projection:vi.fn(),projectionSignal:vi.fn(),admin:vi.fn(),actor:vi.fn(),view:vi.fn(),manage:vi.fn(),board:vi.fn(),canvases:vi.fn(),rpc:vi.fn(),discover:vi.fn(),detail:vi.fn(),document:vi.fn(),saveDocument:vi.fn(),storage:vi.fn(),instructions:vi.fn()}))
vi.mock("@/lib/auth/request-context",()=>({resolveAuthenticatedAppContext:mock.actor}))
vi.mock("@/lib/supabase/admin",()=>({createSupabaseAdminClient:mock.admin}))
vi.mock("@/features/workspace-particles/server",()=>({projectParticleGraphAudience:mock.project}))
vi.mock("@/lib/workspace/workspace-finance-access",()=>({canManageWorkspaceFinance:mock.manage,canViewWorkspaceFinance:mock.view}))
vi.mock("@/features/workspace-management",()=>({allWorkspaceStates:mock.canvases}))
vi.mock("@/features/workspace-finance/server/opportunity-discovery",()=>({discoverOfficialOpportunities:mock.discover,fetchOfficialOpportunity:mock.detail}))
import { changeResourceMatch, loadResourceMatches, searchResourceMatches, reviewResourceMatch } from "@/features/workspace-finance/server/resource-matches"
vi.mock("@/actions/roadmap",()=>({saveRoadmapSectionAction:mock.saveDocument}))
vi.mock("@/lib/organization/document-storage-access",()=>({requireOrganizationDocumentStorage:mock.storage}))
vi.mock("@/features/workspace-finance/server/application-instructions",()=>({fetchApplicationInstructions:mock.instructions}))
import { prepareResourceApplication } from "@/features/workspace-finance/server/opportunity-application"
import { opportunityApplicationSeed, applicationSectionId } from "@/features/workspace-finance/lib/opportunity-application"
import { fundingDecisionBasis, noticeFingerprint } from "@/features/workspace-finance/server/match-review"
import { readFundingApplicationBudget, editFundingApplicationBudget } from "@/features/workspace-finance/server/funding-application-budget"
import { decideChatFundingMatch } from "@/features/workspace-finance/server/chat-funding-decision"
const target={organizationId:WORKSPACE,resourceId:ID(1),resourceRevision:0}
const timestamp="2026-10-25T12:00:00.123456+00:00"
afterEach(()=>vi.useRealTimers())
function row() {
 const n=notice(),f={...need(),resourceId:target.resourceId,resourceRevision:0}
 return {id:ID(10),updated_at:timestamp,resource_revision:0,notice:n,need:f,assessment:matchOpportunity(n,f,now),status:"new",opportunity_id:null}
}
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date(now))
 const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockReturnThis(),maybeSingle:mock.board}
 mock.actor.mockResolvedValue({user:{id:WORKSPACE},activeOrg:{orgId:WORKSPACE,role:"owner"},supabase:{from:(table:string)=>table==="organizations"?{...query,maybeSingle:mock.document}:query}})
 mock.admin.mockReturnValue({rpc:(name:string,args:unknown)=>{
  if(name==="manage_resource_opportunity_matches" || name==="manage_funding_application_budget")return mock.rpc(name,args)
  if(name!=="read_workspace_canvas_projection")throw new Error(`Unexpected RPC: ${name}`)
  const result=mock.projection(name,args)
  return Object.assign(result,{abortSignal:(signal:AbortSignal)=>{mock.projectionSignal(signal);return result}})
 }});mock.project.mockImplementation(async graph=>graph)
 mock.projection.mockResolvedValue({data:{state:{}},error:null})
 mock.view.mockResolvedValue(true);mock.manage.mockResolvedValue(true)
 mock.board.mockResolvedValue({data:{state:{}},error:null})
 mock.canvases.mockReturnValue([{id:null,state:{particleGraph:graph([particle(1,"activity")])}}])
 mock.rpc.mockResolvedValue({data:{matches:[row()],opportunity:null},error:null})
 mock.discover.mockResolvedValue({notices:[notice()],observedAt:now,checked:1,unavailable:0})
 mock.detail.mockResolvedValue(notice())
 mock.instructions.mockResolvedValue({state:"unsupported",sourceUrl:null,checkedAt:now,acceptingProposals:"unknown",sections:[]})
 mock.storage.mockResolvedValue({ok:true});mock.document.mockResolvedValue({data:{profile:{}},error:null})
 mock.saveDocument.mockResolvedValue({section:{id:applicationSectionId(ID(10)),title:"Application",slug:"application"}})
})
describe("resource match server boundary",()=>{
 it("withholds restricted resources before provider calls and never returns canonical siblings",async()=>{
  mock.project.mockResolvedValue(graph([]))
  await expect(searchResourceMatches({target,keyword:"community",need:row().need})).rejects.toThrow(/unavailable/)
  expect(mock.discover).not.toHaveBeenCalled();expect(mock.rpc).not.toHaveBeenCalled()
 })
 it("uses the actor-bound projection, projects the selected named canvas and binds the match RPC actor",async()=>{
  const actor=await mock.actor();mock.actor.mockResolvedValue({...actor,user:{id:ID(88)}})
  mock.projection.mockResolvedValueOnce({data:{state:{canonical:true}},error:null})
  mock.canvases.mockReturnValue([{id:ID(20),state:{particleGraph:graph([particle(1,"activity"),particle(2,"activity")])}}])
  mock.project.mockResolvedValue(graph([particle(1,"activity")]))
  const result=await loadResourceMatches(target)
  expect(result.matches).toHaveLength(1)
  expect(mock.canvases).toHaveBeenCalledWith({canonical:true})
  expect(mock.project).toHaveBeenCalledWith(expect.objectContaining({particles:expect.arrayContaining([expect.objectContaining({id:ID(2)})])}),ID(88))
  expect(mock.admin).toHaveBeenCalledWith({actorId:ID(88),requestTimeoutMs:10000})
  expect(mock.projection).toHaveBeenCalledExactlyOnceWith("read_workspace_canvas_projection",{p_org_id:WORKSPACE,p_actor_id:ID(88)})
  expect(mock.projectionSignal).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal))
  expect(mock.board).not.toHaveBeenCalled()
  expect(mock.rpc).toHaveBeenLastCalledWith("manage_resource_opportunity_matches",expect.objectContaining({p_actor_id:ID(88),p_org_id:WORKSPACE,p_canvas_id:ID(20)}))
 })
 it("withholds malformed boards and permission transport failures",async()=>{
  for(const result of [{data:null,error:{code:"500",message:"offline"}},{data:null,error:{code:"42501",message:"Board projection access required."}},{data:{state:[]},error:null}]){
   mock.projection.mockResolvedValueOnce(result)
   await expect(searchResourceMatches({target,keyword:"community",need:row().need})).rejects.toThrow(/Workspace unavailable/)
   expect(mock.rpc).not.toHaveBeenCalled();expect(mock.discover).not.toHaveBeenCalled()
   expect(mock.board).not.toHaveBeenCalled()
  }
  mock.projection.mockRejectedValueOnce(new Error("Projection transport unavailable"))
  await expect(loadResourceMatches(target)).rejects.toThrow(/Workspace unavailable/)
  mock.canvases.mockReturnValueOnce([{id:null,state:{particleGraph:{version:-1}}}])
  await expect(loadResourceMatches(target)).rejects.toThrow(/Workspace unavailable/)
  mock.project.mockRejectedValueOnce(new Error("Source access unavailable"))
  await expect(loadResourceMatches(target)).rejects.toThrow(/Source access unavailable/)
  expect(mock.rpc).not.toHaveBeenCalled()
  expect(mock.board).not.toHaveBeenCalled()
 })
 it("does not save after authority is revoked during provider refresh",async()=>{
  mock.rpc.mockResolvedValueOnce({data:{matches:[row()],opportunity:null},error:null}).mockResolvedValueOnce({data:null,error:{code:"42501"}})
  await expect(changeResourceMatch({target,id:ID(10),updatedAt:timestamp,action:"save"})).rejects.toThrow(/could not be saved/)
  expect(mock.rpc.mock.calls.some(([,args])=>args.p_action==="save")).toBe(false)
 })
 it("binds a user review to the authenticated actor and exact official notice",async()=>{
  const input={target,id:ID(10),updatedAt:timestamp,need:row().need}
  await reviewResourceMatch(input)
  const put=mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1]
  expect(put.p_payload[0]).toMatchObject({expectedUpdatedAt:timestamp,need:{eligibilityReview:"confirmed",review:{actorId:WORKSPACE,reviewedAt:now,noticeFingerprint:noticeFingerprint(notice())}}})
  expect(mock.detail).toHaveBeenCalledExactlyOnceWith("123")
  expect(mock.rpc.mock.calls.some(([,args])=>args.p_action==="save")).toBe(false)
  await expect(reviewResourceMatch({...input,need:{...input.need,review:{actorId:ID(90),reviewedAt:now,noticeFingerprint:noticeFingerprint(notice())}}})).rejects.toThrow()
 })
 it("does not apply confirmations after a source amendment, withdrawal or stale resource",async()=>{
  mock.detail.mockResolvedValueOnce({...notice(),eligibilityText:"Changed published requirements"})
  const result=await reviewResourceMatch({target,id:ID(10),updatedAt:timestamp,need:row().need})
  expect(result.reviewRequired).toBe(true)
  const put=mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1]
  expect(put.p_payload[0].need.eligibilityReview).toBe("unknown")
  expect(put.p_payload[0].need.review).toBeUndefined()
  await expect(reviewResourceMatch({target,id:ID(10),updatedAt:now,need:row().need})).rejects.toThrow(/Match changed/)
  await expect(reviewResourceMatch({target:{...target,resourceRevision:1},id:ID(10),updatedAt:timestamp,need:row().need})).rejects.toThrow(/Resource changed/)
 })
 it("requires management access before reviewing and rejects a mismatched funding target",async()=>{
  mock.manage.mockResolvedValueOnce(false)
  await expect(reviewResourceMatch({target,id:ID(10),updatedAt:timestamp,need:row().need})).rejects.toThrow(/Finance access/)
  expect(mock.detail).not.toHaveBeenCalled()
  await expect(reviewResourceMatch({target,id:ID(10),updatedAt:timestamp,need:{...row().need,resourceId:ID(99)}})).rejects.toThrow(/another resource/)
 })
 it("preserves reviewed need on rediscovery and guards concurrent edits",async()=>{
  const reviewed=row();reviewed.need={...reviewed.need,requestedCents:12345,review:{actorId:WORKSPACE,reviewedAt:now,noticeFingerprint:noticeFingerprint(notice())}}
  mock.rpc.mockResolvedValue({data:{matches:[reviewed],opportunity:null},error:null})
  await searchResourceMatches({target,keyword:"community",need:row().need})
  const put=mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1]
  expect(put.p_payload[0]).toMatchObject({expectedUpdatedAt:timestamp,need:{requestedCents:12345,eligibilityReview:"confirmed"}})
  mock.rpc.mockResolvedValueOnce({data:{matches:[reviewed],opportunity:null},error:null}).mockResolvedValueOnce({data:null,error:{code:"40001"}})
  await expect(reviewResourceMatch({target,id:ID(10),updatedAt:timestamp,need:row().need})).rejects.toThrow(/changed/)
 })
 it("saves and reloads explicit preparation assumptions privately, retaining them after a source amendment",async()=>{
  const preparationEstimate={staffHoursHundredths:1250,hourlyRateCents:4500,cashMatchCents:100000,otherCostCents:5000,obligations:"Quarterly private reporting estimate"}
  const reviewed=row();reviewed.need={...reviewed.need,preparationEstimate}
  mock.rpc.mockResolvedValue({data:{matches:[reviewed],opportunity:null},error:null})
  const result=await reviewResourceMatch({target,id:ID(10),updatedAt:timestamp,need:reviewed.need})
  expect(result.matches[0].need.preparationEstimate).toEqual(preparationEstimate)
  expect(mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1].p_payload[0].need.preparationEstimate).toEqual(preparationEstimate)
  mock.rpc.mockClear();mock.detail.mockClear()
  reviewed.need={...reviewed.need,review:{actorId:WORKSPACE,reviewedAt:now,noticeFingerprint:noticeFingerprint(notice())}}
  const amended={...notice(),eligibilityText:"Updated published requirements"}
  mock.discover.mockResolvedValue({notices:[amended],observedAt:now,checked:1,unavailable:0})
  await searchResourceMatches({target,keyword:"community",need:row().need})
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith({keyword:"community"})
  expect(mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1].p_payload[0].need).toMatchObject({preparationEstimate,eligibilityReview:"unknown",restrictedCosts:"unknown",overlap:"unknown"})
  expect(mock.detail).not.toHaveBeenCalled()
 })
 it("does not accept forged confirmations through search or retain them after a source change",async()=>{
  mock.rpc.mockResolvedValueOnce({data:{matches:[],opportunity:null},error:null})
  await searchResourceMatches({target,keyword:"community",need:row().need})
  const put=mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1]
  expect(put.p_payload[0]).toMatchObject({insertOnly:true,need:{eligibilityReview:"unknown",restrictedCosts:"unknown",overlap:"unknown"}})
  const reviewed=row();reviewed.need={...reviewed.need,review:{actorId:WORKSPACE,reviewedAt:now,noticeFingerprint:noticeFingerprint(notice())}}
  reviewed.notice.eligibilityText="Changed requirements"
  mock.rpc.mockResolvedValue({data:{matches:[reviewed],opportunity:null},error:null})
  const result=await loadResourceMatches(target)
  expect(result.matches[0].need.review).toBeUndefined()
  expect(result.matches[0].need.eligibilityReview).toBe("unknown")
 })
 it("rejects unauthorized and foreign organizations before board or external reads",async()=>{
  mock.manage.mockResolvedValue(false)
  await expect(searchResourceMatches({target,keyword:"community",need:row().need})).rejects.toThrow(/Finance access/)
  expect(mock.board).not.toHaveBeenCalled();expect(mock.discover).not.toHaveBeenCalled()
  await expect(loadResourceMatches({...target,organizationId:ID(99)})).rejects.toThrow(/organization changed/)
  expect(mock.projection).not.toHaveBeenCalled();expect(mock.rpc).not.toHaveBeenCalled()
 })
 it("checks the exact resource revision and rejects ambiguous resource identities",async()=>{
  await expect(loadResourceMatches({...target,resourceRevision:1})).rejects.toThrow(/Resource changed/)
  const canvas=mock.canvases();mock.canvases.mockReturnValue([...canvas,...canvas])
  await expect(loadResourceMatches(target)).rejects.toThrow(/Resource changed/)
  expect(mock.rpc).not.toHaveBeenCalled()
 })
 it("sends only explicit public keywords and binds private need to the selected resource",async()=>{
  await searchResourceMatches({target,keyword:"community",need:row().need})
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith({keyword:"community"})
  expect(mock.rpc).toHaveBeenCalledWith("manage_resource_opportunity_matches",expect.objectContaining({p_actor_id:WORKSPACE,p_org_id:WORKSPACE,p_resource_id:ID(1),p_revision:0,p_action:"put"}))
  await expect(searchResourceMatches({target,keyword:"community",need:{...row().need,resourceId:ID(9)}})).rejects.toThrow(/another resource/)
 })
 it("preserves existing matches when a valid search has no results",async()=>{
  const saved={...row(),status:"saved",opportunity_id:ID(20)}
  mock.rpc.mockResolvedValue({data:{matches:[saved],opportunity:null},error:null})
  mock.discover.mockResolvedValue({notices:[],observedAt:now,checked:0,unavailable:0})
  const result=await searchResourceMatches({target,keyword:"community",need:row().need})
  expect(result).toMatchObject({found:0,matches:[{id:ID(10),status:"saved",opportunityId:ID(20)}]})
  expect(mock.rpc).toHaveBeenLastCalledWith("manage_resource_opportunity_matches",expect.objectContaining({p_action:"put",p_payload:[]}))
 })
 it("binds publication filtering after authority checks and preserves saved reviews on an empty filtered search",async()=>{
  const publication={fromDate:"2026-10-19",throughDate:"2026-10-25",excluded:2,unknown:1}
  const saved={...row(),status:"saved",opportunity_id:ID(20)}
  saved.need.preparationEstimate={staffHoursHundredths:123,hourlyRateCents:4000,cashMatchCents:null,otherCostCents:null,obligations:"User edits"}
  mock.rpc.mockResolvedValue({data:{matches:[saved],opportunity:null},error:null})
  mock.discover.mockResolvedValue({notices:[],observedAt:now,checked:3,unavailable:0,publication})
  const result=await searchResourceMatches({target,keyword:"community",need:row().need,publishedWithinDays:7})
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith({keyword:"community",publishedWithinDays:7})
  expect(result).toMatchObject({found:0,publication,matches:[{status:"saved",need:{preparationEstimate:{obligations:"User edits"}}}]})
  expect(mock.rpc).toHaveBeenLastCalledWith("manage_resource_opportunity_matches",expect.objectContaining({p_action:"put",p_payload:[]}))
  mock.discover.mockClear();mock.manage.mockResolvedValue(false)
  await expect(searchResourceMatches({target,keyword:"community",need:row().need,publishedWithinDays:7})).rejects.toThrow(/Finance access/)
  expect(mock.discover).not.toHaveBeenCalled()
 })
 it("does not persist or claim no matches when all source details are unavailable",async()=>{
  mock.discover.mockResolvedValue({notices:[],observedAt:now,checked:0,unavailable:1})
  await expect(searchResourceMatches({target,keyword:"community",need:row().need})).rejects.toThrow(/temporarily unavailable/)
  expect(mock.rpc).not.toHaveBeenCalled()
 })
 it("preserves database microseconds in compare-and-swap requests",async()=>{
  const loaded=await loadResourceMatches(target)
  expect(loaded.matches[0].updatedAt).toBe(timestamp)
  await changeResourceMatch({target,id:ID(10),updatedAt:timestamp,action:"dismiss"})
  expect(mock.rpc).toHaveBeenLastCalledWith("manage_resource_opportunity_matches",expect.objectContaining({p_action:"dismiss",p_payload:{id:ID(10),updatedAt:timestamp}}))
  expect(mock.detail).not.toHaveBeenCalled()
 })
 it("revalidates official detail and passes the original CAS token before Save",async()=>{
  await changeResourceMatch({target,id:ID(10),updatedAt:timestamp,action:"save"})
  expect(mock.detail).toHaveBeenCalledExactlyOnceWith("123")
  const put=mock.rpc.mock.calls.find(([,args])=>args.p_action==="put")![1]
  expect(put.p_payload[0].expectedUpdatedAt).toBe(timestamp)
  const saved=mock.rpc.mock.calls.find(([,args])=>args.p_action==="save")![1]
  expect(saved.p_payload.report.blocks).toHaveLength(3)
 })
 it.each(["changed","withdrawn"])("requires review for %s official details before creating a saved report",async kind=>{
  mock.detail.mockResolvedValue({...notice(),...(kind==="changed"?{awardCeilingCents:2000000}:{status:"withdrawn"})})
  const result=await changeResourceMatch({target,id:ID(10),updatedAt:timestamp,action:"save"})
  expect(result).toMatchObject({reviewRequired:true})
  expect(mock.rpc.mock.calls.some(([,args])=>args.p_action==="save")).toBe(false)
 })
 it("fails closed on unavailable official details or stale match tokens",async()=>{
  mock.detail.mockRejectedValue(new Error("Source unavailable"))
  await expect(changeResourceMatch({target,id:ID(10),updatedAt:timestamp,action:"save"})).rejects.toThrow(/unavailable/)
  expect(mock.rpc.mock.calls.some(([,args])=>args.p_action==="save")).toBe(false)
  await expect(changeResourceMatch({target,id:ID(10),updatedAt:now,action:"dismiss"})).rejects.toThrow(/Match changed/)
 })
})

describe("explicit decisions on saved funding matches", () => {
 const original = { target, canvasId: null, id: ID(10), updatedAt: timestamp, choice: "pursue" as const }
 const persistedAt = "2026-10-25T12:00:01.123456+00:00"
 function withDecision() {
  const saved = { ...row(), status: "saved", opportunity_id: ID(20) }
  saved.need.decision = {
   ...fundingDecisionBasis(saved.notice, { ...saved.need, eligibilityReview: "unknown", restrictedCosts: "unknown", overlap: "unknown" }, 0),
   actorId: WORKSPACE, choice: "pursue", decidedAt: now, basedOnUpdatedAt: timestamp,
  }
  return { ...saved, updated_at: persistedAt }
 }

 it("records the user's choice without changing saved status and reopens the same receipt",async()=>{
  let saved = { ...row(), status: "saved", opportunity_id: ID(20) }
  mock.rpc.mockImplementation(async (_name, args) => {
   if (args.p_action === "put") {
    expect(args.p_payload).toMatchObject([{ expectedUpdatedAt: saved.updated_at, notice: saved.notice }])
    const input = args.p_payload[0]
    saved = { ...saved, need: input.need, assessment: input.assessment, updated_at: persistedAt }
   }
   return { data: { matches: [saved,
    { ...row(), id: ID(30), status: "dismissed" }, { ...row(), id: ID(31), status: "new" },
   ], opportunity: null }, error: null }
  })
  const first = await decideChatFundingMatch(original)
  expect(first.matches.map(match => match.id)).toEqual([original.id])
  const reopened = await loadResourceMatches(target)
  expect(reopened.matches[0]).toMatchObject({
   status: "saved", opportunityId: ID(20), updatedAt: persistedAt, decisionNeedsReview: false,
   need: { decision: { choice: "pursue", actorId: WORKSPACE, decidedAt: now, basedOnUpdatedAt: timestamp,
    noticeFingerprint: noticeFingerprint(saved.notice), resourceRevision: 0 } },
  })
  expect(first.matches[0].need.decision).toEqual(reopened.matches[0].need.decision)
  const replay = await decideChatFundingMatch(original)
  expect(replay.matches).toEqual(first.matches)
  expect(mock.rpc.mock.calls.filter(([,args]) => args.p_action === "put")).toHaveLength(1)
  await expect(decideChatFundingMatch({ ...original, choice: "pass" })).rejects.toThrow(/changed/)
  expect(mock.detail).not.toHaveBeenCalled()
  expect(mock.rpc.mock.calls.map(([,args]) => args.p_action)).toEqual(["list", "put", "list", "list", "list"])
 })

 it("requires a saved, current-scoped match and denies stale evidence, revoked rights and untrusted receipt fields",async()=>{
  await expect(decideChatFundingMatch({ ...original, actorId: ID(80) })).rejects.toThrow()
  mock.manage.mockResolvedValueOnce(false)
  await expect(decideChatFundingMatch(original)).rejects.toThrow(/Finance access/)
  await expect(decideChatFundingMatch({ ...original, canvasId: ID(90) })).rejects.toThrow(/Workspace changed/)
  await expect(decideChatFundingMatch(original)).rejects.toThrow(/saved opportunity changed/)
  const saved = withDecision()
  mock.rpc.mockResolvedValue({ data:{matches:[{ ...saved, resource_revision: 1 }], opportunity:null}, error:null })
  await expect(decideChatFundingMatch({ ...original, updatedAt: persistedAt })).rejects.toThrow(/saved opportunity changed/)
  mock.rpc.mockResolvedValue({ data:{matches:[{ ...saved, notice:{ ...saved.notice, status:"closed" } }], opportunity:null}, error:null })
  await expect(decideChatFundingMatch({ ...original, updatedAt: persistedAt })).rejects.toThrow(/Refresh the official notice/)
  expect(mock.rpc.mock.calls.every(([,args])=>args.p_action==="list")).toBe(true)
  mock.rpc.mockResolvedValueOnce({ data:{matches:[saved],opportunity:null},error:null })
   .mockResolvedValueOnce({ data:null,error:{code:"42501"} })
  await expect(decideChatFundingMatch({ ...original, choice:"pass",updatedAt:persistedAt })).rejects.toThrow(/could not be saved/)
  expect(mock.rpc.mock.calls.at(-1)?.[1].p_payload[0].need.decision.choice).toBe("pass")
 })

 it("can reopen a fresh Pass on a closed notice and refuses to record a decision on stale evidence",async()=>{
  const initial = withDecision()
  let saved = { ...initial, notice:{ ...initial.notice, status:"closed" as const } }
  mock.rpc.mockImplementation(async (_name, args) => {
   if (args.p_action === "put") saved = { ...saved, need:args.p_payload[0].need, updated_at:"2026-10-25T12:00:02.123456+00:00" }
   return {data:{matches:[saved],opportunity:null},error:null}
  })
  const pass = { ...original, updatedAt:persistedAt, choice:"pass" as const }
  await expect(decideChatFundingMatch({...pass, choice:"pursue"})).rejects.toThrow(/Refresh the official notice/)
  await decideChatFundingMatch(pass)
  expect((await loadResourceMatches(target)).matches[0]).toMatchObject({decisionNeedsReview:false,need:{decision:{choice:"pass"}}})
  expect((await decideChatFundingMatch(pass)).matches[0].decisionNeedsReview).toBe(false)
  expect(mock.rpc.mock.calls.filter(([,args])=>args.p_action==="put")).toHaveLength(1)
  vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"))
  await expect(decideChatFundingMatch({...pass,updatedAt:saved.updated_at})).rejects.toThrow(/Refresh the official notice/)
  expect((await loadResourceMatches(target)).matches[0]).toMatchObject({decisionNeedsReview:true,need:{decision:{choice:"pass"}}})
 })

 it("retains the previous decision when notice terms, resourcing or review inputs change",async()=>{
  const saved = withDecision()
  const amended = { ...saved.notice, eligibilityText:"New official rule" }
  for (const stale of [
   { ...saved, notice: amended },
   { ...saved, resource_revision: 1 },
   { ...saved, need:{ ...saved.need, requestedCents: 99000 } },
   { ...saved, notice:{ ...saved.notice, verifiedAt:"2026-10-16T12:00:00.000Z" } },
  ]) {
   mock.rpc.mockResolvedValueOnce({data:{matches:[stale],opportunity:null},error:null})
   const result = await loadResourceMatches(target)
   expect(result.matches[0]).toMatchObject({decisionNeedsReview:true,need:{decision:saved.need.decision}})
  }
  mock.rpc.mockResolvedValue({data:{matches:[saved],opportunity:null},error:null})
  mock.discover.mockResolvedValue({notices:[amended],observedAt:now,checked:1,unavailable:0})
  await searchResourceMatches({target,keyword:"community",need:row().need})
  expect(mock.rpc.mock.calls.at(-1)?.[1].p_payload[0].need).toMatchObject({decision:saved.need.decision,eligibilityReview:"unknown"})
  await reviewResourceMatch({target,id:ID(10),updatedAt:persistedAt,need:{...row().need,requestedCents:99000}})
  expect(mock.rpc.mock.calls.at(-1)?.[1].p_payload[0].need).toMatchObject({decision:saved.need.decision,requestedCents:99000})
  await expect(reviewResourceMatch({target,id:ID(10),updatedAt:persistedAt,need:saved.need})).rejects.toThrow()
 })
})

describe("opportunity application preparation",()=>{
 const input={target,id:ID(10),updatedAt:timestamp}
 function savedMatch(){const saved={...row(),status:"saved",opportunity_id:ID(20)};mock.rpc.mockResolvedValue({data:{matches:[saved],opportunity:null},error:null});return saved}
 it("creates one private canonical document from public source facts without changing application or financial status",async()=>{
  const match=savedMatch();match.need.requestedCents=123456789
  const result=await prepareResourceApplication(input)
  expect(result.document?.id).toBe(applicationSectionId(input.id))
  expect(mock.saveDocument).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({createOnly:true,sectionId:applicationSectionId(input.id),isPublic:false,status:"in_progress",expectedLastUpdated:null,expectedOrganizationId:WORKSPACE,expectedUserId:WORKSPACE}))
  const draft=mock.saveDocument.mock.calls[0][0]
  expect(draft.content).toContain("not the funder's application questions")
  expect(draft.content).toContain("[needs information")
  expect(draft.content).toContain(notice().originalUrl)
  expect(draft.content).not.toContain('eligibilityReview')
  expect(draft.content).not.toContain('123456789');expect(draft.content).not.toContain('1,234,567.89')
  expect(mock.rpc.mock.calls.map(([,args])=>args.p_action)).toEqual(["list","put"])
 })
 it("reopens manual edits during a provider outage without a write or second generation",async()=>{
  savedMatch();mock.detail.mockRejectedValue(new Error("offline"))
  mock.document.mockResolvedValue({data:{profile:{roadmap:{sections:[{id:applicationSectionId(input.id),title:"Edited application",content:"<p>My changes</p>",lastUpdated:now}]}}},error:null})
  const result=await prepareResourceApplication(input)
  expect(result.document?.title).toBe("Edited application")
  expect(mock.detail).not.toHaveBeenCalled();expect(mock.saveDocument).not.toHaveBeenCalled()
 })
 it("requires source re-review after amendments and never creates from withdrawn notices",async()=>{
  savedMatch();mock.detail.mockResolvedValue({...notice(),eligibilityText:"Changed"})
  expect(await prepareResourceApplication(input)).toMatchObject({document:null,reviewRequired:true})
  expect(mock.saveDocument).not.toHaveBeenCalled()
  mock.detail.mockResolvedValue({...notice(),status:"withdrawn"})
  expect(await prepareResourceApplication(input)).toMatchObject({document:null,reviewRequired:true})
 })
 it("blocks conflicting funder availability and unavailable instructions without writing a document",async()=>{
  savedMatch()
  for(const detail of [{state:"available",acceptingProposals:"not_accepting"},{state:"unavailable",acceptingProposals:"unknown"}]) {
   mock.instructions.mockResolvedValue({...detail,sourceUrl:"https://www.nsf.gov/",checkedAt:now,sections:[]})
   expect(await prepareResourceApplication(input)).toMatchObject({document:null,reviewRequired:true,preparationWarning:expect.any(String)})
  }
  expect(mock.saveDocument).not.toHaveBeenCalled()
 })
 it("adds retrieved source requirements with provenance and preserves match concurrency after retrieval",async()=>{
  savedMatch()
  mock.instructions.mockResolvedValue({state:"available",sourceUrl:"https://www.nsf.gov/source",checkedAt:now,acceptingProposals:"unknown",sections:[{title:"A. Instructions",text:"Project narrative: 15 pages.",truncated:false}]})
  await prepareResourceApplication(input)
  expect(mock.saveDocument.mock.calls[0][0].content).toContain("Project narrative: 15 pages.")
  expect(mock.saveDocument.mock.calls[0][0].content).toContain("https://www.nsf.gov/source")
  const putOrder=mock.rpc.mock.invocationCallOrder[1]
  expect(putOrder).toBeGreaterThan(mock.instructions.mock.invocationCallOrder[0])
  mock.saveDocument.mockClear()
  mock.rpc.mockResolvedValueOnce({data:{matches:[{...row(),status:"saved",opportunity_id:ID(20)}]},error:null}).mockResolvedValueOnce({data:null,error:{code:"40001"}})
  await expect(prepareResourceApplication(input)).rejects.toThrow(/changed/)
  expect(mock.saveDocument).not.toHaveBeenCalled()
 })
 it("denies unsaved, stale, foreign and read-only requests before creating a document",async()=>{
  await expect(prepareResourceApplication(input)).rejects.toThrow(/Save this opportunity/)
  savedMatch()
  await expect(prepareResourceApplication({...input,updatedAt:now})).rejects.toThrow(/Match changed/)
  await expect(prepareResourceApplication({...input,target:{...target,organizationId:ID(99)}})).rejects.toThrow(/organization changed/)
  mock.manage.mockResolvedValueOnce(false)
  await expect(prepareResourceApplication(input)).rejects.toThrow(/Finance access/)
  mock.storage.mockResolvedValueOnce({error:"Upgrade required"})
  await expect(prepareResourceApplication(input)).rejects.toThrow(/Upgrade/)
  expect(mock.saveDocument).not.toHaveBeenCalled()
 })
 it("does not treat finance management as organization document edit permission",async()=>{
  savedMatch();const actor=await mock.actor();mock.actor.mockResolvedValue({...actor,activeOrg:{...actor.activeOrg,role:"board"}})
  await expect(prepareResourceApplication(input)).rejects.toThrow(/document editing access/)
  expect(mock.detail).not.toHaveBeenCalled();expect(mock.saveDocument).not.toHaveBeenCalled()
 })
 it("recovers a winning concurrent create and preserves failures without overwriting",async()=>{
  savedMatch();mock.saveDocument.mockResolvedValue({error:"Conflict",code:"conflict"})
  mock.document.mockResolvedValueOnce({data:{profile:{}},error:null}).mockResolvedValueOnce({data:{profile:{roadmap:{sections:[{id:applicationSectionId(input.id),title:"Concurrent draft",content:"Kept"}]}}},error:null})
  expect((await prepareResourceApplication(input)).document?.title).toBe("Concurrent draft")
  mock.saveDocument.mockResolvedValue({error:"Save unavailable"})
  await expect(prepareResourceApplication(input)).rejects.toThrow(/Save unavailable/)
 })
 it("escapes source content, bounds excerpts and never calls generic prompts official requirements",()=>{
  const seed=opportunityApplicationSeed({...notice(),title:'<script>alert(1)</script>',summary:'<img src=x onerror=alert(1)>'.repeat(500)})
  expect(seed.content).not.toContain('<script>');expect(seed.content).not.toContain('<img')
  expect(seed.content).toContain('&lt;script&gt;');expect(seed.content).toContain('[Excerpt:')
  expect(seed.content).toContain('not the funder');expect(seed.content.length).toBeLessThan(20000)
  expect(()=>applicationSectionId('foreign')).toThrow()
 })
})

import { searchOpportunityFundingSources } from "@/features/workspace-finance/funding-source-actions"
import { readOpportunitySources } from "@/features/workspace-finance/lib/opportunity-sources"
describe("embedded funding source search", () => {
 it("checks organization, permission and input before any provider request", async () => {
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"x"})).toHaveProperty("error")
  expect(mock.actor).not.toHaveBeenCalled()
  expect(await searchOpportunityFundingSources({organizationId:ID(99),keyword:"community"})).toHaveProperty("error")
  mock.manage.mockResolvedValue(false)
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toHaveProperty("error")
  expect(mock.discover).not.toHaveBeenCalled()
 })
 it("reuses bounded discovery and returns a persistent named source without saving matches", async () => {
  const result=await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:" community "})
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith({keyword:"community",limit:3})
  expect(mock.rpc).not.toHaveBeenCalled();expect(mock.board).not.toHaveBeenCalled()
  if(!("options" in result))throw new Error("Expected source results")
  expect(result.options[0].source).toEqual({kind:"link",url:notice().originalUrl,title:notice().title})
  expect(readOpportunitySources(JSON.parse(JSON.stringify(result.options.map(item=>item.source))))).toEqual(result.options.map(item=>item.source))
 })
 it("distinguishes unavailable providers from empty results", async () => {
  mock.discover.mockResolvedValueOnce({notices:[],unavailable:1})
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toHaveProperty("error")
  mock.discover.mockResolvedValueOnce({notices:[],unavailable:0})
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toEqual({options:[]})
 })
 it("preserves verified source links when only part of the discovery succeeds", async () => {
  mock.discover.mockResolvedValueOnce({notices:[notice()],unavailable:2,checked:3})
  const result=await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})
  if(!("options" in result))throw new Error("Expected partial source results")
  expect(result.options).toHaveLength(1)
  expect(result.options[0]).toMatchObject({source:{kind:"link",url:notice().originalUrl,title:notice().title},href:notice().originalUrl})
  expect(readOpportunitySources(JSON.parse(JSON.stringify(result.options.map(item=>item.source))))).toEqual(result.options.map(item=>item.source))
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith({keyword:"community",limit:3})
  expect(mock.rpc).not.toHaveBeenCalled()
 })
 it("bounds per-actor search bursts and releases the limit after a minute", async () => {
  mock.actor.mockResolvedValue({user:{id:ID(99)},activeOrg:{orgId:WORKSPACE,role:"owner"},supabase:{}})
  for(let i=0;i<10;i++)expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toHaveProperty("options")
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toEqual({error:"Search limit reached. Try again shortly."})
  expect(mock.discover).toHaveBeenCalledTimes(10)
  vi.advanceTimersByTime(60001)
  expect(await searchOpportunityFundingSources({organizationId:WORKSPACE,keyword:"community"})).toHaveProperty("options")
 })
})

describe("private funding application budget", () => {
  it("reads the selected saved application and rechecks its private destination on every edit", async () => {
    const saved = { ...row(), status: "saved", opportunity_id: ID(90) }
    mock.rpc.mockImplementation(async (_name, args) => ({
      data: { matches: [args.p_action === "put" ? { ...saved, need: args.p_payload[0].need } : saved], opportunity: null }, error: null,
    }))
    const selector = { target, matchId: saved.id }
    const { draft } = await readFundingApplicationBudget(selector)
    expect(draft.notice.url).toBe(saved.notice.originalUrl)
    const revised = await editFundingApplicationBudget({ ...selector, updatedAt: timestamp, budget: { ...draft.budget, requestedCents: 30001 } })
    expect(revised.draft.budget.requestedCents).toBe(30001)
    expect(revised.draft.notice.url).toBe(draft.notice.url)
    expect(mock.rpc.mock.calls.every(([name, args]) => name === "manage_funding_application_budget" && args.p_match_id === saved.id)).toBe(true)
    expect(mock.rpc.mock.calls.at(-1)?.[1].p_payload[0].expectedUpdatedAt).toBe(timestamp)
    mock.rpc.mockClear()
    await expect(editFundingApplicationBudget({ ...selector, updatedAt: "2025-01-01T00:00:00Z", budget: draft.budget })).rejects.toThrow("changed")
    expect(mock.rpc.mock.calls.map(call => call[1].p_action)).toEqual(["list"])
    mock.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Funding application unavailable" } })
    await expect(readFundingApplicationBudget(selector)).rejects.toThrow()
  })
})
