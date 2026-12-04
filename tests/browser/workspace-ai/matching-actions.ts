import { notice,need } from '../../acceptance/fixtures/opportunity-match-fixtures'
import { matchOpportunity } from '../../../src/features/workspace-finance/lib/opportunity-matching'
import type { FundingReviewInput,ResourceOpportunityMatch,ResourceMatchTarget } from '../../../src/features/workspace-finance/matching-types'
import {applicationSectionId,opportunityApplicationSeed} from '../../../src/features/workspace-finance/lib/opportunity-application'
const key='resource-matches-fixture'
const read=():ResourceOpportunityMatch[]=>JSON.parse(localStorage.getItem(key)??'[]')
// The real RPC stores every resource but returns only the authorized target resource.
const write=(rows:ResourceOpportunityMatch[],resourceId:string)=>{localStorage.setItem(key,JSON.stringify(rows));return{matches:rows.filter(row=>row.need.resourceId===resourceId),opportunity:null}}
export async function getResourceOpportunityMatches(target:ResourceMatchTarget){
 localStorage.setItem("matching-read-count",String(Number(localStorage.getItem("matching-read-count")??0)+1))
 const control=localStorage.getItem('matching-read-control')
 if(control==='blocked')await new Promise<void>(resolve=>window.addEventListener('matching-fixture-release-read',()=>resolve(),{once:true}))
 localStorage.removeItem('matching-read-control')
 if(control==='failure'||control==='blocked')return{error:'Saved matches could not be loaded.'}
 return{matches:read().filter(m=>m.need.resourceId===target.resourceId),opportunity:null}
}
export async function findResourceOpportunityMatches(input:{target:ResourceMatchTarget;keyword:string;publishedWithinDays?:7}){
 localStorage.setItem('matching-last-search',JSON.stringify(input))
 if(input.publishedWithinDays===7){
  const throughDate=new Date().toISOString().slice(0,10),fromDate=new Date(Date.parse(`${throughDate}T00:00:00Z`)-6*86400000).toISOString().slice(0,10)
  return{matches:read().filter(m=>m.need.resourceId===input.target.resourceId),opportunity:null,found:0,unavailable:input.keyword==='partial'?1:0,publication:{fromDate,throughDate,excluded:1,unknown:1}}
 }
 if(input.keyword==='unavailable')return{error:'Official details are temporarily unavailable. Try again later.'}
 if(input.keyword==='no-matches')return{matches:read().filter(m=>m.need.resourceId===input.target.resourceId),opportunity:null,found:0,unavailable:0}
 const n={...notice(),title:'Fictional opportunity — browser test',verifiedAt:new Date().toISOString(),discoveredAt:new Date().toISOString()}
 const f={...need(),resourceId:input.target.resourceId,resourceRevision:input.target.resourceRevision}
 const row:ResourceOpportunityMatch={id:crypto.randomUUID(),updatedAt:new Date().toISOString(),need:f,notice:n,assessment:matchOpportunity(n,f),status:'new',stale:false,opportunityId:null}
 const rows=read(),previous=rows.find(item=>item.need.resourceId===input.target.resourceId)
 return {...write(previous?rows:[...rows,row],input.target.resourceId),found:1,unavailable:input.keyword==='partial'?1:0}
}
export async function reviewResourceOpportunityMatch(input:{id:string;updatedAt:string;need:FundingReviewInput;target:ResourceMatchTarget}){
 localStorage.setItem('matching-review-call-count',String(Number(localStorage.getItem('matching-review-call-count')??0)+1))
 const rows=read(),row=rows.find(m=>m.id===input.id&&m.need.resourceId===input.target.resourceId)
 if(!row||row.updatedAt!==input.updatedAt)return{error:'Match changed. Reopen the review before retrying.'}
 const control=localStorage.getItem('matching-review-control');localStorage.removeItem('matching-review-control')
 if(control==='failure')return{error:'Official details are temporarily unavailable.'}
 if(control==='blocked')await new Promise<void>(resolve=>window.addEventListener('matching-fixture-release-review',()=>resolve(),{once:true}))
 if(control==='amendment'){
  row.notice.eligibilityText='Amended fictional requirements: local delivery is required.';row.updatedAt=new Date().toISOString()
  return{...write(rows,input.target.resourceId),reviewRequired:true}
 }
 row.need={...input.need,review:{actorId:input.target.organizationId,reviewedAt:new Date().toISOString(),noticeFingerprint:'a'.repeat(64)}}
 row.assessment=matchOpportunity(row.notice,row.need);row.updatedAt=new Date().toISOString()
 return{...write(rows,input.target.resourceId),reviewRequired:false}
}
export async function updateResourceOpportunityMatch(input:{id:string;updatedAt:string;action:'save'|'dismiss'|'restore';target:ResourceMatchTarget}){
 const rows=read(),row=rows.find(m=>m.id===input.id&&m.need.resourceId===input.target.resourceId)
 if(!row||row.updatedAt!==input.updatedAt)return{error:'Match changed. Refresh before retrying.'}
 row.status=input.action==='dismiss'?'dismissed':input.action==='save'?'saved':row.opportunityId?'saved':'new'
 if(input.action==='save')row.opportunityId=crypto.randomUUID()
 row.updatedAt=new Date().toISOString();return write(rows,input.target.resourceId)
}

export async function prepareResourceOpportunityApplication(input:{id:string;updatedAt:string;target:ResourceMatchTarget}){
 const rows=read(),row=rows.find(item=>item.id===input.id&&item.need.resourceId===input.target.resourceId)
 if(!row||row.status!=='saved'||row.updatedAt!==input.updatedAt)return{error:'Save the current opportunity first.'}
 const matches=rows.filter(item=>item.need.resourceId===input.target.resourceId)
 if(localStorage.getItem('matching-application-control')==='not_accepting')return{matches,document:null,reviewRequired:true,preparationWarning:"The funder's official solicitation says it is not accepting proposals. This conflicts with the listing; confirm availability with the funder before preparing a new application."}
 const documentKey=`matching-application:${applicationSectionId(row.id)}`
 const previous=localStorage.getItem(documentKey)
 const document=previous?JSON.parse(previous):{id:applicationSectionId(row.id),slug:applicationSectionId(row.id),...opportunityApplicationSeed(row.notice)}
 if(!previous)localStorage.setItem(documentKey,JSON.stringify(document))
 return{matches,document,reviewRequired:false}
}

export async function getFundingApplicationBudget(input: unknown) {
  const reply = await fetch("/fixture-application-budget", { method: "POST", body: JSON.stringify({ action: "read", input }) })
  return reply.json()
}
export async function updateFundingApplicationBudget(input: unknown) {
  const reply = await fetch("/fixture-application-budget", { method: "POST", body: JSON.stringify({ action: "save", input }) })
  return reply.json()
}

async function fileAction(action: string, input: unknown) {
  const response = await fetch("/fixture-application-files", { method: "POST", body: JSON.stringify({ action, input }) })
  return response.json()
}
export const getFundingApplicationFiles = (input: unknown, mode: "list" | "choices") => fileAction(mode, input)
export const changeFundingApplicationFile = (input: unknown, action: "attach" | "remove") => fileAction(action, input)
export const downloadFundingApplicationFile = (input: unknown) => fileAction("open", input)
