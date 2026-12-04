"use client"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { requestWorkspaceRoadmapDrawer } from "@/lib/workspace/data-drawer-events"
import { Check, LoaderCircle, X } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { findResourceOpportunityMatches, getResourceOpportunityMatches, updateResourceOpportunityMatch, reviewResourceOpportunityMatch, prepareResourceOpportunityApplication } from "../matching-actions"
import type { FundingReviewInput, FundingNeed, ResourceMatchTarget, ResourceOpportunityMatch } from "../matching-types"
import { opportunityPreparationDecision, opportunityValueLabel } from "../lib/opportunity-matching"
import { calculatePreparationCost, formatOpportunityCost } from "../lib/opportunity-costs"
import type { WorkspaceFinanceOpportunityInput } from "../types"

import { FundingApplicationFiles } from "./funding-application-files"
import { FundingApplicationBudget } from "./funding-application-budget"
import { ResourceMatchReview } from "./resource-match-review"

type Props = { target:ResourceMatchTarget; title:string; canEdit:boolean; onSaved:(item:WorkspaceFinanceOpportunityInput)=>void }
export function ResourceOpportunityMatches(props:Props) {
  return <MatchSession key={`${props.target.organizationId}:${props.target.resourceId}:${props.target.resourceRevision}`} {...props}/>
}
function MatchSession({target,title,canEdit,onSaved}:Props) {
  const router=useRouter()
  const publicationFilterId=useId(),publicationHelpId=useId()
  const [recentPublication,setRecentPublication]=useState(false)
  const [open,setOpen]=useState(false),[keyword,setKeyword]=useState("")
  const [activated,setActivated]=useState(false)
  const [matches,setMatches]=useState<ResourceOpportunityMatch[]>([]),[pending,setPending]=useState(false),[error,setError]=useState<string|null>(null),[message,setMessage]=useState("")
  const [loading,setLoading]=useState(true)
  const alive=useRef(true),busy=useRef(false),generation=useRef(0)
  const {organizationId,resourceId,resourceRevision}=target
  const load=useCallback(async()=>{
    const request=++generation.current
    setLoading(true);setError(null);setMessage("")
    try {
      const result=await getResourceOpportunityMatches({organizationId,resourceId,resourceRevision})
      if(!alive.current||request!==generation.current)return
      if("error" in result)setError(result.error);else setMatches(result.matches)
    }catch{if(alive.current&&request===generation.current)setError("Matches could not be loaded.")}
    finally{if(alive.current&&request===generation.current)setLoading(false)}
  },[organizationId,resourceId,resourceRevision])
  useEffect(()=>{
    alive.current=true
    // A collapsed resource section must not queue a server action ahead of Share.
    if(activated)void load()
    return()=>{alive.current=false}
  },[activated,load])
  const search=async()=>{
    if(busy.current||loading)return
    busy.current=true;setPending(true);setError(null);setMessage("");generation.current++
    const need:FundingNeed={resourceId,resourceRevision,requestedCents:null,currency:"USD",period:null,eligibleUnfundedCost:{state:"unknown"},matchingFunds:{state:"unknown"},restrictedCosts:"unknown",overlap:"unknown",eligibilityReview:"unknown",applicantTypeCode:null}
    try {
      const result=await findResourceOpportunityMatches({target,keyword,need,...(recentPublication?{publishedWithinDays:7}:{})})
      if(!alive.current)return
      if("error" in result)setError(result.error)
      else {
        setMatches(result.matches)
        const summary=result.found?`${result.found} current notices found in this bounded search. Eligibility requires review.`:result.unavailable?"Official details were unavailable. This search cannot establish whether opportunities match. Saved matches are unchanged.":"No current notices found in this bounded search. Existing matches are unchanged."
        const publication=result.publication?` Publication window: ${result.publication.fromDate}–${result.publication.throughDate} UTC, inclusive. ${result.publication.excluded} older notices excluded; ${result.publication.unknown} publication dates unknown or unconfirmed. Saved matches remain visible regardless of this filter.`:""
        setMessage(`${summary}${publication}${result.unavailable?" Some official details were unavailable; results are incomplete.":""}`)
      }
    }catch{if(alive.current)setError("Search interrupted. Your saved matches are unchanged.")}
    finally{busy.current=false;if(alive.current)setPending(false)}
  }
  const change=async(match:ResourceOpportunityMatch,action:"save"|"dismiss"|"restore")=>{
    if(busy.current||loading)return
    busy.current=true;setPending(true);setError(null);setMessage("");generation.current++
    try {
      const result=await updateResourceOpportunityMatch({target,id:match.id,updatedAt:match.updatedAt,action})
      if(!alive.current)return
      if("error" in result){setError(result.error);return}
      setMatches(result.matches)
      if("reviewRequired" in result&&result.reviewRequired)setMessage("The official notice changed or is no longer active. Review the refreshed details before saving.")
      else if(result.opportunity)onSaved(result.opportunity)
      if(action==="dismiss") {
        const dismissed=result.matches.find(item=>item.id===match.id)
        if(dismissed)toast.success("Match dismissed",{action:{label:"Undo",onClick:()=>void change(dismissed,"restore")}})
      }
    }catch{if(alive.current)setError("Match update interrupted. Reopen opportunities to check its saved state.")}
    finally{busy.current=false;if(alive.current)setPending(false)}
  }
  const review=async(match:ResourceOpportunityMatch,need:FundingReviewInput,expectedUpdatedAt:string):Promise<{error?:string}>=>{
    if(busy.current||loading)return {error:"Another change is still loading or saving."}
    busy.current=true;setPending(true);setError(null);setMessage("");generation.current++
    try {
      const result=await reviewResourceOpportunityMatch({target,id:match.id,updatedAt:expectedUpdatedAt,need})
      if(!alive.current)return {error:"The selected resource changed."}
      if("error" in result)return {error:result.error}
      setMatches(result.matches)
      if(result.reviewRequired)return {error:"The official notice changed. Review the updated requirements, then save again. Your inputs are still here."}
      setMessage("Funding review saved. Unknown source facts remain unknown.")
      return {}
    }catch{return {error:"Review interrupted. Your inputs are still here; reopen the match before retrying."}}
    finally{busy.current=false;if(alive.current)setPending(false)}
  }
  const visible=matches.filter(match=>match.status!=="dismissed")
  const saved=visible.filter(match=>match.status==="saved")
  const prepare=async(match:ResourceOpportunityMatch)=>{
    if(busy.current||loading)return
    busy.current=true;setPending(true);setError(null);setMessage("");generation.current++
    try {
      const result=await prepareResourceOpportunityApplication({target,id:match.id,updatedAt:match.updatedAt})
      if(!alive.current)return
      if("error" in result){setError(result.error);return}
      setMatches(result.matches)
      if(result.reviewRequired||!result.document){setMessage("preparationWarning" in result&&typeof result.preparationWarning==="string"?result.preparationWarning:"The official notice changed or is no longer open. Review the refreshed details before preparing a new draft.");return}
      const destination=new URL(window.location.href)
      destination.searchParams.set("drawer","roadmap");destination.searchParams.set("section",result.document.id)
      for(const key of ["module","step","group","guide","focus"])destination.searchParams.delete(key)
      if(requestWorkspaceRoadmapDrawer(result.document.id))router.refresh()
      else router.push(`${destination.pathname}${destination.search}`)
      setMessage("Application draft is saved in Documents. Nothing has been submitted.")
    }catch{if(alive.current)setError("Draft preparation interrupted. Try again to recover the same document.")}
    finally{busy.current=false;if(alive.current)setPending(false)}
  }
  return <Collapsible open={open} onOpenChange={value=>{setOpen(value);if(value)setActivated(true)}} className="rounded-2xl border border-border/60 bg-muted/30 p-3">
    <CollapsibleTrigger asChild><Button variant="ghost" className="h-auto w-full justify-start whitespace-normal rounded-lg px-1 py-2 text-left">Opportunities for {title}</Button></CollapsibleTrigger>
    <CollapsibleContent forceMount className="space-y-3 pt-2 data-[state=closed]:hidden">
      {canEdit&&<form onSubmit={event=>{event.preventDefault();void search()}} className="space-y-2">
        <InputGroup className="rounded-xl p-1"><InputGroupInput aria-label="Public opportunity keywords" name="public-opportunity-keywords" placeholder="Public search keywords" value={keyword} onChange={event=>setKeyword(event.target.value)} required minLength={2} maxLength={100} disabled={pending||loading}/><InputGroupAddon><Button type="submit" size="sm" disabled={pending||loading} className="rounded-lg">{pending&&<LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden/>}Find</Button></InputGroupAddon></InputGroup>
        <Field className="flex min-h-11 items-center gap-2">
          <Checkbox id={publicationFilterId} checked={recentPublication} onCheckedChange={value=>setRecentPublication(value===true)} disabled={pending||loading} aria-describedby={publicationHelpId}/>
          <FieldLabel className="flex min-h-11 items-center" htmlFor={publicationFilterId}>Published in last seven days</FieldLabel>
        </Field>
        <p id={publicationHelpId} className="text-xs text-muted-foreground">Today and the previous six UTC dates. Publication date only; discovery and check times do not qualify. Material updates are not verified.</p>
        <p className="text-xs text-muted-foreground">Only your search keywords go to Grants.gov. Your budget stays private. Federal notices are one funding source.</p>
      </form>}
      {error&&<div className="space-y-1"><p role="alert" className="text-xs text-destructive">{error}</p><Button type="button" variant="ghost" className="min-h-11 rounded-lg text-xs" disabled={pending||loading} onClick={()=>void load()}>Reload matches</Button></div>}
      {(loading||message||(!error&&!visible.length))&&<p role="status" className="text-xs text-muted-foreground">{loading?"Loading saved matches…":pending?"Updating opportunities…":message||`No matches to show.${canEdit?" Search public keywords to find opportunities.":""}`}</p>}
      {canEdit&&saved.length>1&&<details className="min-w-0 rounded-xl border border-border/60 bg-card p-3 text-xs">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">Compare saved opportunities ({saved.length})</summary>
        <p className="py-2 text-muted-foreground">Compare the published terms with your saved estimates. Blank inputs stay unknown. Different currencies are shown separately; no conversion, win probability or expected return is assumed.</p>
        <Table aria-label="Saved opportunity comparison" tabIndex={0} className="min-w-[38rem] table-fixed text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-ring">
          <TableCaption className="text-left text-xs">Saved inputs only. Unsaved edits appear here after Save review. Lower preparation cost does not establish eligibility or priority.</TableCaption>
          <TableHeader><TableRow><TableHead scope="col" className="w-1/3 whitespace-normal">Opportunity and next decision</TableHead><TableHead scope="col" className="w-1/3 whitespace-normal">Your estimated effort and cost</TableHead><TableHead scope="col" className="w-1/3 whitespace-normal">Published terms</TableHead></TableRow></TableHeader>
          <TableBody>{saved.map(match=>{
            const estimate=match.need.preparationEstimate
            const cost=estimate?calculatePreparationCost(estimate):null
            const amount=(cents:number|null|undefined)=>cents==null?"Unknown":`${formatOpportunityCost(cents,match.need.currency)} ${match.need.currency}`
            return <TableRow key={match.id}>
              <TableHead scope="row" className="space-y-2 whitespace-normal break-words align-top py-2 font-normal"><a className="inline-flex min-h-11 items-center font-medium underline" href={match.notice.originalUrl} target="_blank" rel="noreferrer">{match.notice.title}</a><p>{opportunityPreparationDecision(match)}</p><p className="text-muted-foreground">Checked {new Date(match.notice.verifiedAt).toLocaleString()}. Review all criteria in “Why this match” below.</p></TableHead>
              <TableCell className="space-y-1 whitespace-normal break-words align-top"><p>Staff hours: {estimate?.staffHoursHundredths==null?"Unknown":new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(estimate.staffHoursHundredths/100)}</p><p>Staff cost: {amount(cost?.laborCents)}</p><p>Cash match assumption: {amount(estimate?.cashMatchCents)}</p><p>Other cost: {amount(estimate?.otherCostCents)}</p><p className="font-medium">Total estimated cost: {amount(cost?.totalCents)}</p><p className="whitespace-pre-wrap">Obligations and assumptions: {estimate?.obligations||"Unknown"}</p></TableCell>
              <TableCell className="space-y-1 whitespace-normal break-words align-top"><p>{opportunityValueLabel(match.notice)} ({match.notice.currency})</p><p>Deadline: {match.notice.deadlineDate??"Unknown"}. {match.notice.deadlineTimezone?`Time zone: ${match.notice.deadlineTimezone}. Confirm the exact cutoff.`:"Confirm the exact cutoff and time zone."}</p><p>Cost share: {match.notice.costSharing===null?"Unknown":match.notice.costSharing?"Required; confirm the amount and basis in the official notice.":"Not required according to the listing; verify the official instructions."}</p><p className="text-muted-foreground">Award terms are not secured funding. Confirm current availability, eligibility, restrictions and reporting obligations in the official instructions.</p>{match.notice.applicationSourceUrl&&<a className="inline-flex min-h-11 items-center underline" href={match.notice.applicationSourceUrl} target="_blank" rel="noreferrer">Funder instructions</a>}</TableCell>
            </TableRow>
          })}</TableBody>
        </Table>
      </details>}
      <ul aria-label="Resource opportunity matches" aria-busy={loading||pending} className="space-y-3">{visible.map(match=><li key={match.id} className="rounded-xl border border-border/60 bg-card p-3">
        <div className="flex items-start justify-between gap-2"><h4 className="min-w-0 break-words text-sm font-medium">{match.notice.title}</h4>{canEdit&&<div className="flex shrink-0 gap-1">
          <Button size="icon" variant="ghost" className="size-11 rounded-lg sm:size-9" aria-label={`Dismiss match ${match.notice.title}`} disabled={pending||loading} onClick={()=>void change(match,"dismiss")}><X className="size-4" aria-hidden/></Button>
          <Button size="icon" variant="ghost" className="size-11 rounded-lg sm:size-9" aria-label={`${match.status==="saved"?"Saved":"Save"} match ${match.notice.title}`} disabled={pending||loading||match.stale||!match.assessment.active||match.status==="saved"} onClick={()=>void change(match,"save")}><Check className="size-4" aria-hidden/></Button>
        </div>}</div>
        <p className="mt-1 text-sm">{opportunityValueLabel(match.notice)}</p><p className="text-xs text-muted-foreground">{match.notice.agency}</p>
        <p className="mt-2 text-xs text-muted-foreground">{match.stale?"Resource changed; search again":!match.assessment.active?"No longer current":match.notice.status==="forecasted"?"Forecast; final notice pending":match.assessment.fit==="not_eligible"?"Requirements not met":"Eligibility needs review"}</p>
        <details className="mt-2 text-xs"><summary className="cursor-pointer py-1">Why this match</summary><div className="space-y-2 pt-2">
          <p className="whitespace-pre-wrap break-words">{match.notice.summary}</p><p>Target: {title}</p><p>Deadline: {match.notice.deadlineDate??"Not published"}. Confirm the official cutoff.</p>
          <p>Posted {match.notice.postedDate??"not published"} · Updated {match.notice.updatedDate??"not published"}</p><p>Discovered {new Date(match.notice.discoveredAt).toLocaleDateString()} · Checked {new Date(match.notice.verifiedAt).toLocaleString()}</p>
          {match.notice.fundingPoolCents!==null&&<p>Program total: {new Intl.NumberFormat(undefined,{style:"currency",currency:match.notice.currency}).format(match.notice.fundingPoolCents/100)}. This is not a per-award amount.</p>}
          <ul className="space-y-1">{match.assessment.criteria.map(criterion=><li key={criterion.id}>{criterion.outcome==="pass"?"Checked":criterion.outcome==="fail"?"Not met":"Unknown"}: {criterion.explanation}</li>)}</ul>
          <p>{match.assessment.coverage.kind==="comparable"?`Up to ${match.assessment.coverage.maximumCoverageBps/100}% of the eligible unfunded need; not secured funding.`:"Coverage cannot be estimated until eligible costs, period and requirements are confirmed."}</p>
          <a className="inline-flex rounded-full bg-muted px-3 py-2 underline" href={match.notice.originalUrl} target="_blank" rel="noreferrer">Official notice</a>
          {match.notice.applicationSourceUrl&&<a className="ml-2 inline-flex rounded-full bg-muted px-3 py-2 underline" href={match.notice.applicationSourceUrl} target="_blank" rel="noreferrer">Funder instructions</a>}
          {match.need.review&&<p className="text-muted-foreground">User review saved {new Date(match.need.review.reviewedAt).toLocaleString()}; applies to this notice version.</p>}
        </div></details>
        {canEdit&&<ResourceMatchReview match={match} pending={pending||loading} onSave={(need,expectedUpdatedAt)=>review(match,need,expectedUpdatedAt)}/>}
        {match.status === "saved" && match.opportunityId && <FundingApplicationBudget
          target={target} matchId={match.id} canEdit={canEdit} onSaved={() => void load()} />}
        {match.status === "saved" && match.opportunityId && <FundingApplicationFiles target={target} matchId={match.id} canEdit={canEdit} />}
        {canEdit&&match.status==="saved"&&<div className="mt-1"><Button type="button" variant="secondary" className="min-h-11 rounded-lg text-xs" disabled={pending||loading} onClick={()=>void prepare(match)}>Application draft</Button><p className="mt-1 text-xs text-muted-foreground">Opens or creates an organization document from public notice facts. Your funding review stays private.</p></div>}
      </li>)}</ul>
    </CollapsibleContent>
  </Collapsible>
}
